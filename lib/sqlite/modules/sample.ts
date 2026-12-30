import { moduleTables, sampleOps } from "@handijitcom/engine-kit/sqlite";
import type {
  EngineModule,
  OperationTable,
  SamplePart,
  SampleScript,
} from "@handijitcom/engine-kit/sqlite";

import { SETUP_SETTING } from "@handijitcom/engine-practice-management";

import { PRACTICE_MIGRATION_CHAIN } from "../chain";
import type { PracticeWorld } from "../world";

const FOLLOWUPS = "reminder_followup";
/** What a record of this engine is whole with: a file with its card, a visit with its notes and debt. */
const PARTS: readonly SamplePart[] = [
  ["practice_appointment", "source_id"],
  ["practice_charge", "source_id"],
  ["practice_charge_day", "charge_id"],
  ["practice_client", "contact_id"],
  ["practice_client_group_member", "group_id"],
  ["practice_coverage", "client_id"],
  ["practice_diagnosis", "encounter_id"],
  ["practice_encounter_addendum", "encounter_id"],
  ["practice_form_profile", "template_id"],
  ["practice_goal", "plan_id"],
  ["practice_invoice_payer", "document_id"],
  ["practice_measurement", "encounter_id"],
  ["practice_medication", "encounter_id"],
  ["practice_package", "product_id"],
  ["practice_plan_item", "plan_id"],
  ["practice_plan_item_day", "plan_item_id"],
  ["practice_plan_item_decision_day", "plan_item_id"],
  ["practice_price_list", "price_list_id"],
  ["practice_service", "product_id"],
];

/** A sector's sample, told what the first start chose (`setup.options`). */
type PracticeSampleScript = SampleScript<{
  readonly chosen: readonly string[];
}>;

/** `sample`: the sector's sample through the engine's own operations, removed row by row. */
const sampleModule = (
  { clock, data, operations, ops, services, settings, undo }: PracticeWorld,
  {
    script,
    startDay,
    modules,
    parts,
  }: {
    readonly script: PracticeSampleScript;
    /** Writes what a new day brings: whom to call. */
    readonly startDay: () => void;
    /** The sector's tables, and which of them are parts of another record. */
    readonly modules: readonly EngineModule[];
    readonly parts: readonly SamplePart[];
  }
): OperationTable =>
  sampleOps(operations, {
    data,
    // Today's calls are written with it, not by the coming night.
    script: (call, context) => {
      script(call, {
        ...context,
        chosen: settings.read(SETUP_SETTING) as readonly string[],
      });
      startDay();
    },
    ops,
    registry: moduleTables([...PRACTICE_MIGRATION_CHAIN, ...modules]),
    clock,
    undo,
    // The nights since wrote calls for the sample's files too; a call somebody made is theirs.
    alsoCleared: () => ({
      [FOLLOWUPS]: (
        data.db
          .prepare(
            `SELECT f.id AS id FROM ${FOLLOWUPS} f JOIN data_sample s
             ON s.table_name = 'practice_client' AND s.row_id = f.subject_id
             WHERE f.rule_id IS NOT NULL AND f.attempts = 0`
          )
          .all() as { id: string }[]
      ).map(({ id }) => id),
    }),
    keep: { parts: [...PARTS, ...parts] },
    // What the accounts, the tills and the shelves hold is worked out from the rows that stay.
    afterClear: () => {
      services.treasury.rebuildBalances();
      services.party.ledger.rebuildBalances();
      services.stock.rebuild();
      services.scheduling.rebuild();
    },
  });

export type { PracticeSampleScript };
export { sampleModule };
