// The owner's rule: what a report says of a day gone by never changes afterwards. Every report that
// asks for days is read for one day, then again after each thing that may happen two days later.
import { addDays } from "@handijitcom/date";
import { practiceReports } from "@handijitcom/engine-practice-management";
import { initialValues } from "@handijitcom/report";
import type { ReportDefinition } from "@handijitcom/report";
import { packJournal } from "@handijitcom/data/sqlite";
import { readReport } from "@handijitcom/report/sqlite";
import { describe, expect, it } from "vitest";

import { DAY, openPractice, tl, versionOf } from "../support/practice";
import type { Values } from "../support/practice";

type Connection = Parameters<typeof readReport>[0];

const LATER = addDays(DAY, 2);
const REPORTS = practiceReports(String);
const filterOf = (
  { filters = [] }: ReportDefinition,
  type: "date" | "dateRange"
): string | undefined => filters.find((filter) => filter.type === type)?.key;

/** The reports whose every column is the day's, for good. */
const FIXED = [
  "cash-day",
  "daily",
  "diagnoses",
  "entitlements",
  "measurements",
  "missed",
  "occupancy",
  "plan-decisions",
  "revenue",
];
/**
 * The columns that say how a thing of that day stands now, by their report: a list of work, an
 * answer that came later, a debt still open, a period not approved yet.
 */
const STANDING: Readonly<Record<string, readonly string[]>> = {
  commissions: ["state"],
  followups: ["state", "detail", "called", "booked", "came"],
  institutions: ["open"],
  labwork: ["state", "status", "late_days", "returned_on", "cost"],
  "new-clients": ["status", "became"],
};

/** A day's work of a clinic: something for every report to say. */
const openDay = () => {
  const clinic = openPractice();
  const { add, call } = clinic;
  const doctor = clinic.employee("Dr. Elif Kaya");
  const other = clinic.employee("Dr. Can Er");
  const service = (name: string, lira: number, more: Values = {}) =>
    add("services.service", {
      name,
      sale_price: lira * 10_000,
      vat_rate: 1000,
      duration: 30,
      ...more,
    });
  const exam = service("Muayene", 1000);
  const night = service("Pansiyon", 500);
  const cage = add("calendar.resource", {
    name: "Oda 1",
    resource_kind: "room",
    all_day: true,
  });
  const insurer = clinic.institution("Ege Sigorta");
  add("services.coverage-rule", {
    institution: insurer.id,
    share_kind: "percent",
    rate: 7000,
  });
  const laboratory = clinic.institution("Ege Laboratuvarı", {
    kind: "laboratory",
  });
  const pack = add("services.package", {
    name: "Muayene paketi",
    service: exam.id,
    sessions: 3,
    sale_price: 20_000_000,
    vat_rate: 1000,
    valid_days: 60,
  });
  const [ayse, bora, cem, derya, ece] = [
    "Ayşe Demir",
    "Bora Can",
    "Cem Kurt",
    "Derya Ak",
    "Ece Er",
  ].map((name) => clinic.client(name)) as [Row, Row, Row, Row, Row];
  add("party.coverage", { client: bora.id, institution: insurer.id });
  const group = add("party.group", {
    name: "Öfke grubu",
    members: [ayse.id, cem.id],
  });
  add("commission.rule", {
    name: "Hekim payı",
    employee: doctor.id,
    rate: 3000,
  });
  for (const [key, value] of [
    ["calendar.noShowFee", tl(300)],
    ["calendar.lateCancelFee", tl(250)],
  ] as const)
    call("core.settings.save", { key, value });

  const book = (client: string | null, time: string, more: Values = {}) =>
    call<{ id: string }>("calendar.book", {
      client,
      service: exam.id,
      staff: doctor.id,
      startsAt: `${DAY}T${time}`,
      ...more,
    }).id;
  const open = (client: string, more: Values = {}): string =>
    call<{ ids: [string] }>("encounters.open", {
      client,
      staff: doctor.id,
      kind: "Muayene",
      ...more,
    }).ids[0];
  const close = (encounter: string): void => {
    call("encounters.close", { encounter, services: [{ service: exam.id }] });
  };
  const charge = (client: string): string =>
    call<{ id: string }>("billing.charge.add", {
      client,
      product: exam.id,
      price: tl(1000),
      staff: doctor.id,
    }).id;
  const collect = (client: string, lira: number): string =>
    call<{ id: string }>("billing.collect", {
      account: clinic.file(client).accountId,
      amount: tl(lira),
      method: "cash",
    }).id;

  const seen = { came: book(ayse.id, "13:00"), late: book(bora.id, "13:30") };
  const missed = book(cem.id, "14:00");
  const session = book(null, "15:00", { group: group.id });
  const stay = book(derya.id, "12:30", {
    service: night.id,
    staff: null,
    resources: [cage.id],
    kind: "overnight",
    endsAt: `${addDays(DAY, 4)}T12:00`,
  });
  // The rest of the day passes: the hours above are over, and it is still the same day.
  clinic.clock.now += 8 * 3_600_000;
  call("calendar.arrive", { appointment: seen.came });
  call("calendar.finish", { appointment: seen.came });
  call("calendar.arrive", { appointment: stay });

  const sale = call<{ id: string }>("plans.package.sell", {
    client: derya.id,
    package: pack.id,
  }).id;
  const [closed, unclosed, covered, waiting] = [
    open(ayse.id),
    open(cem.id),
    open(derya.id),
    open(derya.id),
  ];
  const { version } = clinic.get("encounters.encounter", closed);
  call("encounters.save", {
    encounter: closed,
    version,
    diagnoses: [{ code: "J06", text: "Üst solunum yolu enfeksiyonu" }],
  });
  close(closed);
  close(covered);
  const owed = charge(bora.id);
  const paid = collect(ayse.id, 400);
  // One of whom nothing is open: she was seen and paid.
  close(open(ece.id));
  collect(ece.id, 1000);
  const deposit = call<{ id: string }>("billing.deposit.take", {
    client: cem.id,
    amount: tl(150),
    method: "cash",
  }).id;
  const gloves = add("catalog.product", {
    name: "Eldiven",
    group: clinic.list("catalog.group").rows[0]?.id,
    vat_rate: 2000,
  });
  const sell = (): string =>
    call<{ usages: [string] }>("stock.sell", {
      client: bora.id,
      lines: [{ product: gloves.id, quantity: 20_000, price: tl(10) }],
    }).usages[0];
  const sold = sell();
  const admitted = call<{ id: string }>("reception.admit", {
    client: cem.id,
    staff: doctor.id,
    services: [{ service: exam.id }],
  }).id;
  const kind = add("billing.expense-kind", { name: "Kırtasiye" });
  const spend = (): string =>
    call<{ id: string }>("treasury.expense", {
      amount: tl(200),
      method: "cash",
      kind: kind.id,
    }).id;
  const spent = spend();
  const plan = add("plans.plan", {
    client: ayse.id,
    title: "Tedavi",
    plan_kind: "treatment",
    staff: doctor.id,
  });
  const item = add("plans.item", {
    plan: plan.id,
    service: exam.id,
    quantity: 1,
  });
  call("plans.present", { plan: plan.id });
  const fever = add("forms.measure-type", {
    code: "ates",
    name: "Ateş",
    unit: "°C",
  });
  call("forms.measure.save", {
    client: ayse.id,
    on: DAY,
    items: [{ type: fever.id, value: 370_000 }],
  });
  const order = call<{ id: string }>("labwork.send", {
    client: ayse.id,
    laboratory: laboratory.id,
    workType: "Kron",
    expectedOn: addDays(DAY, 1),
  }).id;
  call("followups.add", {
    client: bora.id,
    dueOn: DAY,
    detail: "Sonucu sorulacak",
  });
  call("commission.period.compute", {
    startsOn: "2026-12-01",
    endsOn: "2026-12-31",
  });

  const db = clinic.engine().data.db as unknown as Connection;
  /** What every report that asks for days says of a day, but for how it stands now. */
  const said = (
    on: string,
    without: readonly string[] = []
  ): Record<string, string[]> =>
    Object.fromEntries(
      REPORTS.flatMap((report): [string, string[]][] => {
        const range = filterOf(report, "dateRange");
        const day = filterOf(report, "date");
        const key = range ?? day;
        if (key === undefined) return [];
        const standing = STANDING[report.id] ?? [];
        return [
          [
            report.id,
            [
              ...readReport(db, report, {
                filters: {
                  ...initialValues(report, on),
                  ...(report.id === "entitlements" ? { state: null } : {}),
                  [key]: range === undefined ? on : { from: on, to: on },
                },
                grouping: null,
              }).pages(),
            ]
              .flat()
              .map(({ values }) =>
                JSON.stringify(
                  Object.entries(values).filter(
                    ([column]) =>
                      !standing.includes(column) && !without.includes(column)
                  )
                )
              )
              .sort(),
          ],
        ];
      })
    );
  return {
    ...clinic,
    admitted,
    ayse,
    bora,
    book,
    cage,
    cem,
    charge,
    close,
    closed,
    collect,
    covered,
    deposit,
    derya,
    doctor,
    ece,
    exam,
    group,
    item,
    missed,
    open,
    order,
    other,
    owed,
    paid,
    plan,
    said,
    sale,
    seen,
    sell,
    session,
    sold,
    spend,
    spent,
    stay,
    unclosed,
    waiting,
    /** What each of the staff earned the practice on a day. */
    earned: (on: string): Record<string, number> =>
      Object.fromEntries(
        (
          db
            .prepare(
              `SELECT e.name AS name, SUM(d.total) AS total FROM practice_charge_day d
               JOIN employee_staff e ON e.id = d.staff_id WHERE d.changed_on = ? GROUP BY e.id`
            )
            .all(on) as { name: string; total: number }[]
        ).map(({ name, total }) => [name, total])
      ),
    /** The income a day's summary says. */
    income: (on: string): number =>
      (
        db
          .prepare(
            "SELECT COALESCE(SUM(total), 0) AS total FROM practice_charge_day WHERE changed_on = ?"
          )
          .get(on) as { total: number }
      ).total,
  };
};
type Row = ReturnType<ReturnType<typeof openPractice>["client"]>;
type Day = ReturnType<typeof openDay>;

/** What may happen two days later. */
const HAPPENINGS: Readonly<Record<string, (day: Day) => unknown>> = {
  "an encounter left open is closed": (day) => day.close(day.unclosed),
  "one left open is closed on a right": (day) => day.close(day.waiting),
  "one left open is cancelled": ({ call, unclosed }) =>
    call("encounters.cancel", { encounter: unclosed, reason: "Yanlış" }),
  "new work is charged and paid": (day) => {
    day.charge(day.ayse.id);
    day.collect(day.ayse.id, 900);
  },
  "a charge changes": ({ call, owed }) =>
    call("billing.charge.change", { charge: owed, price: tl(1400) }),
  "a charge is cancelled": ({ call, owed }) =>
    call("billing.charge.cancel", { charge: owed, reason: "Yanlış" }),
  "a payment is taken back": ({ call, paid }) =>
    call("billing.collect.reverse", { payment: paid, reason: "Yanlış" }),
  "an expense is taken back": ({ call, spent }) =>
    call("treasury.movement.reverse", { movement: spent, reason: "Yanlış" }),
  "an expense is paid": (day) => day.spend(),
  "an advance is given back": ({ call, deposit }) =>
    call("billing.refund", {
      payment: deposit,
      amount: tl(150),
      method: "cash",
      reason: "Vazgeçti",
    }),
  "a product is sold": (day) => day.sell(),
  "a sold product is given back": ({ call, sold }) =>
    call("stock.consume.reverse", { usage: sold, reason: "İade" }),
  "one admitted leaves unseen": ({ admitted, call }) =>
    call("reception.left", { visit: admitted, reason: "Beklemedi" }),
  "a package is cancelled": ({ call, sale }) =>
    call("plans.package.cancel", { sale, reason: "Taşındı" }),
  "a stay ends": ({ call, stay }) =>
    call("calendar.leave", { appointment: stay, nights: 2 }),
  "a stay ends, is taken back and ends again": (day) => {
    const { call, stay } = day;
    call("calendar.leave", { appointment: stay, nights: 2 });
    day.later(1);
    call("calendar.reopen", { appointment: stay });
    call("calendar.arrive", { appointment: stay });
    call("calendar.leave", { appointment: stay, nights: 3 });
  },
  "a price changes": ({ change, exam, get }) =>
    change("services.service", get("services.service", exam.id), {
      name: "Muayene",
      sale_price: 30_000_000,
      vat_rate: 2000,
      duration: 60,
    }),
  "an instalment plan is made and cancelled": ({ call, bora, owed }) => {
    const { id } = call<{ id: string }>("billing.plan.create", {
      client: bora.id,
      charges: [owed],
      downPayment: 0,
      count: 2,
      firstDue: addDays(LATER, 30),
    });
    call("billing.plan.cancel", { plan: id, reason: "Vazgeçti" });
  },
  "an institution's policy is written": ({ add, ayse, institution }) =>
    add("party.coverage", {
      client: ayse.id,
      institution: institution("Batı Sigorta").id,
    }),
  "a treatment is accepted": ({ call, item, plan }) =>
    call("plans.decide", {
      plan: plan.id,
      items: [{ item: item.id, decision: "accepted" }],
    }),
  "a treatment is given up, and agreed to after all": (day) => {
    const { call, item, plan } = day;
    const decide = (decision: string) =>
      call("plans.decide", {
        plan: plan.id,
        items: [{ item: item.id, decision, remindOn: "2029-01-01" }],
      });
    decide("declined");
    day.later(1);
    decide("accepted");
  },
  "a treatment is planned anew": ({ call, change, get, item, plan }) => {
    const { id } = call<{ id: string }>("plans.revise", {
      plan: plan.id,
      reason: "Fiyat",
    });
    change("plans.item", get("plans.item", item.id), { unit_price: tl(1500) });
    call("plans.present", { plan: id });
  },
  "a laboratory's work comes back": ({ call, order }) =>
    call("labwork.return", { order, cost: tl(700) }),
  "somebody joins the group": ({ change, ayse, bora, cem, get, group }) =>
    change("party.group", get("party.group", group.id), {
      name: "Öfke grubu",
      members: [ayse.id, bora.id, cem.id],
    }),
  "a right is given": ({ call, ayse, exam }) =>
    call("plans.entitlement.grant", {
      client: ayse.id,
      service: exam.id,
      source: "report",
      amount: 5,
      from: LATER,
      to: null,
    }),
  "the working hours change": ({ call }) =>
    call("calendar.hours.save", {
      hours: [{ day: "2", start: "10:00", end: "12:00" }],
    }),
  "somebody comes to work and a room is added": (day) => {
    day.employee("Dr. Yeni");
    day.add("calendar.resource", { name: "Oda 2", resource_kind: "room" });
  },
};

describe("a report of a day gone by", () => {
  it("is known here with what of it stands as of today", () => {
    expect([...FIXED, ...Object.keys(STANDING)].sort()).toEqual(
      REPORTS.filter(
        (report) =>
          (filterOf(report, "dateRange") ?? filterOf(report, "date")) !==
          undefined
      )
        .map(({ id }) => id)
        .sort()
    );
  });

  it("has something to say in every report", () => {
    for (const [id, rows] of Object.entries(openDay().said(DAY)))
      expect(rows, id).not.toEqual([]);
  });

  it.each(Object.entries(HAPPENINGS))(
    "stays as it was when %s two days later",
    async (_name, happens) => {
      const day = openDay();
      const before = day.said(DAY);
      day.later(2);
      expect(day.said(DAY)).toEqual(before);
      await happens(day);
      expect(day.said(DAY)).toEqual(before);
    }
  );
});

/** Who somebody is may be put right or taken away; what was done stays. */
const NAMES = [
  "name",
  "name_sort",
  "file_no",
  "client_name",
  "client_sort",
  "detail",
];

describe("a person who is no more", () => {
  it("leaves what was earned of them when it is destroyed", async () => {
    const day = openDay();
    // A destroyed visit is gone with its health record: money stays, the head count does not.
    const kept = [...NAMES, "walked"];
    const before = day.said(DAY, kept);
    day.later(2);
    const destroy = async (method: "anonymize" | "delete") =>
      (
        await day.engine().privacy.disposal.execute({
          reason: "request",
          items: [
            {
              subject: "party.contact",
              id: day.ece["contact_id"] as string,
              method,
            },
          ],
        })
      ).items[0]?.outcome;
    // Whoever paid is in the books: only their words go.
    expect(await destroy("delete")).toBe("blocked");
    expect(await destroy("anonymize")).toBe("done");
    expect(day.said(DAY, kept)).toEqual(before);
  });

  it("leaves what was done of both when two files are joined", () => {
    const day = openDay();
    // Two files of one person are one opened file.
    const said = () => ({ ...day.said(DAY, NAMES), "new-clients": [] });
    const before = said();
    day.later(2);
    day.call("party.duplicates.merge", {
      keep: day.ayse.id,
      merge: day.derya.id,
      version: day.file(day.derya.id).client.version,
    });
    expect(said()).toEqual(before);
  });

  it("leaves the desk's income when somebody else sees them, as that one's work", () => {
    const day = openDay();
    const before = day.said(DAY);
    const earned = day.earned(DAY);
    day.later(2);
    day.close(
      day.open(day.cem.id, { reception: day.admitted, staff: day.other.id })
    );
    expect(day.said(DAY)).toEqual(before);
    expect(day.earned(DAY)).toEqual(earned);
    // The first one's work goes to the second on the day it is said.
    expect(day.earned(LATER)).toEqual({
      "Dr. Can Er": tl(1000),
      "Dr. Elif Kaya": -tl(1000),
    });
    expect(day.income(LATER)).toBe(0);
  });

  it("names only the last one when that is said on the same day", () => {
    const day = openDay();
    const { "Dr. Elif Kaya": before = 0 } = day.earned(DAY);
    day.close(
      day.open(day.cem.id, { reception: day.admitted, staff: day.other.id })
    );
    expect(day.earned(DAY)).toMatchObject({
      "Dr. Can Er": tl(1000),
      "Dr. Elif Kaya": before - tl(1000),
    });
  });
});

describe("a finished item of a plan", () => {
  /** What each day says was finished, by whom, and which tooth it was. */
  const open = () => {
    const day = openDay();
    const { call, item, plan } = day;
    const { raw } = day.engine().db;
    const tooth = (area: string) =>
      raw
        .prepare(
          "UPDATE practice_plan_item SET attributes_json = ? WHERE id = ?"
        )
        .run(JSON.stringify({ area }), item.id);
    tooth("16");
    call("plans.decide", {
      plan: plan.id,
      items: [{ item: item.id, decision: "accepted" }],
    });
    return {
      ...day,
      tooth,
      advance: () => call("plans.item.advance", { item: item.id }),
      retreat: () => call("plans.item.retreat", { item: item.id }),
      done: (on: string) =>
        raw
          .prepare(
            `SELECT d.attributes_json ->> '$.area' AS area, d.quantity AS quantity,
               d.amount AS amount, e.name AS staff FROM practice_plan_item_day d
             JOIN employee_staff e ON e.id = d.staff_id
             WHERE d.changed_on = ? AND d.quantity <> 0 ORDER BY d.quantity`
          )
          .all(on),
    };
  };
  const work = (area: string, quantity: number) => ({
    area,
    quantity,
    amount: tl(1000) * quantity,
    staff: "Dr. Elif Kaya",
  });

  it("stays on its day; opened again it goes on the day that is said", () => {
    const day = open();
    day.advance();
    expect(day.done(DAY)).toEqual([work("16", 1)]);
    day.later(2);
    day.retreat();
    expect(day.done(DAY)).toEqual([work("16", 1)]);
    expect(day.done(LATER)).toEqual([work("16", -1)]);
    day.tooth("17");
    day.later(1);
    day.advance();
    expect(day.done(DAY)).toEqual([work("16", 1)]);
    expect(day.done(addDays(LATER, 1))).toEqual([work("17", 1)]);
    // What is taken back is what stands, not what was taken back before.
    day.later(1);
    day.retreat();
    expect(day.done(addDays(LATER, 2))).toEqual([work("17", -1)]);
  });

  it("leaves nothing of a day it was finished and opened on", () => {
    const day = open();
    day.advance();
    day.retreat();
    expect(day.done(DAY)).toEqual([]);
    day.advance();
    expect(day.done(DAY)).toEqual([work("16", 1)]);
  });
});

describe("a file in use for months", () => {
  it("says the same of a day whose journal is packed since", () => {
    const day = openDay();
    const before = day.said(DAY);
    const { data } = day.engine();
    // The last blocks stay as they are written, however old.
    for (let count = 0; count < 3000; count += 1)
      data.journal.append({
        op: "event",
        table: "practice_client",
        rowId: day.ayse.id as string,
        version: null,
        changes: {},
      });
    day.later(100);
    expect(
      packJournal(data.db, data.transaction, {
        before: new Date(day.clock.now - 90 * 86_400_000).toISOString(),
        limit: 1_000_000,
      })
    ).toBeGreaterThan(0);
    expect(day.said(DAY)).toEqual(before);
    day.call("billing.charge.cancel", { charge: day.owed, reason: "Yanlış" });
    expect(day.said(DAY)).toEqual(before);
  });
});

describe("how full a day was", () => {
  const open = () => {
    const clinic = openPractice();
    const room = (name: string) =>
      clinic.add("calendar.resource", {
        name,
        resource_kind: "room",
        all_day: true,
      });
    const [used, empty] = [room("Oda 1"), room("Oda 2")];
    const service = clinic.add("services.service", {
      name: "Bakım",
      sale_price: 5_000_000,
      vat_rate: 1000,
      duration: 60,
    });
    const db = clinic.engine().data.db as unknown as Connection;
    const report = REPORTS.find(({ id }) => id === "occupancy");
    return {
      ...clinic,
      empty,
      used,
      book: (more: Values): string =>
        clinic.call<{ id: string }>("calendar.book", {
          client: clinic.client("Ayşe Demir").id,
          service: service.id,
          resources: [used.id],
          ...more,
        }).id,
      full: (from: string, to = from) =>
        [
          ...readReport(db, report as ReportDefinition, {
            filters: { period: { from, to } },
          }).pages(),
        ]
          .flat()
          .map(({ values }) => [
            values["name"],
            values["times"],
            values["busy_minutes"],
          ])
          .sort(),
    };
  };

  it("keeps the rooms there were, though they are gone since", () => {
    const clinic = open();
    const appointment = clinic.book({ startsAt: `${DAY}T13:00` });
    clinic.clock.now += 5 * 3_600_000;
    clinic.call("calendar.arrive", { appointment });
    clinic.call("calendar.finish", { appointment });
    const before = clinic.full(DAY);
    expect(before).toEqual([
      ["Oda 1", 1, 60],
      ["Oda 2", 0, 0],
    ]);
    clinic.later(2);
    clinic.call(
      "calendar.resource:remove",
      versionOf(clinic.get("calendar.resource", clinic.empty.id))
    );
    // The page keeps a room that was used; a merge or another program's file may not have.
    clinic
      .engine()
      .db.raw.prepare("UPDATE scheduling_resource SET deleted_at = ?")
      .run(new Date(clinic.clock.now).toISOString());
    expect(clinic.full(DAY)).toEqual(before);
    expect(clinic.full(LATER)).toEqual([]);
    // In a period with a day of its work the room is there; the idle one was gone by its end.
    expect(clinic.full(DAY, LATER)).toEqual([["Oda 1", 1, 60]]);
  });

  it("counts a stay on each of its days by that day's hours", () => {
    const clinic = open();
    clinic.book({
      kind: "overnight",
      startsAt: `${DAY}T18:00`,
      endsAt: `${LATER}T10:00`,
    });
    expect(
      [DAY, addDays(DAY, 1), LATER, addDays(DAY, 3)].map(
        (day) => clinic.full(day)[0]
      )
    ).toEqual([
      ["Oda 1", 1, 360],
      ["Oda 1", 0, 1440],
      ["Oda 1", 0, 600],
      ["Oda 1", 0, 0],
    ]);
    expect(clinic.full(DAY, LATER)[0]).toEqual(["Oda 1", 1, 2400]);
  });
});

describe("the income of an encounter", () => {
  it("is of the day it is closed, not of the day it was left open", () => {
    const day = openDay();
    const before = day.income(DAY);
    day.later(2);
    day.close(day.unclosed);
    expect([day.income(DAY), day.income(LATER)]).toEqual([before, tl(1000)]);
  });

  it("goes and comes on the same day when it is opened again on another", () => {
    const day = openDay();
    const before = day.said(DAY);
    // Within a day of its closing, on the next day.
    day.clock.now += 20 * 3_600_000;
    const next = addDays(DAY, 1);
    const reopen = (encounter: string) =>
      day.call("encounters.reopen", { encounter, reason: "Eksik" });
    reopen(day.closed);
    reopen(day.covered);
    expect(day.income(next)).toBe(-tl(1000));
    day.close(day.closed);
    day.close(day.covered);
    expect(day.income(next)).toBe(0);
    expect(day.said(DAY)).toEqual(before);
  });

  it("stays on the day it was entered for, until it is opened again", () => {
    const day = openDay();
    const before = day.income(DAY);
    day.later(2);
    const entered = day.open(day.cem.id, { startedAt: `${DAY}T10:00:00.000Z` });
    day.close(entered);
    expect([day.income(DAY), day.income(LATER)]).toEqual([
      before + tl(1000),
      0,
    ]);
    day.call("encounters.reopen", { encounter: entered, reason: "Eksik" });
    day.close(entered);
    expect([day.income(DAY), day.income(LATER)]).toEqual([
      before + tl(1000),
      0,
    ]);
  });
});

describe("a fee for an hour nobody came to", () => {
  it("is of the day it is said, whatever day the hour was", () => {
    const day = openDay();
    const before = day.income(DAY);
    day.later(2);
    day.call("calendar.noShow", { appointment: day.missed });
    expect([day.income(DAY), day.income(LATER)]).toEqual([before, tl(300)]);
    day.call("calendar.noShow", {
      appointment: day.session,
      client: day.cem.id,
    });
    expect([day.income(DAY), day.income(LATER)]).toEqual([before, tl(600)]);
  });

  it("is of today when a later hour is given up too late", () => {
    const day = openDay();
    const next = addDays(DAY, 1);
    const appointment = day.book(day.bora.id, "", {
      startsAt: `${next}T09:00`,
    });
    const before = day.income(DAY);
    day.call("calendar.cancel", {
      appointment,
      reason: "Gelemiyor",
      by: "client",
    });
    expect([day.income(DAY), day.income(next)]).toEqual([before + tl(250), 0]);
  });
});
