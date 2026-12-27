// A charge changed or cancelled later: its own day stays, the difference is the day's it was made.
import { addDays } from "@handijitcom/date";
import { describe, expect, it } from "vitest";

import { DAY, openPractice, tl } from "../support/practice";
import type { Practice, Values } from "../support/practice";

const LATER = addDays(DAY, 2);

const openDesk = () => {
  const clinic = openPractice();
  const exam = clinic.add("services.service", {
    name: "Muayene",
    sale_price: 10_000_000,
    vat_rate: 1000,
    duration: 30,
  });
  const ayse = clinic.client("Ayşe Demir").id;
  const owe = (more: Values = {}): string =>
    clinic.call<{ id: string }>("billing.charge.add", {
      client: ayse,
      product: exam.id,
      price: tl(1000),
      ...more,
    }).id;
  return { ...clinic, exam, ayse, owe };
};
/** A report's rows in all its days, the oldest first. */
const rowsOf = (clinic: Practice, id: string): Values[] =>
  clinic
    .call<{ rows: { values: Values }[] }>("dashboard.report.page", {
      id,
      request: {
        filters: { period: { from: null, to: null } },
        ...(id === "daily" ? {} : { grouping: null }),
        sort: { key: "date", direction: "asc" },
      },
    })
    .rows.map(({ values }) => values);
const amounts = (rows: Values[], key: string) =>
  rows.map((row) => [row["date"], row[key]]);
const statementOf = (clinic: ReturnType<typeof openDesk>) => {
  const { accountId } = clinic.file(clinic.ayse);
  return clinic
    .engine()
    .services.party.ledger.statement({ accountId } as never);
};

describe("a charge that changes on a later day", () => {
  it("leaves its day's income and writes the difference on the day of the change", () => {
    const clinic = openDesk();
    const charge = clinic.owe();
    clinic.later(2);
    clinic.call("billing.charge.change", { charge, price: tl(1400) });
    expect(amounts(rowsOf(clinic, "revenue"), "total")).toEqual([
      [DAY, tl(1000)],
      [LATER, tl(400)],
    ]);
    expect(amounts(rowsOf(clinic, "revenue"), "quantity")).toEqual([
      [DAY, 10_000],
      [LATER, 0],
    ]);
    expect(amounts(rowsOf(clinic, "daily"), "charged")).toEqual([
      [DAY, tl(1000)],
      [LATER, tl(400)],
    ]);

    clinic.later(1);
    clinic.call("billing.charge.cancel", { charge, reason: "Yanlış" });
    expect(amounts(rowsOf(clinic, "revenue"), "total")).toEqual([
      [DAY, tl(1000)],
      [LATER, tl(400)],
      [addDays(DAY, 3), -tl(1400)],
    ]);
    expect(JSON.stringify(statementOf(clinic))).toContain(LATER);
  });

  it("is as if it had always been so when it changes within its day", () => {
    const clinic = openDesk();
    const [kept, gone] = [clinic.owe(), clinic.owe()];
    clinic.call("billing.charge.change", { charge: kept, price: tl(700) });
    clinic.call("billing.charge.cancel", { charge: gone, reason: "Yanlış" });
    expect(amounts(rowsOf(clinic, "revenue"), "total")).toEqual([
      [DAY, tl(700)],
    ]);
  });

  it("keeps its payment day, and its first day where it is owed", () => {
    const clinic = openDesk();
    const charge = clinic.owe({ dueOn: addDays(DAY, 10) });
    clinic.later(2);
    clinic.call("billing.charge.change", { charge, price: tl(1400) });
    expect(clinic.call("billing.charge.open", { charge })).toMatchObject({
      on: DAY,
      debts: [{ amount: tl(1400), dueOn: addDays(DAY, 10) }],
    });
  });

  it("moves an institution's part on the day it is named", () => {
    const clinic = openDesk();
    const insurers = ["Ege Sigorta", "Batı Sigorta"].map((name) => {
      const { id } = clinic.institution(name);
      clinic.add("services.coverage-rule", {
        institution: id,
        share_kind: "percent",
        rate: 7000,
      });
      return id;
    }) as [string, string];
    const charge = clinic.owe({ institution: insurers[0] });
    clinic.later(2);
    clinic.call("billing.charge.change", {
      charge,
      institution: insurers[1],
    });
    const said = rowsOf(clinic, "institutions")
      .map(({ date, institution, open, share }) =>
        [date, institution, share, open].join(" ")
      )
      .sort();
    expect(said).toEqual(
      [
        [DAY, "Ege Sigorta", tl(700), 0].join(" "),
        [LATER, "Ege Sigorta", -tl(700), 0].join(" "),
        [LATER, "Batı Sigorta", tl(700), tl(700)].join(" "),
      ].sort()
    );
    // Another price is the same institution's: what is open is said once.
    clinic.later(1);
    clinic.call("billing.charge.change", { charge, price: tl(2000) });
    expect(
      rowsOf(clinic, "institutions")
        .filter(({ institution }) => institution === "Batı Sigorta")
        .map(({ open, share }) => [share, open])
    ).toEqual([
      [tl(700), tl(1400)],
      [tl(700), 0],
    ]);
  });

  it("goes whole to a payment plan and back without touching the days before", () => {
    const clinic = openDesk();
    const charge = clinic.owe();
    clinic.later(2);
    const { id: plan } = clinic.call<{ id: string }>("billing.plan.create", {
      client: clinic.ayse,
      charges: [charge],
      downPayment: 0,
      count: 2,
      firstDue: addDays(DAY, 30),
    });
    clinic.later(1);
    clinic.call("billing.plan.cancel", {
      plan,
      reason: "Vazgeçti",
    });
    expect(amounts(rowsOf(clinic, "revenue"), "total")).toEqual([
      [DAY, tl(1000)],
    ]);
    expect(clinic.call("billing.charge.open", { charge })).toMatchObject({
      debts: [{ open: tl(1000) }],
    });
  });
});

describe("a file of an earlier version", () => {
  it("has each live charge whole on its own day", async () => {
    const { CHARGE_DAYS_SQL } = await import("../../lib/sqlite/schema");
    const clinic = openDesk();
    clinic.owe();
    const gone = clinic.owe();
    clinic.call("billing.charge.cancel", { charge: gone, reason: "Yanlış" });
    const before = rowsOf(clinic, "revenue");
    const { raw } = clinic.engine().db;
    raw.exec("DELETE FROM practice_charge_day");
    raw.exec(CHARGE_DAYS_SQL);
    expect(rowsOf(clinic, "revenue")).toEqual(before);
  });

  it("has the staff of each day, and what was finished of its plans", async () => {
    const { DAY_STAFF_SQL } = await import("../../lib/sqlite/schema");
    const clinic = openDesk();
    const { add, call } = clinic;
    const staff = clinic.employee("Dr. Elif Kaya");
    clinic.owe();
    const service = add("services.service", {
      name: "Dolgu",
      sale_price: 10_000_000,
      vat_rate: 1000,
      duration: 30,
    });
    const plan = add("plans.plan", {
      client: clinic.client("Bora Can").id,
      title: "Tedavi",
      plan_kind: "treatment",
      staff: staff.id,
    });
    const items = [1, 2].map((quantity) =>
      add("plans.item", { plan: plan.id, service: service.id, quantity })
    );
    call("plans.present", { plan: plan.id });
    call("plans.decide", {
      plan: plan.id,
      items: items.map(({ id }) => ({ item: id, decision: "accepted" })),
    });
    call("plans.item.advance", { item: items[0]?.id });
    const { raw } = clinic.engine().db;
    const kept = () => [
      rowsOf(clinic, "revenue"),
      raw
        .prepare(
          `SELECT plan_item_id, changed_on, service_id, staff_id, attributes_json, quantity, amount
           FROM practice_plan_item_day`
        )
        .all(),
    ];
    const before = kept();
    expect(before[1]).toMatchObject([{ staff_id: staff.id, amount: tl(1000) }]);
    raw.exec(`DROP INDEX practice_charge_day_staff_idx;
      DROP TABLE practice_plan_item_day;
      ALTER TABLE practice_charge_day DROP COLUMN staff_id;`);
    raw.exec(DAY_STAFF_SQL);
    expect(kept()).toEqual(before);
  });
});
