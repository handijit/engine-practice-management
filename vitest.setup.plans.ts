// A statement that reads a whole table again for every row it stands beside is quick in a new file
// and stops the program in one of many years (a partial index is not used without its own
// condition). Every question the tests ask is explained once, and none may do that.
import { appendFileSync } from "node:fs";
import { DatabaseSync, StatementSync } from "node:sqlite";

import { afterAll, expect } from "vitest";

import { walksOf } from "./__tests__/support/plans";
import type { PlanRow } from "./__tests__/support/plans";

const { prepare } = DatabaseSync.prototype;
const { all } = StatementSync.prototype;
const seen = new Set<string>();
const walks: { sql: string; walks: string[] }[] = [];

DatabaseSync.prototype.prepare = function (this: DatabaseSync, sql, ...more) {
  const statement = prepare.call(this, sql, ...more);
  if (!seen.has(sql) && /^\s*(?:SELECT|WITH)\b/iu.test(sql)) {
    seen.add(sql);
    const tables = all.call(
      prepare.call(this, "SELECT name FROM sqlite_schema WHERE type = 'table'")
    ) as { name: string }[];
    const found = walksOf(
      sql,
      all.call(
        prepare.call(this, `EXPLAIN QUERY PLAN ${sql}`)
      ) as unknown as PlanRow[],
      new Set(tables.map(({ name }) => name))
    );
    if (found.length > 0) walks.push({ sql, walks: found });
  }
  return statement;
};

afterAll(() => {
  const log = process.env["PLANS_LOG"];
  if (log !== undefined) {
    for (const each of walks) appendFileSync(log, `${JSON.stringify(each)}\n`);
    return;
  }
  expect(walks).toEqual([]);
});
