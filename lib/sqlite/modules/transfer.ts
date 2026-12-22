import {
  ALL_RECORDS,
  isExported,
  isImported,
  isKept,
} from "@handijitcom/engine-practice-management";
import { transferOps } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";

import type { PracticeWorld } from "../world";

/** `transfer`: the records as one Excel file, and those a spreadsheet brings in. */
const transferModule = ({
  context,
  operations,
  ops,
  program,
}: PracticeWorld): OperationTable => {
  const records = ALL_RECORDS.filter(isKept(program.clients));
  return transferOps(operations, {
    exports: records.filter(isExported),
    imports: records.filter(isImported),
    ops,
    journal: context.journal,
    term: program.term,
  });
};

export { transferModule };
