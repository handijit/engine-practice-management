import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { TestWorldOptions } from "@handijitcom/engine-practice-management/testing";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { DAY, openPractice, tl, versionOf } from "../support/practice";
import type { Row, Values } from "../support/practice";

const pieces = (count: number): number => Math.round(count * 10_000);

/** A clinic with a doctor, a file, a supplier and an examination that uses gloves. */
const openStore = (sector: TestWorldOptions["sector"] = {}) => {
  const practice = openPractice({ sector });
  const { add, answer, call, client, employee, institution, list } = practice;
  const doctor = employee("Dr. Elif Kaya");
  const kind = (name: string): string =>
    (list("catalog.group").rows.find((row) => row["name"] === name) as Row).id;
  const product = (name: string, more: Values = {}): Row =>
    add("catalog.product", {
      name,
      group: kind("Sarf malzemesi"),
      vat_rate: 2000,
      ...more,
    });
  const gloves = product("Eldiven", {
    purchase_price: 24_000,
    critical: pieces(10),
  });
  const vaccine = product("Karma aşı", {
    group: kind("Aşı"),
    track_lots: true,
    sale_price: 6_000_000,
    purchase_price: 2_400_000,
  });
  const exam = add("services.service", {
    name: "Muayene",
    sale_price: 10_000_000,
    vat_rate: 1000,
    duration: 30,
    supplies: [{ product: gloves.id, quantity: pieces(2) }],
  });
  const ayse = client("Ayşe Demir");
  const depot = institution("Ege Ecza", { kind: "supplier" });
  return {
    ...practice,
    ayse,
    depot,
    doctor,
    exam,
    gloves,
    kind,
    product,
    vaccine,
    /** What is on hand, in units. */
    held: (of: Row): number =>
      (practice.get("catalog.product", of.id)["on_hand"] as number) / 10_000,
    receive: (lines: readonly Values[], more: Values = {}): string =>
      call<{ id: string }>("stock.receive", { lines, ...more }).id,
    balance: (account: unknown): number =>
      call<{ balance: number }>("party.account.state", { account }).balance,
    owes: (): number =>
      (practice.file(ayse.id).account as { balance: number }).balance,
    see: (more: Values = {}): string => {
      const [encounter] = call<{ ids: string[] }>("encounters.open", {
        client: ayse.id,
        staff: doctor.id,
        kind: "Muayene",
      }).ids as [string];
      call("encounters.close", {
        encounter,
        services: [{ service: exam.id, quantity: 1 }],
        ...more,
      });
      return encounter;
    },
    refusal: (channel: string, input: unknown): string => {
      const given = answer<{
        ok: boolean;
        message: string;
        fields: { message: string }[];
      }>(channel, input);
      expect(given.ok).toBe(false);
      return given.fields[0]?.message ?? given.message;
    },
  };
};
type Store = ReturnType<typeof openStore>;

/** The vaccine in two lots, the earlier one with a single dose left. */
const twoLots = (store: Store): void => {
  store.receive([
    {
      product: store.vaccine.id,
      quantity: pieces(5),
      lot: "B2",
      expiresOn: "2027-09-30",
    },
    {
      product: store.vaccine.id,
      quantity: pieces(1),
      lot: "A1",
      expiresOn: "2027-01-10",
    },
  ]);
};

describe("a delivery", () => {
  it("comes into the stock and is owed to its supplier until it is paid", () => {
    const store = openStore();
    const id = store.receive(
      [
        { product: store.gloves.id, quantity: pieces(100), unitPrice: 300 },
        { product: store.gloves.id, quantity: pieces(10) },
      ],
      { supplier: store.depot["account_id"], documentNo: "F-12" }
    );
    expect(store.held(store.gloves)).toBe(110);
    const debt = store.depot["account_id"];
    // 100 at 3,00 and 10 at the card's 2,40.
    expect(store.balance(debt)).toBe(-tl(324));
    expect(store.list("stock.receipt").rows).toMatchObject([
      {
        supplier: "Ege Ecza",
        document_no: "F-12",
        products: store.gloves["name"],
        total: tl(324),
        receipt_status: "live",
      },
    ]);
    const opened = store.call<{ lines: { unitCost: number }[] }>(
      "stock.receive.open",
      { receipt: id }
    );
    expect(opened).toMatchObject({ on: DAY, isReversed: false });
    expect(opened.lines.map(({ unitCost }) => unitCost).sort()).toEqual([
      20_000, 25_000,
    ]);
    store.call("billing.collect", {
      account: store.file(store.ayse.id).accountId,
      amount: tl(500),
      method: "cash",
      accept: ["over_debt"],
    });
    const pay = { account: debt, method: "cash" };
    expect(store.refusal("treasury.pay", { ...pay, amount: tl(400) })).toBe(
      "Borcumuzdan fazlası ödenemez."
    );
    const { id: payment } = store.call<{ id: string }>("treasury.pay", {
      ...pay,
      amount: tl(200),
      note: "İlk ödeme",
    });
    expect(store.balance(debt)).toBe(-tl(124));
    expect(
      store
        .call<{ rows: Values[] }>("party.account.statement", { account: debt })
        .rows.at(-1)
    ).toMatchObject({ type: "Ödeme", description: "Nakit", debit: tl(200) });
    // The till's own list offers to take it back.
    const { rows } = store.call<{ rows: { id: string; undo: unknown }[] }>(
      "treasury.movements",
      { limit: 10 }
    );
    expect(rows.find((row) => row.id === payment)?.undo).not.toBeNull();
    store.call("treasury.pay.reverse", { payment, reason: "Yanlış hesap" });
    expect(store.balance(debt)).toBe(-tl(324));
    store.call("stock.receive.reverse", { receipt: id, reason: "İade" });
    expect([store.held(store.gloves), store.balance(debt)]).toEqual([0, 0]);
    expect(
      store.refusal("stock.receive.reverse", { receipt: id, reason: "Yine" })
    ).toBe("Bu mal kabul zaten geri alınmış.");
  });

  it("asks a tracked product's lot and its last day", () => {
    const store = openStore();
    const line = { product: store.vaccine.id, quantity: pieces(1) };
    expect(store.refusal("stock.receive", { lines: [line] })).toContain("ot");
    expect(
      store.refusal("stock.receive", { lines: [{ ...line, lot: "A1" }] })
    ).toContain("A1");
    expect(
      store.refusal("stock.receive", { on: "2027-01-01", lines: [line] })
    ).toBe("Gelecek bir gün yazılmaz.");
    const free = store.product("Pamuk");
    const id = store.receive([{ product: free.id, quantity: pieces(3) }]);
    store.call("stock.receive.reverse", { receipt: id, reason: "Yanlış" });
    expect(
      store.refusal("stock.receive.open", { receipt: store.ayse.id })
    ).toBe("Mal kabul bulunamadı.");
    expect(
      store.refusal(
        "stock.receipt:remove",
        versionOf(store.get("stock.receipt", id))
      )
    ).toBe("Mal kabul değiştirilmez; geri alıp yeniden yazın.");
  });
});

describe("what an encounter uses", () => {
  it("is what its services say, and comes back with its reopening", () => {
    const store = openStore();
    const encounter = store.see();
    // Nobody entered the gloves: the work did not wait for them.
    expect(store.held(store.gloves)).toBe(-2);
    expect(
      store.call("stock.recipe", {
        services: [{ service: store.exam.id, quantity: 3 }],
      })
    ).toMatchObject([
      {
        name: "Eldiven",
        unit: "adet",
        quantity: pieces(6),
        missing: pieces(6),
      },
    ]);
    expect(
      store.list("catalog.product", { filters: { critical: true } }).rows
    ).toMatchObject([{ name: "Eldiven" }]);
    store.call("encounters.reopen", { encounter, reason: "Eksik" });
    expect(store.held(store.gloves)).toBe(0);
    store.call("encounters.close", { encounter, services: [], supplies: [] });
    expect(store.held(store.gloves)).toBe(0);
  });

  it("takes the lot that expires first, and says who got it (S10)", () => {
    const store = openStore();
    twoLots(store);
    expect(store.get("catalog.product", store.vaccine.id)).toMatchObject({
      next_expiry: "2027-01-10",
    });
    const encounter = store.see({
      services: [],
      supplies: [
        { product: store.vaccine.id, quantity: pieces(2), price: tl(600) },
      ],
    });
    expect(store.owes()).toBe(tl(1200));
    expect(store.list("stock.usage", { search: "a1" }).rows).toMatchObject([
      { client: store.ayse.id, quantity: pieces(2), usage_status: "live" },
    ]);
    const lots = (filters: Values = {}) =>
      store.list("stock.lot", { filters }).rows;
    expect(lots()).toMatchObject([
      { lot_no: "B2", on_hand: pieces(4), lot_status: "ok" },
    ]);
    store.call("encounters.reopen", { encounter, reason: "Eksik" });
    expect(store.owes()).toBe(0);
    expect(lots({ status: ["soon"] })).toMatchObject([{ lot_no: "A1" }]);
    expect(
      store.list("stock.usage", { filters: { client: [store.ayse.id] } }).rows
    ).toMatchObject([{ usage_status: "reversed" }]);
  });

  it("does not give a lot that is not there or is past its day", () => {
    const store = openStore();
    twoLots(store);
    const consume = {
      client: store.ayse.id,
      product: store.vaccine.id,
      quantity: pieces(6),
    };
    store.later(30);
    expect(store.refusal("stock.consume", consume)).toBe(
      "“Karma aşı” için kullanılabilir lot yetmiyor (stokta 5); önce mal kabul yazın."
    );
    const [old] = store.list("stock.lot", { filters: { status: ["expired"] } })
      .rows as [Row];
    const line = { product: store.vaccine.id, lot: old.id };
    expect(
      store.refusal("stock.discard", {
        product: store.vaccine.id,
        quantity: pieces(1),
        reason: "SKT",
      })
    ).toBe("Düşülecek lotu seçin.");
    store.call("stock.discard", {
      ...line,
      quantity: pieces(1),
      reason: "Tarihi geçti",
    });
    expect(store.held(store.vaccine)).toBe(5);
    expect(
      store.refusal("stock.count", {
        lines: [{ product: store.vaccine.id, counted: 1 }],
      })
    ).toBe("“Karma aşı” lotlarıyla sayılır.");
  });
});

describe("a sale", () => {
  it("at the desk writes all of its lines or none, and asks for their money", () => {
    const store = openStore();
    store.receive([{ product: store.gloves.id, quantity: pieces(20) }]);
    const gloves = {
      product: store.gloves.id,
      quantity: pieces(2),
      price: tl(10),
    };
    const client = store.ayse.id;
    expect(
      store.refusal("stock.sell", {
        client,
        lines: [
          gloves,
          { product: store.vaccine.id, quantity: pieces(1), price: tl(400) },
        ],
      })
    ).toBe(
      "“Karma aşı” için kullanılabilir lot yetmiyor (stokta 0); önce mal kabul yazın."
    );
    expect([store.owes(), store.held(store.gloves)]).toEqual([0, 20]);
    const { usages } = store.call<{ usages: string[] }>("stock.sell", {
      client,
      lines: [gloves],
    });
    expect(store.held(store.gloves)).toBe(18);
    const debt = store.call<{ account: string; open: number }>(
      "billing.usage.debt",
      { usages }
    );
    expect(debt).toMatchObject({
      account: store.file(client).accountId,
      open: tl(20),
      charges: [{ amount: tl(20) }],
    });
    store.call("billing.collect", {
      account: debt.account,
      amount: debt.open,
      method: "cash",
    });
    expect(store.call("billing.usage.debt", { usages })).toBeNull();
  });

  it("is owed by its price, and taken back whole", () => {
    const store = openStore();
    store.receive([{ product: store.gloves.id, quantity: pieces(20) }]);
    const sale = {
      client: store.ayse.id,
      product: store.gloves.id,
      price: tl(10),
    };
    const { id } = store.call<{ id: string }>("stock.consume", {
      ...sale,
      quantity: pieces(3),
    });
    store.call("stock.consume", { ...sale, quantity: pieces(0.5) });
    expect([store.owes(), store.held(store.gloves)]).toEqual([tl(35), 16.5]);
    expect(
      store.list("stock.usage", { filters: { client: [store.ayse.id] } }).rows
    ).toHaveLength(2);
    store.call("stock.consume.reverse", { usage: id, reason: "İade" });
    expect([store.owes(), store.held(store.gloves)]).toEqual([tl(5), 19.5]);
    expect(
      store.refusal("stock.consume.reverse", { usage: id, reason: "Yine" })
    ).toBe("Bu kullanım zaten geri alınmış.");
    expect(
      store.refusal("stock.consume.reverse", {
        usage: store.ayse.id,
        reason: "Yok",
      })
    ).toBe("Kullanım bulunamadı.");
    expect(
      store.refusal("stock.consume", {
        ...sale,
        product: store.exam.id,
        quantity: 1,
      })
    ).toBe("Ürün bulunamadı.");
    const [file] = store.list("party.client").rows as [Row];
    expect(store.refusal("party.client:remove", versionOf(file))).not.toBe("");
  });
});

describe("the shelves", () => {
  it("are counted, and a product tells its movements", () => {
    const store = openStore();
    store.receive([{ product: store.gloves.id, quantity: pieces(20) }]);
    const count = (counted: number) =>
      store.call<{ differences: Values[] }>("stock.count", {
        lines: [{ product: store.gloves.id, counted: pieces(counted) }],
      }).differences;
    expect(count(20)).toEqual([]);
    expect(count(18)).toEqual([{ name: "Eldiven", difference: -pieces(2) }]);
    expect(count(25)).toEqual([{ name: "Eldiven", difference: pieces(7) }]);
    const { rows } = store.call<{ rows: { document: Values | null }[] }>(
      "stock.item.movements",
      { product: store.gloves.id }
    );
    expect(rows.map(({ document }) => document?.["label"])).toEqual([
      undefined,
      undefined,
      "Mal kabul",
    ]);
    expect(
      store.call("stock.item.view", { product: store.gloves.id })
    ).toMatchObject({ critical: pieces(10), belowCritical: false });
    for (const more of [{}, { size: "40x30" }])
      expect(
        store.call<{ html: string }>("stock.item.itemLabel", {
          product: store.gloves.id,
          ...more,
        }).html
      ).toContain("Eldiven");
  });

  it("are entered by hand, watched, and listed to be counted lot by lot", () => {
    const store = openStore();
    twoLots(store);
    const product = store.gloves.id;
    store.call("stock.item.enter", { product, quantity: pieces(3) });
    expect(store.held(store.gloves)).toBe(3);
    store.call("stock.item.settings", { product, critical: pieces(2) });
    expect(store.call("stock.item.view", { product })).toMatchObject({
      critical: pieces(2),
      belowCritical: false,
    });
    const sheet = (input: Values = {}) =>
      store.call<{ rows: Values[]; total: number }>("stock.count.sheet", input);
    expect(sheet()).toMatchObject({
      total: 3,
      rows: [
        { name: "Eldiven", lot: null, held: pieces(3) },
        { name: "Karma aşı", lotNo: "A1", held: pieces(1) },
        { name: "Karma aşı", lotNo: "B2", held: pieces(5) },
      ],
    });
    expect(sheet({ search: "karma", limit: 1 })).toMatchObject({
      total: 2,
      rows: [{ lotNo: "A1", expiresOn: "2027-01-10" }],
    });
    const [, , later] = sheet().rows as [Values, Values, Values];
    store.call("stock.count", {
      lines: [{ product: later["product"], lot: later["lot"], counted: 0 }],
    });
    expect(sheet().total).toBe(2);
  });

  it("keep the practice's own kinds of product", () => {
    const store = openStore();
    const added = store.add("catalog.group", { name: "Kompozit" });
    store.change("catalog.group", added, { name: "Kompozit dolgu" });
    const used = store.get("catalog.group", store.kind("Aşı"));
    expect(used["products"]).toBe(1);
    expect(store.refusal("catalog.group:remove", versionOf(used))).toBe(
      "Bu türde ürün var; önce ürünlerin türünü değiştirin."
    );
    store.call(
      "catalog.group:remove",
      versionOf(store.get("catalog.group", added.id))
    );
    expect(store.list("catalog.group").total).toBe(5);
    expect(
      store.list("catalog.product", {
        filters: { group: [store.kind("Aşı")] },
      }).rows
    ).toMatchObject([{ name: "Karma aşı", track_lots: true }]);
  });

  it("used during an encounter stays used when that is opened again", () => {
    const store = openStore();
    store.receive([{ product: store.gloves.id, quantity: pieces(20) }]);
    const [encounter] = store.call<{ ids: string[] }>("encounters.open", {
      client: store.ayse.id,
      staff: store.doctor.id,
      kind: "Muayene",
    }).ids as [string];
    store.call("stock.consume", {
      client: store.ayse.id,
      encounter,
      product: store.gloves.id,
      quantity: pieces(3),
      price: tl(10),
    });
    const close = (): unknown =>
      store.call("encounters.close", {
        encounter,
        services: [{ service: store.exam.id, quantity: 1 }],
      });
    close();
    expect(store.held(store.gloves)).toBe(15);
    store.call("encounters.reopen", { encounter, reason: "Eksik" });
    expect([store.held(store.gloves), store.owes()]).toEqual([17, tl(30)]);
    close();
    expect(store.held(store.gloves)).toBe(15);
    // A product's movement opens the visit it was used in, else the file it was sold to.
    store.call("stock.consume", {
      client: store.ayse.id,
      product: store.gloves.id,
      quantity: pieces(1),
      price: tl(10),
    });
    const opens = store
      .call<{ rows: { document: Values }[] }>("stock.item.movements", {
        product: store.gloves.id,
      })
      .rows.map(
        ({ document: { id, label, type } }) =>
          `${String(label)}: ${String(type)} ${String(id)}`
      );
    expect(new Set(opens).size).toBe(3);
    // The link is the file's name: it says where it goes, and for whom the product was used.
    const { name } = store.ayse as unknown as { name: string };
    expect(opens).toContain(`${name}: practice.encounter ${encounter}`);
    expect(opens).toContain(`${name}: practice.client ${store.ayse.id}`);
  });

  it("leaves the stock through a sector's own work, and comes back with it", () => {
    const store = openStore({
      operations: ({ operations }, { stock }) =>
        operationTable(operations, "core", {
          "deneme.give": operation({
            input: z.object({ client: z.string(), product: z.string() }),
            write: true,
            run: (given) => ({
              usage: stock.use({
                ...given,
                quantity: pieces(1),
                price: tl(400),
                encounter: null,
                staff: null,
                on: DAY,
              }),
            }),
          }),
          "deneme.take": operation({
            input: z.object({ usage: z.string() }),
            write: true,
            run: ({ usage }) => stock.giveBack(usage, "Yanlış aşı"),
          }),
        }),
    });
    const of = store.vaccine;
    store.receive([
      {
        product: of.id,
        quantity: pieces(3),
        lot: "A1",
        expiresOn: "2027-06-01",
      },
    ]);
    const { usage } = store.call<{ usage: string }>("deneme.give", {
      client: store.ayse.id,
      product: of.id,
    });
    expect([store.held(of), store.owes()]).toEqual([2, tl(400)]);
    store.call("deneme.take", { usage });
    expect([store.held(of), store.owes()]).toEqual([3, 0]);
  });
});
