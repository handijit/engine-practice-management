import type { DataContextOptions } from "@handijitcom/data/sqlite";
import { practiceError } from "@handijitcom/engine-practice-management";

type BeforeWrite = NonNullable<DataContextOptions["beforeWrite"]>;
type WriteEvent = Parameters<BeforeWrite>[0];
type Rows = {
  readonly prepare: (sql: string) => {
    readonly get: (...params: string[]) => unknown;
  };
};

/** What an encounter's own rows are, by table: how each finds its encounter. */
const ENCOUNTER_OF: Readonly<
  Record<string, (row: WriteEvent["row"], db: Rows) => unknown>
> = {
  practice_encounter: ({ id }) => id,
  practice_diagnosis: ({ encounter_id }) => encounter_id,
  practice_medication: ({ encounter_id }) => encounter_id,
  practice_measurement: ({ encounter_id }) => encounter_id,
  dynamicform_response: ({ owner_id, owner_type }) =>
    owner_type === "practice.encounter" ? owner_id : null,
  dynamicform_answer: ({ response_id }, db) =>
    (
      db
        .prepare(
          "SELECT owner_id AS id FROM dynamicform_response WHERE id = ? AND owner_type = 'practice.encounter'"
        )
        .get(response_id as string) as { id: string } | undefined
    )?.id,
};

/** A merge of two files moves these; what the encounter says does not change. */
const MOVED = new Set([
  "client_id",
  "group_id",
  "target_id",
  "updated_at",
  "updated_by",
  "version",
  "hlc",
  "change_id",
]);
const saysTheSame = ({ op, previous, row }: WriteEvent): boolean =>
  op === "update" &&
  previous !== null &&
  Object.keys(row).every(
    (column) => MOVED.has(column) || row[column] === previous[column]
  );

/**
 * What a write may not change (engine document section 3.4/1): the till of a day that was counted
 * and closed (its money goes back with a row of an open day), and an encounter, its diagnoses,
 * medication, measurements and forms, once a day has passed since it was closed. It is asked by
 * the file's own context, so "Geri al" and every module's write meet it alike.
 */
const createWriteGuard =
  (now: () => number) =>
  (db: Rows): BeforeWrite =>
  (event) => {
    if (
      event.table.name === "treasury_session" &&
      event.previous?.["status"] === "closed"
    )
      throw practiceError(
        "PERIOD_LOCKED",
        "Bu günün kasası kapandı; kapanmış gün değişmez."
      );
    const encounterId = ENCOUNTER_OF[event.table.name]?.(
      event.previous ?? event.row,
      db
    );
    if (typeof encounterId !== "string") return;
    const locked = db
      .prepare("SELECT locked_at AS at FROM practice_encounter WHERE id = ?")
      .get(encounterId) as { at: string | null } | undefined;
    if (
      locked == null ||
      locked.at === null ||
      Date.parse(locked.at) > now() ||
      saysTheSame(event)
    )
      return;
    throw practiceError(
      "LOCKED",
      "Kapanalı 24 saat geçti; bu kayıt değişmez. Ek not yazın."
    );
  };

export { createWriteGuard };
