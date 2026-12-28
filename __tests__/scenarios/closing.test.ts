// The end of an encounter: what it starts from, who will owe how much, and what stays when it is
// opened again to correct a note.
import { describe, expect, it } from "vitest";

import { DAY, openPractice, tl } from "../support/practice";
import { WITHOUT_DISCOUNTS } from "../support/before";
import type { Row, Values } from "../support/practice";

const pieces = (count: number): number => count * 10_000;
type Preview = {
  problem: string | null;
  client: number;
  institutions: { name: string; amount: number }[];
  lines: Values[];
  supplies: Values[];
};
type Start = {
  services: { service: string; quantity: number; price: number | null }[];
  planItems: string[];
  supplies:
    { product: string; quantity: number; price: number | null }[] | null;
  clientName: string;
};

const openClinic = () => {
  const clinic = openPractice();
  const { add, call } = clinic;
  const doctor = clinic.employee("Dr. Elif Kaya");
  const service = (name: string, lira: number, more: Values = {}): Row =>
    add("services.service", {
      name,
      sale_price: lira * 10_000,
      vat_rate: 1000,
      duration: 30,
      ...more,
    });
  const ayse = clinic.client("Ayşe Demir");
  const begin = (more: Values = {}): string =>
    call<{ ids: string[] }>("encounters.open", {
      client: ayse.id,
      staff: doctor.id,
      kind: "Görüşme",
      ...more,
    }).ids[0] as string;
  return {
    ...clinic,
    ayse,
    begin,
    doctor,
    service,
    exam: service("Muayene", 1000),
    owes: (): number =>
      (clinic.file(ayse.id).account as { balance: number }).balance,
    charges: (): Row[] =>
      clinic.list("billing.charge", {
        filters: { client: [ayse.id], status: ["open", "paid"] },
      }).rows,
    close: (encounter: string, services?: readonly Values[]): void => {
      call("encounters.close", {
        encounter,
        ...(services === undefined ? {} : { services }),
      });
    },
    reopen: (encounter: string): void => {
      call("encounters.reopen", { encounter, reason: "Not eksik" });
    },
    start: (from: Values): Start => call<Start>("encounters.closing", from),
    preview: (what: Values): Preview =>
      call<Preview>("encounters.preview", what),
    /** Ends it once more as the closing step offers it. */
    closeAgain: (encounter: string): void => {
      const { planItems, services } = call<Start>("encounters.closing", {
        encounter,
      });
      expect(planItems).toEqual([]);
      call("encounters.close", {
        encounter,
        services: services.map(({ quantity, service: done }) => ({
          service: done,
          quantity,
        })),
      });
    },
  };
};

describe("an encounter opened again to correct its note", () => {
  it("offers what was done, and a price written by hand stays (P23, D15, V9)", () => {
    const clinic = openClinic();
    const visit = clinic.begin();
    clinic.close(visit, [{ service: clinic.exam.id, quantity: 1 }]);
    const [charge] = clinic.charges() as [Row];
    clinic.call("billing.charge.change", {
      charge: charge.id,
      price: tl(800),
      discount: { amount: tl(50) },
    });
    clinic.call("billing.charge.setDue", {
      charge: charge.id,
      dueOn: "2027-02-01",
    });
    expect(clinic.owes()).toBe(tl(750));

    clinic.reopen(visit);
    expect(clinic.owes()).toBe(0);
    expect(clinic.start({ encounter: visit }).services).toMatchObject([
      { service: clinic.exam.id, quantity: 1, price: tl(800) },
    ]);
    clinic.closeAgain(visit);
    expect(clinic.owes()).toBe(tl(750));
    const [again] = clinic.charges() as [Row];
    expect(
      clinic.call("billing.charge.open", { charge: again.id })
    ).toMatchObject({
      discount: tl(50),
      unitPrice: tl(800),
      debts: [{ dueOn: "2027-02-01" }],
    });

    // Once more, and the price is said to be the list's: the discount is of the whole work and has a
    // box of its own, so it stays until it is taken off there.
    const atList = [{ service: clinic.exam.id, quantity: 1, price: null }];
    clinic.reopen(visit);
    clinic.close(visit, atList);
    expect(clinic.owes()).toBe(tl(950));
    clinic.reopen(visit);
    clinic.call("encounters.close", {
      encounter: visit,
      services: atList,
      discount: null,
    });
    expect(clinic.owes()).toBe(tl(1000));
  });

  it("keeps the price of its own day, whatever the list became since", () => {
    const clinic = openClinic();
    const { add, exam } = clinic;
    const control = clinic.service("Kontrol", 400);
    const visit = clinic.begin();
    // One price written by hand, the other the list's; 100 TL off the whole of it.
    clinic.call("encounters.close", {
      encounter: visit,
      services: [
        { service: exam.id, quantity: 1, price: tl(900) },
        { service: control.id, quantity: 1 },
      ],
      discount: { amount: tl(100) },
    });
    expect(clinic.owes()).toBe(tl(1200));
    const relist = (lira: number): void => {
      for (const { id } of [exam, control])
        add("services.service", {
          id,
          version: clinic.get("services.service", id).version,
          sale_price: lira * 10_000,
        });
    };
    const standing = (): unknown[] =>
      clinic
        .charges()
        .map(
          ({
            product_id: product,
            unit_price: price,
            total,
            whole_discount: part,
          }) => [product, price, total, part]
        )
        .toSorted();
    const before = standing();
    for (const raise of [0, 200]) {
      clinic.reopen(visit);
      const start = clinic.start({ encounter: visit });
      expect(start.services).toMatchObject([
        { service: exam.id, price: tl(900) },
        { service: control.id },
      ]);
      expect(start).toMatchObject({ discount: { amount: tl(100) } });
      // The list changes once more while it is open.
      relist(700 + raise);
      // What the step shows before it is pressed is what it writes.
      expect(
        clinic.preview({
          encounter: visit,
          services: start.services.map(({ service, quantity }) => ({
            service,
            quantity,
          })),
        })
      ).toMatchObject({
        client: tl(1200),
        discount: tl(100),
      });
      clinic.closeAgain(visit);
      expect(clinic.owes()).toBe(tl(1200));
      expect(standing()).toEqual(before);
    }
  });

  it("takes a line's own discount and the whole one off once each", () => {
    const clinic = openClinic();
    const visit = clinic.begin();
    clinic.close(visit, [{ service: clinic.exam.id, quantity: 1 }]);
    const [charge] = clinic.charges() as [Row];
    clinic.call("billing.charge.change", {
      charge: charge.id,
      discount: { amount: tl(150) },
    });
    // As it was kept before there was a discount of the whole work: the line's own.
    clinic
      .engine()
      .data.db.exec(
        "UPDATE practice_charge SET whole_discount = NULL, whole_rate = NULL"
      );
    clinic.reopen(visit);
    clinic.call("encounters.close", {
      encounter: visit,
      services: [{ service: clinic.exam.id, quantity: 1 }],
      discount: { rate: 1000 },
    });
    // 1.000 − 150 = 850, and a tenth of it.
    const owed = tl(765);
    expect(clinic.owes()).toBe(owed);
    for (const discounted of [owed, owed]) {
      clinic.reopen(visit);
      clinic.closeAgain(visit);
      expect(clinic.owes()).toBe(discounted);
    }
  });

  it("does not bring back a charge taken off by hand", () => {
    const clinic = openClinic();
    const visit = clinic.begin();
    clinic.close(visit, [{ service: clinic.exam.id, quantity: 1 }]);
    const [charge] = clinic.charges() as [Row];
    clinic.call("billing.charge.cancel", {
      charge: charge.id,
      reason: "Ücretsiz bakıldı",
    });
    clinic.reopen(visit);
    clinic.closeAgain(visit);
    expect(clinic.owes()).toBe(0);
  });

  it("keeps who was taken off it, and follows a policy that was corrected", () => {
    const clinic = openClinic();
    const { add, call } = clinic;
    const [axa, allianz] = ["AXA", "Allianz"].map((name) => {
      const card = clinic.institution(name);
      add("services.coverage-rule", {
        institution: card["account_id"],
        share_kind: "percent",
        rate: 5000,
      });
      return card;
    }) as [Row, Row];
    const policy = add("party.coverage", {
      client: clinic.ayse.id,
      institution: axa.id,
    });
    const taken = clinic.begin();
    clinic.close(taken, [{ service: clinic.exam.id, quantity: 1 }]);
    expect(clinic.owes()).toBe(tl(500));
    const [charge] = clinic.charges() as [Row];
    call("billing.charge.change", { charge: charge.id, institution: null });
    clinic.reopen(taken);
    clinic.closeAgain(taken);
    expect(clinic.owes()).toBe(tl(1000));

    const named = clinic.begin();
    clinic.close(named, [{ service: clinic.exam.id, quantity: 1 }]);
    const other = clinic
      .charges()
      .find((row) => row["institution_share"] === tl(500)) as Row;
    call("billing.charge.change", {
      charge: other.id,
      institution: allianz["account_id"],
    });
    clinic.reopen(named);
    clinic.closeAgain(named);
    const owed = (card: Row): number =>
      call<{ balance: number }>("party.account.state", {
        account: card["account_id"],
      }).balance;
    expect([owed(axa), owed(allianz)]).toEqual([0, tl(500)]);

    // The policy itself was wrong: the next end is written on the right one.
    const plain = clinic.begin();
    clinic.close(plain, [{ service: clinic.exam.id, quantity: 1 }]);
    expect(owed(axa)).toBe(tl(500));
    clinic.reopen(plain);
    clinic.change("party.coverage", policy, {
      client: clinic.ayse.id,
      institution: allianz.id,
    });
    clinic.closeAgain(plain);
    expect([owed(axa), owed(allianz)]).toEqual([0, tl(1000)]);
  });

  it("uses again what it had used, at the price it was sold for (V9)", () => {
    const clinic = openClinic();
    const { add, call } = clinic;
    const product = (name: string): Row =>
      add("catalog.product", {
        name,
        group: (clinic.list("catalog.group").rows[0] as Row).id,
        vat_rate: 2000,
        sale_price: 450 * 10_000,
      });
    const [food, gloves] = [product("Mama"), product("Eldiven")];
    call("stock.item.enter", { product: food.id, quantity: pieces(10) });
    const held = (): number =>
      clinic.get("catalog.product", food.id)["on_hand"] as number;
    const visit = clinic.begin();
    call("encounters.close", {
      encounter: visit,
      services: [{ service: clinic.exam.id }],
      supplies: [
        { product: food.id, quantity: pieces(2), price: tl(450) },
        { product: gloves.id, quantity: pieces(1) },
      ],
    });
    expect([held(), clinic.owes()]).toEqual([pieces(8), tl(1900)]);
    clinic.reopen(visit);
    expect([held(), clinic.owes()]).toEqual([pieces(10), 0]);
    expect(clinic.start({ encounter: visit }).supplies).toMatchObject([
      { product: food.id, name: "Mama", quantity: pieces(2), price: tl(450) },
      { product: gloves.id, quantity: pieces(1), price: null },
    ]);
    clinic.closeAgain(visit);
    expect([held(), clinic.owes()]).toEqual([pieces(8), tl(1900)]);
  });

  it("a file of an earlier version keeps every encounter, and ends one it had open again", () => {
    const clinic = openClinic();
    const [first, second] = [clinic.begin(), clinic.begin()];
    for (const visit of [first, second])
      clinic.close(visit, [{ service: clinic.exam.id, quantity: 1 }]);
    clinic.reopen(second);
    const columns = () =>
      clinic
        .read<{ name: string }>(
          "SELECT name FROM pragma_table_info('practice_encounter')"
        )
        .map(({ name }) => name);
    const named = columns();
    // Until step 9 an encounter did not say what it had used.
    clinic.engine().db.raw.exec(`
      ALTER TABLE practice_encounter DROP COLUMN supplies_json;
      ALTER TABLE practice_encounter DROP COLUMN cancelled_on;
      ${WITHOUT_DISCOUNTS}
      ALTER TABLE practice_charge DROP COLUMN full_total;
      UPDATE practice_schema SET version = 8`);
    const kept = () =>
      clinic.read(
        `SELECT ${named.filter((name) => !["supplies_json", "cancelled_on", "discount_json"].includes(name)).join(", ")}
         FROM practice_encounter ORDER BY id`
      );
    const before = kept();
    clinic.restart();
    expect([columns(), kept()]).toEqual([named, before]);
    expect(clinic.start({ encounter: second }).supplies).toBeNull();
    clinic.closeAgain(second);
    expect(clinic.owes()).toBe(tl(2000));
  });

  it("a plan's item done once more costs what was agreed by hand", () => {
    const clinic = openClinic();
    const { call } = clinic;
    const { id: plan } = clinic.add("plans.plan", {
      client: clinic.ayse.id,
      title: "Plan",
      plan_kind: "treatment",
    });
    const { id: item } = clinic.add("plans.item", {
      plan,
      service: clinic.exam.id,
      quantity: 1,
    });
    call("plans.present", { plan });
    call("plans.decide", {
      plan,
      items: [{ item, decision: "accepted" }],
    });
    const visit = clinic.begin();
    clinic.close(visit, [{ service: clinic.exam.id, planItem: item }]);
    const [charge] = clinic.charges() as [Row];
    call("billing.charge.change", { charge: charge.id, price: tl(700) });
    clinic.reopen(visit);
    expect(clinic.start({ encounter: visit })).toMatchObject({
      services: [],
      planItems: [item],
    });
    clinic.close(visit, [{ service: clinic.exam.id, planItem: item }]);
    expect(clinic.owes()).toBe(tl(700));
  });
});

describe("what the closing step starts from", () => {
  it("is the service the encounter is named after, when nothing else says it (V8)", () => {
    const clinic = openClinic();
    const visit = clinic.begin({ kind: "muayene" });
    expect(clinic.start({ encounter: visit })).toMatchObject({
      clientName: "Ayşe Demir",
      services: [{ service: clinic.exam.id, name: "Muayene", quantity: 1 }],
      supplies: null,
    });
    expect(clinic.start({ encounter: clinic.begin() }).services).toEqual([]);
  });

  it("is what the desk charged, and is not charged twice (V19)", () => {
    const clinic = openClinic();
    const { id } = clinic.call<{ id: string }>("reception.admit", {
      client: clinic.ayse.id,
      staff: clinic.doctor.id,
      services: [{ service: clinic.exam.id }],
    });
    expect(clinic.start({ reception: id }).services).toMatchObject([
      { service: clinic.exam.id, quantity: 1 },
    ]);
    const { lines, client } = clinic.preview({
      reception: id,
      services: [{ service: clinic.exam.id }],
    });
    expect(lines).toMatchObject([{ charged: 1, client: 0 }]);
    expect(client).toBe(0);
    // Neither question left an encounter behind.
    expect(clinic.list("encounters.encounter").total).toBe(0);
  });

  it("ends an appointment and an admission as an encounter does (D17, A1)", () => {
    const clinic = openClinic();
    const { call } = clinic;
    const { id: appointment } = call<{ id: string }>("calendar.book", {
      client: clinic.ayse.id,
      service: clinic.exam.id,
      staff: clinic.doctor.id,
      startsAt: `${DAY}T10:00`,
    });
    expect(clinic.start({ appointment }).services).toMatchObject([
      { service: clinic.exam.id },
    ]);
    call("encounters.close", {
      appointment,
      services: [{ service: clinic.exam.id }],
    });
    expect(clinic.owes()).toBe(tl(1000));
    expect(clinic.get("calendar.appointment", appointment)).toMatchObject({
      appointment_status: "done",
    });

    const { id: reception } = call<{ id: string }>("reception.admit", {
      client: clinic.ayse.id,
    });
    // Nobody is written to see them: who did is asked first.
    expect(clinic.start({ reception })).toMatchObject({ needsStaff: true });
    const opened = clinic.begin({ reception, client: null });
    expect(clinic.begin({ reception, client: null })).toBe(opened);
    expect(
      call<{ encounter: string }>("encounters.close", {
        reception,
        staff: clinic.doctor.id,
        services: [{ service: clinic.exam.id }],
      }).encounter
    ).toBe(opened);
    expect(clinic.owes()).toBe(tl(2000));
    expect(clinic.answer("encounters.close", {})).toMatchObject({
      ok: false,
      message: "Neyin bittiği anlaşılmadı.",
    });
  });
});

describe("the question of who will owe how much", () => {
  it("is answered to the kuruş, and writes nothing (P14, R9)", () => {
    const clinic = openClinic();
    const { add, call } = clinic;
    const axa = clinic.institution("AXA");
    const group = clinic.service("Grup", 400);
    const grant = (service: Row, amount: number): void => {
      call("plans.entitlement.grant", {
        client: clinic.ayse.id,
        service: service.id,
        source: "report",
        amount,
        from: DAY,
        to: null,
      });
    };
    grant(group, 2);
    const visit = clinic.begin();
    const ask = { encounter: visit, services: [{ service: group.id }] };
    // Its report names nobody who pays.
    expect(clinic.preview(ask)).toMatchObject({
      client: 0,
      institutions: [],
      lines: [{ given: 1, isUnowed: true, left: 1, client: 0 }],
    });
    add("party.coverage", { client: clinic.ayse.id, institution: axa.id });
    const both = {
      ...ask,
      services: [
        { service: group.id, quantity: 3 },
        { service: clinic.exam.id, price: tl(900) },
      ],
    };
    expect(clinic.preview(both)).toMatchObject({
      problem: null,
      client: tl(1300),
      institutions: [{ name: "AXA", amount: tl(800) }],
      lines: [
        { given: 2, isUnowed: false, left: 0, client: tl(400) },
        { given: 0, left: null, client: tl(900), unitPrice: tl(900) },
      ],
    });
    expect([clinic.owes(), clinic.charges()]).toEqual([0, []]);
    expect(clinic.call("encounters.get", { encounter: visit })).toMatchObject({
      status: "open",
    });
    call("encounters.close", both);
    expect(clinic.owes()).toBe(tl(1300));
  });

  it("says what stops the end, and what the stock does not have (V7)", () => {
    const clinic = openClinic();
    const food = clinic.add("catalog.product", {
      name: "Mama",
      group: (clinic.list("catalog.group").rows[0] as Row).id,
      vat_rate: 2000,
      sale_price: 450 * 10_000,
    });
    const visit = clinic.begin();
    const ask = (more: Values = {}): Preview =>
      clinic.preview({
        encounter: visit,
        supplies: [{ product: food.id, quantity: pieces(20), ...more }],
      });
    // Never counted nor received: the practice does not keep it.
    expect(ask().supplies).toMatchObject([{ isShort: false }]);
    clinic.call("stock.item.enter", {
      product: food.id,
      quantity: pieces(10),
    });
    expect(ask({ price: tl(450) })).toMatchObject({
      client: tl(9000),
      supplies: [{ isShort: true, onHand: pieces(10), client: tl(9000) }],
    });
    expect(
      clinic.preview({ encounter: visit, nextControlOn: "2020-01-01" })
    ).toMatchObject({
      problem: "Sonraki kontrol daha ileri bir gün olmalı.",
      lines: [],
    });
    expect(() =>
      clinic.preview({ encounter: visit, services: "yanlış" })
    ).toThrow();
  });
});
