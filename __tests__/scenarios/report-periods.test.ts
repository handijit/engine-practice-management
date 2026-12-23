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
import { DAY, openPractice } from "../support/practice";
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
    "practice_charge_i1_idx",
    "treasury_movement_date_idx",
  ],
  "cash-day": ["treasury_movement_date_idx"],
  revenue: ["practice_charge_i1_idx"],
  institutions: ["practice_charge_i1_idx"],
  occupancy: ["scheduling_allocation_start_idx"],
  missed: ["scheduling_appointment_start_idx", "scheduling_session_start_idx"],
  "plan-decisions": ["practice_plan_i3_idx"],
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
    sector: { sample: sampleOf("people") },
  });
  practice.call("sample.load");
  const db = practice.engine().data.db as unknown as Connection;
  return (id, days) => {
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
};

describe("the days of a report", () => {
  const ALL: Days = { from: null, to: null };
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
