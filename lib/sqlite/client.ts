import {
  ANIMAL_SPECIES,
  practiceError,
} from "@handijitcom/engine-practice-management";
import { createStore } from "@handijitcom/data/sqlite";

import { PRACTICE_TABLE } from "./schema";
import { WALK_IN } from "./walk-in";
import type { PracticeWorld } from "./world";

/** A file as the modules that hang on it read it. */
type ClientFile = {
  readonly id: string;
  readonly version: number;
  readonly kind: "person" | "animal";
  /** The person's own card; an animal's owner. */
  readonly contact_id: string;
  readonly account_id: string;
  readonly display_name: string;
  readonly file_no: string;
  readonly birth_date: string | null;
  readonly species: string | null;
  readonly breed: string;
  readonly microchip: string;
  /** The written warning (an allergy), as it is kept: shown, never read into. */
  readonly alert_note: string;
  /** How the file came to be. */
  readonly source: string;
};

/** The live file of an id; refuses one that is gone. */
const needFile = (
  { data }: Pick<PracticeWorld, "data">,
  clientId: string
): ClientFile => {
  const files = createStore(data, PRACTICE_TABLE.client);
  const removed = files.get(clientId, { deleted: true });
  // The file of whoever has none is kept as a removed one, which no list shows.
  const file = removed?.["source"] === WALK_IN ? removed : files.get(clientId);
  if (file === undefined)
    throw practiceError("NOT_FOUND", "Dosya bulunamadı; silinmiş olabilir.");
  return file as unknown as ClientFile;
};

/** What a paper says of an animal beside its name: "Köpek, Golden, mikroçip 900…". */
const animalDetail = ({ breed, microchip, species }: ClientFile): string =>
  [
    ANIMAL_SPECIES.find(({ value }) => value === species)?.label ?? "",
    breed,
    microchip === "" ? "" : `mikroçip ${microchip}`,
  ]
    .filter((part) => part !== "")
    .join(", ");

/** The measure an animal's weight is kept by: a type of the clinic's with this code, in kilos. */
const WEIGHT = "kilo";
type Weight = {
  readonly value: number;
  readonly unit: string;
  readonly on: string;
};

/** The last weight up to the day of an encounter; null when none was written. */
const weightOf = (
  { data }: Pick<PracticeWorld, "data">,
  { client_id: client, seen_on: on }: { client_id: string; seen_on: string }
): Weight | null =>
  (data.db
    .prepare(
      `SELECT m.value AS value, t.unit AS unit, m.measured_on AS "on" FROM practice_measurement m
       JOIN practice_measure_type t ON t.id = m.measure_type_id
       WHERE m.client_id = ? AND t.code = '${WEIGHT}' AND m.measured_on <= ?
         AND m.deleted_at IS NULL ORDER BY m.measured_on DESC, m.created_at DESC, m.id DESC LIMIT 1`
    )
    .get(client, on) as Weight | undefined) ?? null;

export type { ClientFile, Weight };
export { animalDetail, needFile, weightOf };
