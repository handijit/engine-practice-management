/** A line of `EXPLAIN QUERY PLAN`. */
type PlanRow = {
  readonly id: number;
  readonly parent: number;
  readonly detail: string;
};

/**
 * The tables that may be read whole beside every row: a clinic has a handful of rooms and staff,
 * and the occupancy report wants a line of each; the consent report every notice of every person; the sample's own list is gone when it is cleared.
 */
const SMALL: ReadonlySet<string> = new Set([
  "privacy_notice",
  "scheduling_resource",
  "data_sample",
]);

/**
 * The tables a statement goes through from end to end once for each row of another. `tables` are
 * those of the file: a name the statement makes for itself is not one of them.
 */
const walksOf = (
  sql: string,
  plan: readonly PlanRow[],
  tables: ReadonlySet<string>
): string[] => {
  const rows = new Map(plan.map((row) => [row.id, row]));
  /** Whether a line stands in what is asked again for each row outside it. */
  const isRepeated = ({ detail, parent }: PlanRow): boolean => {
    if (/^(?:CORRELATED|RECURSIVE STEP)/u.test(detail)) return true;
    const above = rows.get(parent);
    return above !== undefined && isRepeated(above);
  };
  /** The table read by the name a statement gives it. */
  const tableOf = (name: string): string | undefined =>
    tables.has(name)
      ? name
      : [
          ...sql.matchAll(
            new RegExp(
              `(?:FROM|JOIN|,)\\s+"?(\\w+)"?\\s+(?:AS\\s+)?${name}\\b`,
              "giu"
            )
          ),
        ]
          .map((match) => match[1] ?? "")
          .find((table) => tables.has(table));
  const loops = plan.filter(({ detail }) => /^(?:SCAN|SEARCH) /u.test(detail));
  return loops
    .filter((row) => {
      const [, verb, name] = /^(SCAN|SEARCH) (\w+)/u.exec(row.detail) ?? [];
      const table = name === undefined ? undefined : tableOf(name);
      if (table === undefined || SMALL.has(table)) return false;
      if (/VIRTUAL TABLE/u.test(row.detail)) return false;
      // An index SQLite makes for the one reading is made again with each asking; a search that
      // names no index (a MAX or a MIN) reads everything.
      if (verb === "SEARCH" && row.detail.includes(" USING "))
        return row.detail.includes("AUTOMATIC") && isRepeated(row);
      const first = loops.find(({ parent }) => parent === row.parent);
      return first !== row || isRepeated(row);
    })
    .map(({ detail }) => detail);
};

export type { PlanRow };
export { walksOf };
