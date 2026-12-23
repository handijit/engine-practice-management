import {
  isExported,
  isImported,
  isKept,
  recordsOf,
} from "@handijitcom/engine-practice-management";
import { transferOps } from "@handijitcom/engine-kit/sqlite";
import type { RecordDefinition } from "@handijitcom/engine-kit";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";

import type { PracticeWorld } from "../world";

/** `transfer`: the records as one Excel file, and those a spreadsheet brings in. */
const transferModule = (
  { context, operations, ops, program }: PracticeWorld,
  sectorRecords: readonly RecordDefinition[] = []
): OperationTable => {
  // What a program has no screen for is neither offered nor written out.
  const records = [
    ...recordsOf(program)
      .filter(isKept(program.clients))
      .filter(({ module }) => program.isModuleOn(module)),
    ...sectorRecords,
  ];
  return transferOps(operations, {
    exports: records.filter(isExported),
    imports: records.filter(isImported),
    ops,
    journal: context.journal,
    term: program.term,
  });
};

export { transferModule };
