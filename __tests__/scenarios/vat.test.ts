// VAT is asked at the end only (TASARIM section 6): a line takes its card's rate, then its group's,
// then the company's, and what the supplier's paper says is put right under the delivery.
import { DEFAULT_VAT_RATE } from "@handijitcom/engine-practice-management";
import { PRACTICE_MIGRATION_CHAIN } from "@handijitcom/engine-practice-management/sqlite";
import { migrateModules } from "@handijitcom/engine-kit/sqlite";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";

import { openPractice, tl } from "../support/practice";
import type { Row, Values } from "../support/practice";

const pieces = (count: number): number => count * 10_000;

const openStore = () => {
  const practice = openPractice();
  const { add, call, institution, list } = practice;
  const group = list("catalog.group").rows.find(
    ({ name }) => name === "Sarf malzemesi"
  ) as Row;
  const depot = institution("Ege Ecza", { kind: "supplier" });
  type Rates = { sale: { rate: number | null; source: string } };
  return {
    ...practice,
    depot,
    product: (name: string, more: Values = {}): Row =>
      add("catalog.product", { name, group: group.id, ...more }),
    saleOf: (channel: string, row: Row) =>
      (practice.get(channel, row.id)["vat"] as Rates).sale,
    setCompany: (value: number) =>
      call("core.settings.save", { key: "company.vat_rate", value }),
    receive: (lines: readonly Values[], more: Values = {}): string =>
      call<{ id: string }>("stock.receive", {
        lines,
        supplier: depot["account_id"],
        ...more,
      }).id,
    opened: (receipt: string) =>
      call<{
        total: number;
        vatRates: object[];
        lines: { unitCost: number }[];
      }>("stock.receive.open", { receipt }),
  };
};

describe("the rate of a card", () => {
  it("is the company's until the card says its own, and nought is a rate", () => {
    const store = openStore();
    const visit = store.add("services.service", {
      name: "Muayene",
      sale_price: 1_000_000,
      duration: 30,
    });
    const health = store.add("services.service", {
      name: "Tedavi",
      sale_price: 1_000_000,
      duration: 30,
      vat_rate: 1000,
    });
    const free = store.product("Broşür", { vat_rate: 0 });
    const rates = () => [
      store.saleOf("services.service", visit),
      store.saleOf("services.service", health),
      store.saleOf("catalog.product", free),
    ];
    expect(rates()).toMatchObject([
      { rate: DEFAULT_VAT_RATE, source: "company" },
      { rate: 1000, source: "card" },
      { rate: 0, source: "card" },
    ]);
    store.setCompany(100);
    expect(rates()).toMatchObject([
      { rate: 100, source: "company" },
      { rate: 1000, source: "card" },
      { rate: 0, source: "card" },
    ]);
  });
});

describe("the VAT of a delivery", () => {
  it("is kept by rate, and leaves what the goods cost without it", () => {
    const store = openStore();
    const gloves = store.product("Eldiven");
    const gauze = store.product("Gazlı bez", { vat_rate: 1000 });
    const id = store.receive([
      { product: gloves.id, quantity: pieces(10), unitPrice: tl(12) },
      { product: gauze.id, quantity: pieces(10), unitPrice: tl(11) },
    ]);
    expect(store.opened(id)).toMatchObject({
      total: tl(230),
      vatRates: [
        { rate: 1000, amount: tl(10) },
        { rate: 2000, amount: tl(20) },
      ],
      lines: [{ unitCost: 100_000 }, { unitCost: 100_000 }],
    });
    // The rate is the one of the day: the company's change is not the past's.
    store.setCompany(100);
    expect(store.opened(id).vatRates).toHaveLength(2);
  });

  it("is the supplier's once the paper says another rate or another amount", () => {
    const store = openStore();
    const gloves = store.product("Eldiven");
    const line = {
      product: gloves.id,
      quantity: pieces(10),
      unitPrice: tl(12),
    };
    const other = store.receive([{ ...line, vatRate: 0 }]);
    expect(store.opened(other)).toMatchObject({
      total: tl(120),
      vatRates: [],
      lines: [{ unitCost: 120_000 }],
    });
    const corrected = store.receive([line], {
      vatCorrections: [{ rate: 2000, difference: 100, base: tl(100) }],
    });
    const { total, vatRates } = store.opened(corrected);
    expect(vatRates).toEqual([{ rate: 2000, amount: tl(21) }]);
    // What is owed is what the paper comes to.
    expect(
      store.call<{ balance: number }>("party.account.state", {
        account: store.depot["account_id"],
      }).balance
    ).toBe(-(tl(120) + total));
  });
});

it("lets a card written before follow the company only where its rate stays the same", () => {
  const db = new DatabaseSync(":memory:", {
    enableForeignKeyConstraints: false,
  });
  const chain = PRACTICE_MIGRATION_CHAIN;
  migrateModules(db, [
    ...chain.slice(0, -1),
    ...chain.slice(-1).map((engine) => ({
      ...engine,
      steps: engine.steps.slice(0, 1),
    })),
  ]);
  const add = db.prepare(
    `INSERT INTO product_product (id, code, code_key, name, vat_rate, base_unit_id, created_at, updated_at)
     VALUES (?1, ?1, ?1, ?2, ?3, 'unit', '2026-12-01', '2026-12-01')`
  );
  const idOf = (at: number): string =>
    `0193a3c4-7e21-7a3b-9c4d-${String(at).padStart(12, "0")}`;
  add.run(idOf(1), "Muayene", 2000);
  add.run(idOf(2), "Tedavi", 1000);
  add.run(idOf(3), "Broşür", 0);
  migrateModules(db, chain);
  expect(
    db.prepare("SELECT vat_rate FROM product_product ORDER BY id").all()
  ).toEqual([{ vat_rate: null }, { vat_rate: 1000 }, { vat_rate: 0 }]);
});
