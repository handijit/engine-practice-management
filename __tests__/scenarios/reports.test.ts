import { practiceReports } from "@handijitcom/engine-practice-management";
import { initialValues } from "@handijitcom/report";
import { describe, expect, it } from "vitest";

import { DAY, openPractice, tl } from "../support/practice";
import type { Practice, Row, Values } from "../support/practice";

/** A report's rows, opened as its screen opens it: with the definition's own filters. */
const page = (
  practice: Practice,
  report: string,
  { filters = {}, ...request }: Values = {}
): Values[] =>
  practice
    .call<{ rows: { values: Values }[] }>("dashboard.report.page", {
      id: report,
      request: {
        ...request,
        filters: {
          ...initialValues(
            practiceReports(String).find(({ id }) => id === report) as never,
            new Date(practice.clock.now).toISOString().slice(0, 10)
          ),
          ...(filters as Values),
        },
      },
    })
    .rows.map(({ values }) => values);

/** A clinic with a doctor, an examination of 1.000 lira and a few files. */
const openClinic = () => {
  const practice = openPractice();
  const { add, call, client, employee } = practice;
  const doctor = employee("Dr. Elif Kaya");
  const exam = add("services.service", {
    name: "Muayene",
    sale_price: 10_000_000,
    vat_rate: 1000,
    duration: 60,
  });
  const book = (
    of: Row,
    startsAt: string,
    more: Values = { client: of.id }
  ): string =>
    call<{ id: string }>("calendar.book", {
      service: exam.id,
      staff: doctor.id,
      startsAt,
      ...more,
    }).id;
  return {
    ...practice,
    ayse: client("Ayşe Demir"),
    bora: client("Bora Can"),
    book,
    doctor,
    exam,
  };
};

describe("every report", () => {
  it("opens on an empty file, as it is and by each of its groupings", () => {
    const clinic = openPractice();
    for (const { groupings = [], id } of practiceReports(String))
      for (const grouping of [null, ...groupings.map(({ key }) => key)])
        expect(page(clinic, id, { grouping }), id).toEqual([]);
  });
});

describe("the calendar's reports", () => {
  it("count who came, who did not, and how full the doctor was (R01, R02, R03)", () => {
    const clinic = openClinic();
    const { ayse, book, bora, call } = clinic;
    const seen = book(ayse, `${DAY}T14:00`);
    const missed = book(bora, `${DAY}T15:00`);
    call("calendar.cancel", {
      appointment: book(bora, `${DAY}T16:00`),
      reason: "Gelemiyor",
      by: "client",
    });
    call("calendar.cancel", {
      appointment: book(bora, "2026-12-30T16:00"),
      reason: "Gelemiyor",
      by: "client",
    });
    const couple = clinic.add("party.group", {
      name: "Demir çifti",
      group_kind: "couple",
      members: [ayse.id, bora.id],
    });
    const together = book(couple, `${DAY}T17:00`, { group: couple.id });
    clinic.clock.now += 9 * 3_600_000;
    call("calendar.arrive", { appointment: seen });
    call("calendar.noShow", { appointment: missed });
    call("calendar.arrive", { appointment: together, client: ayse.id });
    call("calendar.noShow", { appointment: together, client: bora.id });
    call("billing.charge.add", {
      client: ayse.id,
      product: clinic.exam.id,
      price: tl(1000),
      staff: clinic.doctor.id,
    });
    call("billing.collect", {
      account: clinic.file(ayse.id).accountId,
      amount: tl(400),
      method: "cash",
    });
    expect(
      page(clinic, "daily").find(({ date }) => date === DAY)
    ).toMatchObject({
      visits: 5,
      came: 2,
      missed: 2,
      cancelled: 1,
      charged: tl(1000),
      collected: tl(400),
    });
    const all = { filters: { period: { from: null, to: null } } };
    expect(page(clinic, "missed", all)).toMatchObject([
      {
        staff: "Dr. Elif Kaya",
        visits: 6,
        came: 2,
        missed: 2,
        late: 1,
        cancelled: 1,
        lost: 5000,
      },
    ]);
    const today = { filters: { period: { from: DAY, to: DAY } } };
    expect(page(clinic, "occupancy", today)[0]).toMatchObject({
      name: "Dr. Elif Kaya",
      kind: "Uzman",
    });
    for (const report of ["daily", "missed", "occupancy"])
      expect(page(clinic, report, all)).not.toEqual([]);
  });
});

describe("the money's reports", () => {
  it("say what was done, who owes and what an institution owes (R07-R10)", () => {
    const clinic = openClinic();
    const { ayse, call } = clinic;
    const insurer = clinic.institution("Ege Sigorta");
    clinic.add("services.coverage-rule", {
      institution: insurer.id,
      share_kind: "percent",
      rate: 7000,
    });
    clinic.add("party.coverage", {
      client: ayse.id,
      institution: insurer.id,
    });
    call("billing.charge.add", {
      client: ayse.id,
      product: clinic.exam.id,
      price: tl(1000),
      staff: clinic.doctor.id,
    });
    expect(page(clinic, "revenue")).toMatchObject([
      { service: "Muayene", total: tl(1000), institution_share: tl(700) },
    ]);
    expect(
      page(clinic, "revenue", {
        grouping: "staff",
        filters: { staff: clinic.doctor.id },
      })
    ).toMatchObject([{ staff: "Dr. Elif Kaya", client_share: tl(300) }]);
    expect(page(clinic, "institutions")).toMatchObject([
      { institution: "Ege Sigorta", share: tl(700), open: tl(700) },
    ]);
    expect(page(clinic, "debtors")).toHaveLength(2);
    call("billing.collect", {
      account: clinic.file(ayse.id).accountId,
      amount: tl(300),
      method: "card",
    });
    expect(page(clinic, "cash-day")).toHaveLength(1);
    expect(page(clinic, "debtors")).toHaveLength(1);
  });

  it("list what each earned (R14) and what a laboratory made (R16)", () => {
    const clinic = openClinic();
    const { ayse, call } = clinic;
    clinic.add("commission.rule", {
      name: "Hekim payı",
      employee: clinic.doctor.id,
      rate: 3000,
    });
    call("billing.charge.add", {
      client: ayse.id,
      product: clinic.exam.id,
      price: tl(1000),
      staff: clinic.doctor.id,
    });
    call("commission.period.compute", {
      startsOn: "2026-12-01",
      endsOn: "2026-12-31",
    });
    expect(page(clinic, "commissions")).toMatchObject([
      { staff: "Dr. Elif Kaya", base: tl(1000), amount: tl(300) },
    ]);
    const laboratory = clinic.institution("Ege Lab", { kind: "laboratory" });
    const { id: order } = call<{ id: string }>("labwork.send", {
      client: ayse.id,
      laboratory: laboratory.id,
      workType: "Kron",
      expectedOn: "2026-12-24",
    });
    clinic.later(5);
    expect(page(clinic, "labwork")).toMatchObject([
      { work_type: "Kron", late_days: 3, state: "Laboratuvarda", cost: 0 },
    ]);
    call("labwork.return", { order, on: "2026-12-26", cost: tl(500) });
    expect(page(clinic, "labwork", { grouping: "laboratory" })).toMatchObject([
      { laboratory: "Ege Lab", late_days: 2, cost: tl(500) },
    ]);
  });
});

describe("the work's reports", () => {
  it("say what was accepted, what is left and what was found (R05, R11, R13)", () => {
    const clinic = openClinic();
    const { ayse, call, exam } = clinic;
    const plan = clinic.add("plans.plan", {
      client: ayse.id,
      title: "Tedavi",
      plan_kind: "treatment",
    });
    const [taken, left] = [1, 2].map(
      (quantity) =>
        clinic.add("plans.item", { plan: plan.id, service: exam.id, quantity })
          .id
    );
    call("plans.present", { plan: plan.id });
    call("plans.decide", {
      plan: plan.id,
      items: [
        { item: taken, decision: "accepted" },
        {
          item: left,
          decision: "declined",
          reason: "Fiyat",
          remindOn: "2027-02-01",
        },
      ],
    });
    expect(
      page(clinic, "plan-decisions", { grouping: "reason" })
    ).toMatchObject(
      expect.arrayContaining([
        expect.objectContaining({ accepted: 1, accepted_amount: tl(1000) }),
        expect.objectContaining({ declined: 1, reason: "Fiyat" }),
      ])
    );
    const pack = clinic.add("services.package", {
      name: "Muayene paketi",
      service: exam.id,
      sessions: 3,
      sale_price: 20_000_000,
      vat_rate: 1000,
    });
    call("plans.package.sell", { client: ayse.id, package: pack.id });
    const [encounter = ""] = call<{ ids: string[] }>("encounters.open", {
      client: ayse.id,
      staff: clinic.doctor.id,
      kind: "Muayene",
    }).ids;
    call("encounters.save", {
      encounter,
      version: 1,
      diagnoses: [{ text: "Hipertansiyon", chronicGroup: "Hipertansiyon" }],
    });
    call("encounters.close", { encounter, services: [{ service: exam.id }] });
    expect(page(clinic, "entitlements")).toMatchObject([
      { service: "Muayene", granted: 3, used: 1, remaining: 2 },
    ]);
    expect(page(clinic, "diagnoses")).toMatchObject([
      { diagnosis: "Hipertansiyon", times: 1 },
    ]);
  });

  it("say what the calls brought (R06)", () => {
    const clinic = openClinic();
    const { id } = clinic.call<{ id: string }>("followups.add", {
      client: clinic.ayse.id,
      dueOn: DAY,
      detail: "Kontrol",
    });
    const appointment = clinic.book(clinic.ayse, `${DAY}T16:00`, {
      client: clinic.ayse.id,
      followup: id,
    });
    clinic.call("calendar.arrive", { appointment });
    expect(page(clinic, "followups")).toMatchObject([
      { kind: "Elle eklenen", listed: 1, booked: 1, came: 1 },
    ]);
  });

  it("say what is on hand, what runs out and who was given a lot (R15)", () => {
    const clinic = openClinic();
    const { call } = clinic;
    const vaccine = clinic.add("catalog.product", {
      name: "Karma aşı",
      group: clinic.list("catalog.group").rows[0]?.id,
      vat_rate: 1000,
      track_lots: true,
      critical: 50_000,
    });
    call("stock.receive", {
      lines: [
        {
          product: vaccine.id,
          quantity: 20_000,
          unitPrice: 11_000,
          lot: "A1",
          expiresOn: "2027-01-10",
        },
      ],
    });
    call("stock.consume", {
      client: clinic.ayse.id,
      product: vaccine.id,
      quantity: 10_000,
    });
    expect(
      page(clinic, "stock", { filters: { is_critical: true } })
    ).toMatchObject([{ name: "Karma aşı", quantity: 10_000, amount: 10_000 }]);
    expect(page(clinic, "lots", { filters: { state: "soon" } })).toMatchObject([
      { lot_no: "A1", state_label: "30 gün içinde", given_to: "Ayşe Demir" },
    ]);
  });
});

describe("the measurements' report", () => {
  it("finds one person's by their words, and everybody's when nobody is searched for (R12)", () => {
    const clinic = openClinic();
    const weight = clinic.add("forms.measure-type", {
      name: "Kilo",
      code: "kilo",
    }).id;
    for (const { id } of [clinic.ayse, clinic.bora])
      for (const on of ["2026-12-21", "2026-12-22"])
        clinic.call("forms.measure.save", {
          client: id,
          on,
          items: [{ type: weight, value: 700_000 }],
        });
    const found = (search?: string) =>
      page(clinic, "measurements", {
        filters: search === undefined ? {} : { search },
      }).map(({ date, name }) => `${String(date)} ${String(name)}`);

    expect(found()).toHaveLength(4);
    // Every word starts one of the person's, in any order; the newest comes first.
    for (const search of ["Ayşe Demir", "demir ay", "AYSE"])
      expect(found(search)).toEqual([
        "2026-12-22 Ayşe Demir",
        "2026-12-21 Ayşe Demir",
      ]);
    expect(found("Ayşe Can")).toEqual([]);
    // Signs alone are no word: nothing is searched for.
    expect(found("–")).toHaveLength(4);
  });
});
