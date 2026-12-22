import { moduleTables, sampleOps } from "@handijitcom/engine-kit/sqlite";
import type {
  OperationTable,
  SampleScript,
} from "@handijitcom/engine-kit/sqlite";

import { PRACTICE_MIGRATION_CHAIN } from "../chain";
import type { PracticeWorld } from "../world";

const FOLLOWUPS = "reminder_followup";

/** `sample`: the sector's sample through the engine's own operations, removed row by row. */
const sampleModule = (
  { clock, data, operations, ops, undo }: PracticeWorld,
  script: SampleScript,
  /** Writes what a new day brings: whom to call. */
  startDay: () => void
): OperationTable =>
  sampleOps(operations, {
    data,
    // Today's calls are written with it, not by the coming night.
    script: (call, context) => {
      script(call, context);
      startDay();
    },
    ops,
    registry: moduleTables(PRACTICE_MIGRATION_CHAIN),
    clock,
    undo,
    // The nights since wrote calls for the sample's files too.
    alsoCleared: () => ({
      [FOLLOWUPS]: (
        data.db
          .prepare(
            `SELECT f.id AS id FROM ${FOLLOWUPS} f JOIN data_sample s
             ON s.table_name = 'practice_client' AND s.row_id = f.subject_id`
          )
          .all() as { id: string }[]
      ).map(({ id }) => id),
    }),
  });

export { sampleModule };
