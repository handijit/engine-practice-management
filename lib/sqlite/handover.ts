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

/**
 * The files a person who left handed over, read back from the change journal: the minutes print
 * the same whenever they are asked for. A file handed over and taken back is not among them.
 */
const handedFiles = (
  { data }: Pick<PracticeWorld, "data">,
  staffId: string,
  leftOn: string
): readonly HandedFile[] =>
  data.db
    .prepare(
      `SELECT DISTINCT c.file_no AS file_no, c.display_name AS name, e.name AS target
       FROM data_journal j
       JOIN practice_client c ON c.id = j.row_id
       JOIN employee_staff e ON e.id = json_extract(j.changes, '$.primary_staff_id[1]')
       WHERE j.reason = ? ORDER BY c.display_name_sort, c.id`
    )
    .all(handoverReason(staffId, leftOn)) as HandedFile[];

export type { HandedFile };
export { handedFiles, handoverReason };
