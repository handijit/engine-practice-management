import {
  practiceReports,
  REPORT_GROUPS,
} from "@handijitcom/engine-practice-management";
import { operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import type { ReportDefinition } from "@handijitcom/report";
import { reportOutput } from "@handijitcom/report/print";
import { createReportOperations } from "@handijitcom/report/sqlite";

import type { PracticeWorld } from "../world";

/** `dashboard`: Raporlar, each report as a page, a printout and an Excel file. */
const dashboardModule = (
  { clock, db, operations, outputs, program, services }: PracticeWorld,
  /** The sector's own. */
  more: () => readonly ReportDefinition[]
): OperationTable => {
  // The day of a report that only knows today's state.
  db.raw.function("practice_today", () => clock.today());
  // Read at every use: the file's kind of practice gives them their words.
  const definitions = () => [
    ...practiceReports(
      program.term,
      program.followups,
      clock.today,
      program.menu.includes("commission")
    ).filter(
      // Nobody says yes or no to a plan without prices, or counts diagnoses nobody writes.
      ({ id }) =>
        (program.plans.isPriced || id !== "plan-decisions") &&
        (program.isModuleOn("diagnoses") || id !== "diagnoses")
    ),
    ...more(),
  ];
  const reports = createReportOperations({
    db: db.raw,
    definitions,
    groups: REPORT_GROUPS,
    isModuleOn: program.isModuleOn,
    choices: {
      staff: () =>
        services.employee.staff
          .list({ status: "all", limit: 500 })
          .rows.map(({ id, name }) => ({ value: id, label: name })),
    },
    today: clock.today,
    now: clock.now,
  });
  outputs.register(reportOutput(reports));
  return operationTable(operations, "dashboard", reports.operations);
};

export { dashboardModule };
