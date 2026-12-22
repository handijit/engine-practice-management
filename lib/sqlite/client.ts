import { practiceError } from "@handijitcom/engine-practice-management";
import { createStore } from "@handijitcom/data/sqlite";

import { PRACTICE_TABLE } from "./schema";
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
};

/** The live file of an id; refuses one that is gone. */
const needFile = (
  { data }: Pick<PracticeWorld, "data">,
  clientId: string
): ClientFile => {
  const file = createStore(data, PRACTICE_TABLE.client).get(clientId);
  if (file === undefined)
    throw practiceError("NOT_FOUND", "Dosya bulunamadı; silinmiş olabilir.");
  return file as unknown as ClientFile;
};

export type { ClientFile };
export { needFile };
