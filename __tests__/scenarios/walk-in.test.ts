// Kayıtsız müşteri: products sold for cash to whoever has no file. Nothing can be owed there.
import { describe, expect, it } from "vitest";

import { openPractice, tl } from "../support/practice";
import type { Row, Values } from "../support/practice";

const pieces = (count: number): number => count * 10_000;

const open = () => {
  const clinic = openPractice();
  const { add, answer, call, list } = clinic;
  const [group] = list("catalog.group").rows as [Row];
  const food = add("catalog.product", {
    name: "Mama",
    group: group.id,
    sale_price: 2_000_000,
    vat_rate: 2000,
  });
  call("stock.receive", {
    lines: [{ product: food.id, quantity: pieces(10) }],
  });
  const line = { product: food.id, quantity: pieces(2), price: tl(200) };
  return {
    ...clinic,
    food,
    line,
    sell: (more: Values = {}) =>
      call<{ usages: string[]; payment: string }>("stock.sell", {
        client: null,
        lines: [line],
        method: "cash",
        ...more,
      }),
    held: (): number =>
      (clinic.get("catalog.product", food.id)["on_hand"] as number) / 10_000,
    till: (): number =>
      call<{ tills: [{ summary: { expected: number } }] }>(
        "treasury.session.read",
        {}
      ).tills[0].summary.expected,
    refused: (channel: string, input: Values) => {
      const given = answer<{
        ok: boolean;
        message: string;
        details?: Values;
        fields: { message: string }[];
      }>(channel, input);
      expect(given.ok).toBe(false);
      return { ...given, said: given.fields[0]?.message ?? given.message };
    },
  };
};

describe("a sale to whoever is not written down", () => {
  it("moves the stock, the till and the turnover, and leaves no debt", () => {
    const { held, list, sell, till } = open();
    const before = till();
    sell();
    expect(held()).toBe(8);
    expect(till() - before).toBe(tl(400));
    expect(list("billing.charge").rows).toMatchObject([
      { client: null, total: tl(400), open: 0 },
    ]);
    expect(list("stock.usage").rows).toMatchObject([
      { client: null, total: tl(400) },
    ]);
    expect(list("billing.payment").rows).toMatchObject([{ amount: tl(400) }]);
  });

  it("opens no file: no list, no search and no debtor shows one", () => {
    const { call, list, sell } = open();
    sell();
    sell();
    expect(list("party.client").rows).toEqual([]);
    expect(list("party.client", { search: "Kayıtsız" }).rows).toEqual([]);
    expect(
      call<{ rows: Row[] }>("party.account.debtors", { limit: 10 }).rows
    ).toEqual([]);
    // Both sales are on the one file nobody sees.
    expect(
      new Set(list("billing.payment").rows.map((row) => row["payer"])).size
    ).toBe(1);
  });

  it("is paid at once, less its discount", () => {
    const { held, list, sell } = open();
    sell({ discount: { rate: 1000 } });
    expect(list("billing.payment").rows).toMatchObject([{ amount: tl(360) }]);
    expect(held()).toBe(8);
  });

  it("asks for the method before it writes anything", () => {
    const { held, line, list, refused } = open();
    expect(refused("stock.sell", { client: null, lines: [line] }).said).toBe(
      "Kayıtsız müşteri peşin öder; ödeme şeklini seçin."
    );
    expect(held()).toBe(10);
    expect(list("billing.charge").rows).toEqual([]);
  });

  it("gives the money back when it is cancelled, and keeps none", () => {
    const { answer, held, refused, sell, till } = open();
    const before = till();
    const [usage] = sell().usages as [string];
    expect(refused("stock.consume.reverse", { usage }).details).toMatchObject({
      ask: "money",
      amount: tl(400),
    });
    expect(
      refused("stock.consume.reverse", { usage, money: "keep" }).said
    ).toContain("peşindir");
    expect(held()).toBe(8);
    expect(
      answer("stock.consume.reverse", { usage, money: "give_back" })
    ).toMatchObject({ ok: true });
    expect([held(), till()]).toEqual([10, before]);
  });

  it("refuses whatever would leave it owing", () => {
    const { list, refused, sell } = open();
    const { payment } = sell();
    const [charge] = list("billing.charge").rows as [Row];
    const said = [
      refused("billing.collect.reverse", { payment, reason: "Yanlış" }),
      refused("billing.refund", {
        payment,
        amount: tl(100),
        method: "cash",
        reason: "Yanlış",
      }),
      refused("billing.discount.set", {
        charges: [charge.id],
        discount: { amount: tl(50) },
      }),
    ];
    for (const { said: sentence } of said)
      expect(sentence).toContain("Kayıtsız müşteriye satış peşindir");
  });
});

describe("a day end far from the count", () => {
  const closing = (off: number) => {
    const clinic = open();
    clinic.sell();
    const { rows } = clinic.call<{ rows: { id: string }[] }>(
      "treasury.session.list",
      {}
    );
    return {
      ...clinic,
      input: {
        counts: [
          {
            sessionId: rows[0]?.id,
            counted: clinic.till() + off,
            note: "Sayım farkı",
          },
        ],
      },
    };
  };

  it("is asked about from 1.000 TL on, and closes once it is said yes to", () => {
    const { answer, input, refused } = closing(tl(1_000));
    expect(refused("treasury.session.close", input).details).toMatchObject({
      accept: "large_difference",
    });
    expect(
      answer("treasury.session.close", {
        ...input,
        accept: ["large_difference"],
      })
    ).toMatchObject({ ok: true });
  });

  it("is not asked about under that", () => {
    const { answer, input } = closing(tl(1_000) - 1);
    expect(answer("treasury.session.close", input)).toMatchObject({ ok: true });
  });
});
