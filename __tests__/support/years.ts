// Years of work for the volume tests (`VOLUME=1`): what was written once through the channels is
// copied straight into the tables, back over the days before.
import type { Practice } from "./practice";

/** Seven years, unless said otherwise. */
const DAYS = Number(process.env["DAYS"] ?? 2600);
/** Works of a day, of a clinic of six. */
const WORKS = 36;

/** A time, a day and an id of the row `t` as its copy has it: `k` is which copy, `back` how many days ago. */
const moved = (column: string): string =>
  `strftime('%Y-%m-%dT%H:%M:%fZ', t.${column}, '-' || back || ' days')`;
const dayOf = (column: string): string =>
  `date(t.${column}, '-' || back || ' days')`;
const keyed = (column: string, key = "k"): string =>
  `substr(t.${column}, 1, 28) || printf('%08d', ${key})`;
const WRITTEN = {
  created_at: moved("created_at"),
  updated_at: moved("updated_at"),
};

type Copy = (
  table: string,
  where: string,
  changes: Readonly<Record<string, string>>,
  count?: number,
  back?: string
) => void;

/** Copies the rows of a table that `where` names, `count` times, each column as `changes` says. */
const copier = (clinic: Practice): Copy => {
  const raw = clinic.engine().data.db;
  return (
    table,
    where,
    changes,
    count = DAYS * WORKS,
    back = `(k - 1) / ${String(WORKS)} + 1`
  ) => {
    const columns = (
      raw.prepare(`SELECT name FROM pragma_table_info('${table}')`).all() as {
        name: string;
      }[]
    ).map(({ name }) => name);
    raw.exec(
      `WITH RECURSIVE n (k) AS (SELECT 1 UNION ALL SELECT k + 1 FROM n WHERE k < ${String(count)})
       INSERT INTO ${table} (${columns.join(", ")})
       SELECT ${columns.map((name) => changes[name] ?? `t.${name}`).join(", ")}
       FROM (SELECT k, ${back} AS back FROM n) CROSS JOIN ${table} t WHERE ${where}`
    );
  };
};

export { copier, DAYS, dayOf, keyed, moved, WORKS, WRITTEN };
