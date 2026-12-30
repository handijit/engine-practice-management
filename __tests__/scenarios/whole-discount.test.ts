// İskonto: taken off a whole work, plan or encounter, and said by every paper of it.
import { describe, expect, it } from "vitest";

import { DAY, openPractice, tl } from "../support/practice";
import type { Row, Values } from "../support/practice";
import { WITHOUT_DISCOUNTS } from "../support/before";

const open = () => {
  const clinic = openPractice();
  const { add, answer, call, get, list } = clinic;
  const service = (name: string, lira: number): Row =>
    add("services.service", {
      name,
      sale_price: lira * 10_000,
      vat_rate: 1000,
      duration: 30,
    });
  const exam = service("Muayene", 1000);
  const filling = service("Dolgu", 3000);
  const doctor = clinic.employee("Dr. Elif Kaya");
  const ayse = clinic.client("Ayşe Demir");
  const charge = (what: Row, more: Values = {}): string =>
    call<{ id: string }>("billing.charge.add", {
      client: ayse.id,
      product: what.id,
      ...more,
    }).id;
  const plan = (): string => {
    const { id } = add("plans.plan", {
      client: ayse.id,
      title: "Tedavi planı",
      plan_kind: "treatment",
    });
    for (const what of [exam, filling])
      add("plans.item", { plan: id, service: what.id, quantity: 1 });
    return id;
  };
  return {
    ...clinic,
    ayse,
    charge,
    exam,
    filling,
    plan,
    service,
    account: (): string => clinic.file(ayse.id).accountId,
    owes: (): number =>
      (clinic.file(ayse.id).account as { balance: number }).balance,
    items: (of: string): Row[] =>
      list("plans.item", { filters: { plan: [of] } }).rows,
    planRow: (of: string): Row => get("plans.plan", of),
    row: (id: string): Row => get("billing.charge", id),
    paper: (output: string, record: string): string =>
      JSON.stringify(call("outputs.render", { output, record })),
    said: (channel: string, input: Values): string => {
      const given = answer<{
        ok: boolean;
        message: string;
        fields: { message: string }[];
      }>(channel, input);
      expect(given.ok).toBe(false);
      return given.fields[0]?.message ?? given.message;
    },
    begin: (): string =>
      call<{ ids: string[] }>("encounters.open", {
        client: ayse.id,
        staff: doctor.id,
        kind: "Görüşme",
      }).ids[0] as string,
  };
};

describe("a discount on the whole of a work", () => {
  it("is an amount that stays or a share that follows the price", () => {
    const { call, charge, exam, owes, row } = open();
    const id = charge(exam);
    call("billing.discount.set", { charges: [id], discount: { rate: 1000 } });
    expect(row(id)).toMatchObject({
      discount: tl(100),
      discount_rate: 1000,
      total: tl(900),
      open: tl(900),
    });
    call("billing.charge.change", { charge: id, price: tl(2000) });
    expect(row(id)).toMatchObject({ discount: tl(200), total: tl(1800) });
    call("billing.discount.set", {
      charges: [id],
      discount: { amount: tl(250) },
    });
    call("billing.charge.change", { charge: id, price: tl(1000) });
    expect(row(id)).toMatchObject({
      discount: tl(250),
      discount_rate: null,
      total: tl(750),
    });
    expect(owes()).toBe(tl(750));
    call("billing.discount.set", { charges: [id], discount: null });
    expect([row(id)["discount"], owes()]).toEqual([0, tl(1000)]);
  });

  it("is shared by several works to the last kuruş, and is never more than they cost", () => {
    const { call, charge, exam, filling, owes, said, service } = open();
    const charges = [exam, filling, service("Film", 333)].map((what) =>
      charge(what)
    );
    call("billing.discount.set", { charges, discount: { amount: tl(100) } });
    expect(owes()).toBe(tl(4233));
    expect(
      said("billing.discount.set", {
        charges,
        discount: { amount: tl(4334) },
      })
    ).toBe("İskonto toplamdan büyük olamaz.");
    expect(owes()).toBe(tl(4233));
  });

  it("is said under the lines of the invoice, whose total is what is owed", () => {
    const { account, call, charge, exam, filling, owes, paper, said } = open();
    const charges = [charge(exam), charge(filling)];
    call("billing.discount.set", { charges, discount: { rate: 1000 } });
    const { id, version } = call<{ id: string; version: number }>(
      "billing.invoice.draft",
      { account: account(), charges }
    );
    const issued = call<{ id: string }>("billing.invoice.issue", {
      invoice: id,
      version,
    });
    const { document } = call<{
      document: {
        documentDiscountInput: unknown;
        lines: { discountAmount: number }[];
        totals: { payable: number; documentDiscount: number };
      };
    }>("billing.invoice.open", { invoice: issued.id });
    expect(document.documentDiscountInput).toEqual({ rate: 1000 });
    expect(document.totals.payable).toBe(tl(3600));
    expect(document.totals.payable).toBe(owes());
    expect(paper("invoice", issued.id)).toContain("İskonto");
    expect(
      said("billing.discount.set", {
        charges: [charges[0]],
        discount: { rate: 500 },
      })
    ).toMatch(/fatura/iu);
  });

  it("stays with each line where the works were discounted one by one", () => {
    const { account, call, charge, exam, filling, owes } = open();
    const charges = [charge(exam), charge(filling)];
    call("billing.discount.set", {
      charges: [charges[0]],
      discount: { amount: tl(100) },
    });
    const { id } = call<{ id: string }>("billing.invoice.draft", {
      account: account(),
      charges,
    });
    const { document } = call<{
      document: { documentDiscountInput: unknown; totals: { payable: number } };
    }>("billing.invoice.open", { invoice: id });
    expect(document.documentDiscountInput).toBeNull();
    expect(document.totals.payable).toBe(owes());
  });
});

describe("a discount on a whole plan", () => {
  it("shows no part of itself on the items, and is on the plan, its paper and its quote", () => {
    const { call, items, paper, plan, planRow } = open();
    const id = plan();
    call("plans.discount.set", { plan: id, discount: { rate: 1000 } });
    expect(planRow(id)).toMatchObject({ total: tl(3600), discount: tl(400) });
    expect(items(id).map((item) => [item["discount"], item["total"]])).toEqual([
      [0, tl(1000)],
      [0, tl(3000)],
    ]);
    const text = paper("plan", id);
    for (const words of ["Ara toplam", "İskonto (%10)", "Genel toplam"])
      expect(text).toContain(words);
    const quote = call<{ id: string }>("quotes.fromPlan", {
      plan: id,
      validUntil: DAY,
    });
    expect(paper("quote", quote.id)).toContain("İskonto");
  });

  it("follows the items: a share again, an amount over what is left", () => {
    const { add, call, exam, items, plan, planRow } = open();
    const id = plan();
    call("plans.discount.set", { plan: id, discount: { rate: 1000 } });
    const added = add("plans.item", { plan: id, service: exam.id });
    expect(planRow(id)["discount"]).toBe(tl(500));
    call("plans.discount.set", { plan: id, discount: { amount: tl(300) } });
    // The item's own row changed with its part of the discount.
    const now = items(id).find((item) => item.id === added.id) as Row;
    call("plans.item:remove", { id: now.id, version: now["version"] });
    expect(items(id)).toHaveLength(2);
    expect(planRow(id)).toMatchObject({ discount: tl(300), total: tl(3700) });
  });

  it("goes on with what is done of it, and then only on what is not charged yet", () => {
    const { call, items, owes, plan, planRow, said } = open();
    const id = plan();
    call("plans.discount.set", { plan: id, discount: { amount: tl(400) } });
    const [first, second] = items(id) as [Row, Row];
    call("plans.decide", {
      plan: id,
      items: [first, second].map((item) => ({
        item: item.id,
        decision: "accepted",
      })),
    });
    call("plans.item.advance", { item: first.id });
    expect(owes()).toBe(tl(900));
    call("plans.discount.set", { plan: id, discount: { amount: tl(1000) } });
    expect(owes()).toBe(tl(900));
    expect(planRow(id)["discount"]).toBe(tl(1000));
    // What was charged keeps its part; the rest of the amount is on what is left.
    expect(items(id).map((item) => item["whole_discount"])).toEqual([
      tl(100),
      tl(900),
    ]);
    expect(
      said("plans.discount.set", {
        plan: id,
        discount: { amount: tl(50) },
      })
    ).toContain("daha az yazılamaz");
    call("plans.item.advance", { item: second.id });
    expect(owes()).toBe(tl(3000));
    expect(said("plans.discount.set", { plan: id, discount: null })).toMatch(
      /ücret|Biten/u
    );
  });

  it("is no part of an item the client said no to, and is in the next revision", () => {
    const { call, items, paper, plan, planRow } = open();
    const id = plan();
    call("plans.discount.set", { plan: id, discount: { rate: 1000 } });
    const [first, second] = items(id) as [Row, Row];
    call("plans.decide", {
      plan: id,
      items: [
        {
          item: first.id,
          decision: "declined",
          reason: "Fiyat",
          remindOn: "2027-03-01",
        },
        { item: second.id, decision: "accepted" },
      ],
    });
    expect(planRow(id)["accepted_total"]).toBe(tl(2700));
    // Nor is it in what the plan comes to, on the screen or on paper.
    expect(planRow(id)).toMatchObject({ total: tl(2700), discount: tl(300) });
    expect(paper("plan", id)).toMatch(
      /Ara toplam.*3\.000,00.*Genel toplam.*2\.700,00/su
    );
    const { id: next } = call<{ id: string }>("plans.revise", {
      plan: id,
      reason: "Fiyat",
    });
    expect(planRow(next)).toMatchObject({
      discount_rate: 1000,
      discount: tl(300),
    });
  });
});

describe("a discount said as an encounter ends", () => {
  it("is off the services and what was sold, once, however often it is opened again", () => {
    const { begin, call, exam, filling, owes } = open();
    const encounter = begin();
    const services = [
      { service: exam.id, quantity: 1 },
      { service: filling.id, quantity: 1 },
    ];
    const discount = { rate: 1000 };
    expect(
      call("encounters.preview", { encounter, services, discount })
    ).toMatchObject({ client: tl(3600), discount: tl(400), problem: null });
    expect(owes()).toBe(0);
    call("encounters.close", { encounter, services, discount });
    expect(owes()).toBe(tl(3600));
    for (let round = 0; round < 2; round += 1) {
      call("encounters.reopen", { encounter, reason: "Not eksik" });
      expect(owes()).toBe(0);
      expect(call("encounters.closing", { encounter })).toMatchObject({
        discount,
      });
      call("encounters.close", { encounter, services });
      expect(owes()).toBe(tl(3600));
    }
    call("encounters.reopen", { encounter, reason: "Not eksik" });
    call("encounters.close", { encounter, services, discount: null });
    expect(owes()).toBe(tl(4000));
  });

  it("says that it is more than the work, and ends nothing", () => {
    const { begin, call, exam, owes } = open();
    const encounter = begin();
    expect(
      call("encounters.preview", {
        encounter,
        services: [{ service: exam.id, quantity: 1 }],
        discount: { amount: tl(1001) },
      })
    ).toMatchObject({ problem: "İskonto toplamdan büyük olamaz." });
    expect(owes()).toBe(0);
  });
});

it("a file of before keeps every discount of a line and what it owes", () => {
  const { call, charge, engine, exam, owes, read, restart, row } = open();
  const id = charge(exam, { discount: tl(150) });
  engine().db.raw.exec(`${WITHOUT_DISCOUNTS}
    ALTER TABLE practice_encounter DROP COLUMN supplies_json;
    ALTER TABLE practice_encounter DROP COLUMN cancelled_on;
    ALTER TABLE practice_charge DROP COLUMN full_total;
    UPDATE practice_schema SET version = 8`);
  const kept = () =>
    read("SELECT id, discount, total, version FROM practice_charge");
  const before = kept();
  restart();
  expect(kept()).toEqual(before);
  expect([row(id)["discount"], owes()]).toEqual([tl(150), tl(850)]);
  call("billing.charge.change", { charge: id, price: tl(2000) });
  expect(row(id)).toMatchObject({ discount: tl(150), total: tl(1850) });
});
