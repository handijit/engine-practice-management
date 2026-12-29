import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { walksOf } from "../support/plans";
import type { PlanRow } from "../support/plans";

describe("a statement that reads a whole table for every row", () => {
  let db: DatabaseSync;
  const walks = (sql: string) =>
    walksOf(
      sql,
      db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as unknown as PlanRow[],
      new Set(["file", "goal", "sale"])
    );

  beforeEach(() => {
    db = new DatabaseSync(":memory:");
    db.exec(`CREATE TABLE file (id TEXT PRIMARY KEY, name TEXT);
      CREATE TABLE sale (id TEXT PRIMARY KEY, file_id TEXT, total INTEGER, deleted_at TEXT);
      CREATE INDEX sale_file_idx ON sale (file_id) WHERE deleted_at IS NULL;
      CREATE TABLE goal (id TEXT PRIMARY KEY, parent_id TEXT)`);
  });
  afterEach(() => {
    db.close();
  });

  it("is caught where the index is left out for want of its condition", () => {
    const asked = (more: string) =>
      `SELECT f.id, (SELECT MAX(s.total) FROM sale s WHERE s.file_id = f.id${more}) FROM file f`;
    expect(walks(asked(""))).toEqual(["SEARCH s"]);
    expect(walks(asked("").replace("MAX", "SUM"))).toHaveLength(1);
    expect(walks(asked(" AND s.deleted_at IS NULL"))).toEqual([]);
  });

  it("is caught in a tree and beside another table", () => {
    expect(
      walks(`WITH RECURSIVE under (id) AS (SELECT 'a' UNION
        SELECT g.id FROM goal g JOIN under u ON g.parent_id = u.id) SELECT id FROM under`)
    ).toHaveLength(1);
    expect(
      walks(
        "SELECT f.id FROM file f CROSS JOIN goal g WHERE g.parent_id > f.id"
      )
    ).toEqual(["SCAN g"]);
  });

  it("is not one that reads a table once, or a list of its own making", () => {
    expect(walks("SELECT id FROM sale WHERE total > 5")).toEqual([]);
    expect(
      walks(`WITH best AS MATERIALIZED (SELECT id FROM sale LIMIT 3)
        SELECT f.id FROM file f CROSS JOIN best b`)
    ).toEqual([]);
  });
});
