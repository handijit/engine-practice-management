import type { PracticeWorld } from "./world";

/** The journal's reason of a handover's writes: ids and a day, never a name. */
const handoverReason = (staffId: string, leftOn: string): string =>
  `staff.handover ${staffId} ${leftOn}`;

/** A file that changed hands, as the minutes list it. */
type HandedFile = {
  readonly file_no: string;
  readonly name: string;
  readonly target: string;
};

/** Every entry a handover wrote on the client files, the ones packed at rest included. */
const handoverEntries = function* (
  { data }: Pick<PracticeWorld, "data">,
  reason: string
) {
  for (let after = 0; ;) {
    const page = data.journal.read({ table: "practice_client", reason, after });
    yield* page;
    const last = page.at(-1);
    if (last === undefined) return;
    after = last.seq;
  }
};

/**
 * The files a person who left handed over, read back from the change journal: the minutes print
 * the same whenever they are asked for. A file destroyed since is not among them.
 */
const handedFiles = (
  { data }: Pick<PracticeWorld, "data">,
  staffId: string,
  leftOn: string
): readonly HandedFile[] => {
  const handed = [
    ...handoverEntries({ data }, handoverReason(staffId, leftOn)),
  ].map(({ rowId, changes }) => ({
    id: rowId,
    target: (changes["primary_staff_id"] as [unknown, string])[1],
  }));
  return data.db
    .prepare(
      `SELECT DISTINCT c.file_no AS file_no, c.display_name AS name, e.name AS target
       FROM json_each(?) j
       JOIN practice_client c ON c.id = j.value ->> 'id'
       JOIN employee_staff e ON e.id = j.value ->> 'target'
       ORDER BY c.display_name_sort, c.id`
    )
    .all(JSON.stringify(handed)) as HandedFile[];
};

export type { HandedFile };
export { handedFiles, handoverReason };
