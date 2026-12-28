import { createStore } from "@handijitcom/data/sqlite";
import { sortKeyTr } from "@handijitcom/tr";
import { practiceError } from "@handijitcom/engine-practice-management";

import { PRACTICE_TABLE } from "./schema";
import type { PracticeWorld } from "./world";

/** What marks the file of whoever has none; no list shows it, for it is kept as a removed one. */
const WALK_IN = "practice.walk_in";
const NAME = "Kayıtsız müşteri";

const WALK_IN_FILE = `SELECT id FROM practice_client WHERE source = '${WALK_IN}'`;

/**
 * The file things are sold on to whoever is not written down (Kayıtsız müşteri): made with the
 * first such sale. What is sold on it is paid at once, so it never owes and nothing stands on it.
 */
const walkInFile = ({
  data,
  services: { party },
}: Pick<PracticeWorld, "data" | "services">): string => {
  const known = data.db.prepare(WALK_IN_FILE).get() as
    { readonly id: string } | undefined;
  if (known !== undefined) return known.id;
  const contact = party.contacts.save({
    kind: "other",
    entity: "person",
    name: NAME,
  });
  const files = createStore(data, PRACTICE_TABLE.client);
  const { id, version } = files.insert({
    kind: "person",
    contact_id: contact.id,
    account_id: party.accounts.ensure(contact.id).id,
    display_name: NAME,
    display_name_sort: sortKeyTr(NAME),
    file_no: "–",
    file_no_key: WALK_IN,
    source: WALK_IN,
  }) as { readonly id: string; readonly version: number };
  files.remove(id, version);
  return id;
};

/** The card of that file; it is nobody's to choose. */
const walkInCard = ({ data }: Pick<PracticeWorld, "data">): string | null =>
  (
    data.db
      .prepare(
        `SELECT contact_id AS id FROM practice_client WHERE source = '${WALK_IN}'`
      )
      .get() as { readonly id: string } | undefined
  )?.id ?? null;

/** Refuses what would leave a debt or money on the account nobody can be asked about. */
const refuseWalkIn = (
  { data }: Pick<PracticeWorld, "data">,
  accountId: string | null
): void => {
  const isTheirs =
    data.db.prepare(`${WALK_IN_FILE} AND account_id = ?`).get(accountId) !==
    undefined;
  if (isTheirs)
    throw practiceError(
      "WRONG_STATUS",
      "Kayıtsız müşteriye satış peşindir, hesabı yoktur; yanlışsa ücreti iptal edip parayı geri verin."
    );
};
export { refuseWalkIn, WALK_IN, walkInCard, walkInFile };
