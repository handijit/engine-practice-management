import type { TestWorld } from "./world";

type Row = Readonly<Record<string, unknown>>;

/** The journal and what names a merge; an index is its table's. */
const OWN = /^(data_|sqlite_)|_fts/;
/** What a write leaves on a row whatever it writes. */
const MARKS = new Set(["version", "updated_at"]);
/** The ledger is only added to: a movement may stand again under a new id, matched anew. */
const LEDGER = new Set(["party_movement"]);
const MATCHES = new Set(["party_allocation"]);
const LEDGER_MARKS = new Set(["id", "created_at", "seq", "movement_id"]);

/** Every live row of the file, by table, as text that can be compared. */
const liveRows = ({
  read,
}: Pick<TestWorld, "read">): ReadonlyMap<string, readonly string[]> =>
  new Map(
    read<{ name: string }>(
      `SELECT s.name FROM sqlite_schema s JOIN pragma_table_list t
         ON t.name = s.name AND t.schema = 'main' AND t.type = 'table'
       WHERE s.type = 'table' ORDER BY s.name`
    )
      .filter(({ name }) => !OWN.test(name) && !MATCHES.has(name))
      .map(({ name }) => {
        const isDue = name === "party_item_due";
        const rows = read<Row>(`SELECT * FROM ${name}`);
        return [
          name,
          rows
            .filter(
              (row) =>
                (row["deleted_at"] ?? null) === null &&
                (!LEDGER.has(name) ||
                  (row["reversed_by"] === null && row["reversal_of"] === null))
            )
            .map((row) =>
              JSON.stringify(
                Object.entries(row).filter(
                  ([column]) =>
                    !MARKS.has(column) &&
                    !((LEDGER.has(name) || isDue) && LEDGER_MARKS.has(column))
                )
              )
            )
            .sort(),
        ] as const;
      })
  );

/**
 * Merges a file into another, takes it back, and answers what is not as it was: one sentence for
 * each live row, of every table of the file, the sector's too. Empty when everything came back.
 */
const mergeLeftovers = (
  world: Pick<TestWorld, "call" | "read">,
  { keep, merge }: { readonly keep: string; readonly merge: string }
): { readonly moved: readonly string[]; readonly left: readonly string[] } => {
  const { call } = world;
  const { version } = call<{ client: { version: number } }>("party.open", {
    client: merge,
  }).client;
  // A night passes meanwhile: the calls it opens and closes for the one file are nobody's.
  call("shell.day.start");
  call("followups.scan");
  const before = liveRows(world);
  call("party.duplicates.merge", { keep, merge, version });
  const one = liveRows(world);
  call("followups.scan");
  call("party.duplicates.unmerge", { keep, merge });
  const after = liveRows(world);
  const differ = (now: ReadonlyMap<string, readonly string[]>): string[] =>
    [...before].flatMap(([table, rows]) => {
      const next = now.get(table) as readonly string[];
      return [
        ...rows
          .filter((row) => !next.includes(row))
          .map((row) => `${table} lost ${row}`),
        ...next
          .filter((row) => !rows.includes(row))
          .map((row) => `${table} gained ${row}`),
      ];
    });
  return {
    moved: [
      ...new Set(differ(one).map((line) => line.split(" ")[0] as string)),
    ],
    left: differ(after),
  };
};

export { mergeLeftovers };
