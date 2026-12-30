import { addDays } from "@handijitcom/date";
import {
  definePracticeProgram,
  practiceReports,
} from "@handijitcom/engine-practice-management";
import { initialValues } from "@handijitcom/report";
import type { ReportDefinition } from "@handijitcom/report";
import { readReport, runReport } from "@handijitcom/report/sqlite";
import { describe, expect, it } from "vitest";

import { sampleOf } from "../../host/sample";
import { DAY, openPractice, tl } from "../support/practice";
import type { Values } from "../support/practice";

type Connection = Parameters<typeof runReport>[0];
type Days = { readonly from: string | null; readonly to: string | null };

const REPORTS = practiceReports(String);

/** The filter of the days a report is asked for. */
const periodOf = ({ filters = [] }: ReportDefinition): string | undefined =>
  filters.find(({ type }) => type === "dateRange")?.key;

/** The report's definition by its code. */
const reportOf = (id: string): ReportDefinition =>
  REPORTS.find((report) => report.id === id) as ReportDefinition;

/** The indexes by which each report finds the days it is asked for. */
const BY_INDEX: Readonly<Record<string, readonly string[]>> = {
  daily: [
    "scheduling_appointment_start_idx",
    "scheduling_session_start_idx",
    "practice_charge_day_i1_idx",
    "treasury_movement_date_idx",
  ],
  "cash-day": ["treasury_movement_date_idx"],
  revenue: ["practice_charge_day_i1_idx"],
  institutions: ["practice_charge_day_i1_idx"],
  occupancy: ["scheduling_allocation_start_idx"],
  missed: ["scheduling_appointment_start_idx", "scheduling_session_start_idx"],
  "plan-decisions": ["practice_plan_item_decision_day_i1_idx"],
  diagnoses: ["practice_encounter_i4_idx"],
  measurements: ["practice_measurement_i3_idx"],
  labwork: ["practice_lab_order_i3_idx"],
};

/**
 * The ones that read more than their days: the day a file was opened is worked out for each file, and
 * the tables of the shared packages keep no index by day.
 */
const WHOLE = ["new-clients", "commissions", "followups"];

/** The steps by which SQLite would run a report, as it is first opened. */
const planOf = (db: Connection, report: ReportDefinition): string[] => {
  const steps: string[] = [];
  runReport(
    {
      ...db,
      prepare: (sql: string) => {
        const plan = db.prepare(`EXPLAIN QUERY PLAN ${sql}`);
        const statement = db.prepare(sql);
        return {
          ...statement,
          all: (...params: never[]) => {
            for (const { detail } of plan.all(...params) as {
              detail: string;
            }[])
              steps.push(detail);
            return statement.all(...params);
          },
        };
      },
    } as Connection,
    report,
    { filters: initialValues(report, DAY) }
  );
  return steps;
};

describe("a report of a period", () => {
  it("is known here with the way it finds its days", () => {
    expect(
      REPORTS.filter((report) => periodOf(report) !== undefined)
        .map(({ id }) => id)
        .sort()
    ).toEqual([...Object.keys(BY_INDEX), ...WHOLE].sort());
  });

  it.each(Object.entries(BY_INDEX))(
    "%s reads the days asked for, not the whole history",
    (id, indexes) => {
      const db = openPractice().engine().data.db as unknown as Connection;

      const steps = planOf(db, reportOf(id));

      for (const index of indexes) {
        const uses = steps.filter((step) => step.includes(` ${index}`));
        expect(uses.some((step) => step.includes(">? AND "))).toBe(true);
        expect(uses.filter((step) => step.startsWith("SCAN"))).toEqual([]);
      }
    }
  );
});

const ALL: Days = { from: null, to: null };

/** A whole report's rows for the days given. */
const rowsOf = (db: Connection, id: string, days: Days): Values[] => {
  const report = reportOf(id);
  return [
    ...readReport(db, report, {
      filters: {
        ...initialValues(report, DAY),
        [periodOf(report) as string]: days,
      },
    }).pages(),
  ]
    .flat()
    .map(({ values }) => values);
};

type Read = (id: string, days: Days) => Values[];

/** The sample's clinic, whose reports are read whole for the days given. */
const openSample = (): Read => {
  const practice = openPractice({
    program: definePracticeProgram({
      id: "sample-test",
      name: "Sample Test",
      glyph: "program-frame",
      clients: "people",
    }),
    sector: { sample: sampleOf({ clients: "people" }) },
  });
  practice.call("sample.load");
  // Whoever works there was there in all the days asked for.
  practice
    .engine()
    .db.raw.exec(
      "UPDATE scheduling_resource SET created_at = '2026-01-01T00:00:00.000Z'"
    );
  const db = practice.engine().data.db as unknown as Connection;
  return (id, days) => rowsOf(db, id, days);
};

describe("the days of a report", () => {
  it("are its rows of those days in the whole history, both ends in", () => {
    const read = openSample();
    // The newest day first: the two in the middle, with one left out at each end.
    const whole = read("daily", ALL);
    expect(whole).toHaveLength(4);
    const some = whole.slice(1, 3);
    const [last, first] = some as [Values, Values];
    const { from, to } = {
      from: String(first["date"]),
      to: String(last["date"]),
    };

    expect(read("daily", { from, to })).toEqual(some);
    expect([
      ...read("daily", { from, to: null }),
      ...read("daily", { from: null, to: addDays(from, -1) }),
    ]).toEqual(whole);
  });

  it.each([
    ["missed", ["visits", "came", "missed", "late", "cancelled"]],
    ["occupancy", ["times", "busy_minutes", "open_minutes"]],
  ] as const)("add up to the period in %s", (id, keys) => {
    const read = openSample();
    const sums = (rows: readonly Values[]): Record<string, number> => {
      const total: Record<string, number> = {};
      for (const row of rows)
        for (const key of keys) {
          const name = `${String(row["staff"] ?? row["name"])} ${key}`;
          total[name] = (total[name] ?? 0) + Number(row[key]);
        }
      return total;
    };
    const from = addDays(DAY, -20);
    const to = addDays(DAY, 3);
    const days = Array.from({ length: 24 }, (_, index) => addDays(from, index));
    expect(days.at(-1)).toBe(to);

    const period = sums(read(id, { from, to }));

    expect(Object.values(period).some((value) => value > 0)).toBe(true);
    expect(
      sums(days.flatMap((day) => read(id, { from: day, to: day })))
    ).toEqual(period);
  });
});

/** Clinic time beside the ends of January 2027: the first and the last fall outside of it. */
const EDGES = [
  "2026-12-31T23:50",
  "2027-01-01T00:05",
  "2027-01-31T23:50",
  "2027-02-01T00:05",
];
const JANUARY: Days = { from: "2027-01-01", to: "2027-01-31" };

/**
 * A clinic where the same is done minutes before and after each end of a month: a person who came, one
 * who did not, a group of whom one came, an examination paid, a plan, a measurement, a laboratory's work.
 */
const openEdges = (): Connection => {
  const practice = openPractice();
  const { add, call, client, employee, institution } = practice;
  const doctor = employee("Dr. Elif Kaya");
  const exam = add("services.service", {
    name: "Muayene",
    sale_price: 10_000_000,
    vat_rate: 1000,
    duration: 5,
  });
  const ayse = client("Ayşe Demir");
  const bora = client("Bora Can");
  const group = add("party.group", {
    name: "Öfke grubu",
    members: [ayse.id, bora.id],
  });
  const laboratory = institution("Ege Laboratuvarı", { kind: "laboratory" });
  const fever = add("forms.measure-type", {
    code: "ates",
    name: "Ateş",
    unit: "°C",
  });
  for (const edge of EDGES) {
    practice.clock.now = Date.parse(`${edge}:00+03:00`) + 6 * 60_000;
    const book = (minutes: number, who: Values): string =>
      call<{ id: string }>("calendar.book", {
        service: exam.id,
        staff: doctor.id,
        startsAt: `${edge.slice(0, 14)}${String(Number(edge.slice(14)) + minutes).padStart(2, "0")}`,
        override: "Gece",
        ...who,
      }).id;
    const came = book(0, { client: ayse.id });
    call("calendar.arrive", { appointment: came });
    call("calendar.finish", { appointment: came });
    call("calendar.noShow", { appointment: book(5, { client: bora.id }) });
    const session = book(-5, { client: null, group: group.id });
    call("calendar.arrive", { appointment: session, client: ayse.id });
    call("calendar.noShow", { appointment: session, client: bora.id });
    call("calendar.finish", { appointment: session });
    call("billing.charge.add", {
      client: ayse.id,
      product: exam.id,
      price: tl(1000),
      staff: doctor.id,
    });
    call("billing.collect", {
      account: practice.file(ayse.id).accountId,
      amount: tl(400),
      method: "cash",
    });
    const plan = add("plans.plan", {
      client: ayse.id,
      title: "Tedavi",
      plan_kind: "treatment",
      staff: doctor.id,
    });
    add("plans.item", { plan: plan.id, service: exam.id, quantity: 1 });
    call("plans.present", { plan: plan.id });
    call("forms.measure.save", {
      client: ayse.id,
      on: edge.slice(0, 10),
      items: [{ type: fever.id, value: 370_000 }],
    });
    call("labwork.send", {
      client: ayse.id,
      laboratory: laboratory.id,
      workType: "Kron",
      expectedOn: "2027-03-01",
    });
  }
  return practice.engine().data.db as unknown as Connection;
};

describe("the ends of a month", () => {
  it("keep what was done minutes before and after them on its own day", () => {
    const db = openEdges();
    const read = (id: string, days: Days): Values[] => rowsOf(db, id, days);
    const day = { visits: 4, came: 2, missed: 2, cancelled: 0 };
    const daysOf = (id: string, days: Days): unknown[] =>
      read(id, days).map(({ date }) => date);

    expect(read("daily", JANUARY)).toMatchObject([
      { date: "2027-01-31", ...day, collected: 40_000 },
      { date: "2027-01-01", ...day, collected: 40_000 },
    ]);
    expect(read("missed", JANUARY)).toMatchObject([
      { visits: 8, came: 4, missed: 4 },
    ]);
    // Who did not come holds the hour no more.
    expect(
      read("occupancy", JANUARY).find(({ times }) => times !== 0)
    ).toMatchObject({ times: 4, busy_minutes: 20 });
    for (const id of ["plan-decisions", "measurements", "labwork"]) {
      expect(daysOf(id, JANUARY).sort(), id).toEqual([
        "2027-01-01",
        "2027-01-31",
      ]);
      expect(daysOf(id, ALL), id).toHaveLength(4);
    }
  });
});
