import {
  practiceReports,
  REPORT_GROUPS,
} from "@handijitcom/engine-practice-management";
import { operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { reportOutput } from "@handijitcom/report/print";
import {
  createReportOperations,
  registerReportFunctions,
} from "@handijitcom/report/sqlite";

import type { PracticeWorld } from "../world";

/** `dashboard`: Raporlar, each report as a page, a printout and an Excel file. */
const dashboardModule = ({
  clock,
  db,
  operations,
  outputs,
  program,
}: PracticeWorld): OperationTable => {
  registerReportFunctions(db.raw);
  const definitions = practiceReports(program.term);
  const reports = createReportOperations({
    db: db.raw,
    definitions: () => definitions,
    groups: REPORT_GROUPS,
    isModuleOn: program.isModuleOn,
    today: clock.today,
    now: clock.now,
  });
  outputs.register(reportOutput(reports));
  return operationTable(operations, "dashboard", reports.operations);
};

export { dashboardModule };
