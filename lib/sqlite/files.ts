import { uniqueKey } from "@handijitcom/data";
import { createSequences, createStore } from "@handijitcom/data/sqlite";
import { instantToZonedTime } from "@handijitcom/date";
import { practiceError } from "@handijitcom/engine-practice-management";

import { PRACTICE_TABLE } from "./schema";
import type { PracticeWorld } from "./world";

/** When a file (`<alias>.id`) was last seen: its last encounter that was not cancelled. */
const lastVisitSql = (
  alias: string
): string => `(SELECT MAX(e.started_at) FROM practice_encounter e
  WHERE e.client_id = ${alias}.id AND e.status <> 'cancelled' AND e.deleted_at IS NULL)`;

/** An instant as the company's day. */
const dayOf = (instant: unknown): string | null =>
  instant === null
    ? null
    : instantToZonedTime(Date.parse(instant as string)).date;
/** An instant as a sheet's cell takes it: the company's day and hour, which it writes as UTC's. */
const wallCell = (instant: string): Date => {
  const { date, time } = instantToZonedTime(Date.parse(instant));
  return new Date(`${date}T${time.slice(0, 5)}:00Z`);
};

/** The file fields a save gives, as `practice_client` columns. */
const FILE_COLUMNS = {
  client_status: "status",
  sex: "sex",
  birth_date: "birth_date",
  primary_staff: "primary_staff_id",
  species: "species",
  neutered: "neutered",
} as const;
const FILE_TEXTS = {
  source_channel: "source",
  alert_note: "alert_note",
  breed: "breed",
  color: "color",
  passport_no: "passport_no",
} as const;

const fileColumns = (
  values: Readonly<Record<string, unknown>>,
  today: string
): Record<string, unknown> => {
  const { birth_date: born } = values;
  if (typeof born === "string" && born > today)
    throw practiceError(
      "INVALID",
      "Doğum tarihi bugünden ileri olamaz.",
      "birth_date"
    );
  const patch: Record<string, unknown> = {};
  for (const [field, column] of Object.entries(FILE_COLUMNS))
    if (Object.hasOwn(values, field)) patch[column] = values[field];
  for (const [field, column] of Object.entries(FILE_TEXTS))
    if (Object.hasOwn(values, field)) patch[column] = values[field] ?? "";
  return patch;
};

type FileNumbers = {
  readonly columns: (
    given: unknown,
    previous: { readonly id: string; readonly file_no: string } | null
  ) => Readonly<Record<string, string>>;
};

/**
 * The number of a file: the one written (an old paper archive goes on with its own), else the
 * next free one. A number another file has is refused by name.
 */
const createFileNumbers = ({
  data,
}: Pick<PracticeWorld, "data">): FileNumbers => {
  const store = createStore(data, PRACTICE_TABLE.client);
  const numbers = createSequences(data);
  const holder = (key: string) =>
    store.list({ where: "file_no_key = ?", params: [key], limit: 1 })[0];
  return {
    columns: (given, previous): Readonly<Record<string, string>> => {
      const wanted = typeof given === "string" ? given.trim() : "";
      if (wanted === "") {
        if (previous !== null) return {};
        for (;;) {
          const { text } = numbers.next("practice.client", { width: 5 });
          if (holder(uniqueKey(text)) === undefined)
            return { file_no: text, file_no_key: uniqueKey(text) };
        }
      }
      const other = holder(uniqueKey(wanted));
      if (other !== undefined && other["id"] !== previous?.id)
        throw practiceError(
          "CONFLICT",
          `${wanted} numaralı dosya var: ${other["display_name"] as string}.`,
          "file_no"
        );
      return { file_no: wanted, file_no_key: uniqueKey(wanted) };
    },
  };
};

export { createFileNumbers, dayOf, fileColumns, lastVisitSql, wallCell };
