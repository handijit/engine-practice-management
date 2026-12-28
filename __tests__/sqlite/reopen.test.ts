// A start writes nothing by itself: a program is opened every day, and what each start adds stays for good.
import { expect, it } from "vitest";

import { openPractice } from "../support/practice";
import type { Practice } from "../support/practice";

const rowsOf = ({ read }: Practice): Record<string, number> =>
  Object.fromEntries(
    read<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'"
    ).map(({ name }) => [
      name,
      read<{ n: number }>(`SELECT count(*) AS n FROM "${name}"`)[0]
        ?.n as number,
    ])
  );
const revisionsOf = ({ read }: Practice) =>
  read<{ key: string; n: number }>(
    `SELECT t.key AS key, count(*) AS n FROM doctemplate_revision r
     JOIN doctemplate_template t ON t.id = r.template_id GROUP BY t.id ORDER BY t.key`
  );

it("adds no row to any table when the file is opened again", () => {
  const practice = openPractice();
  practice.client("Ayşe Demir");
  const first = rowsOf(practice);
  practice.restart();
  expect(rowsOf(practice)).toEqual(first);
  practice.restart();
  expect(rowsOf(practice)).toEqual(first);
});

it("has a template of its own for each paper of a printout", () => {
  const revisions = revisionsOf(openPractice());
  expect(revisions.filter(({ n }) => n > 1)).toEqual([]);
  expect(revisions.map(({ key }) => key)).toEqual(
    expect.arrayContaining([
      "practice.appointment-card",
      "practice.appointment-card.receipt-80",
      "practice.info-note",
      "practice.info-note.a5",
    ])
  );
});
