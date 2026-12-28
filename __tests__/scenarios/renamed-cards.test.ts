// A card that is renamed is called by its new name wherever it is read from then on. What was given
// to somebody on paper keeps the name it had: an issued invoice, and a payment with its receipt.
import {
  ALL_RECORDS,
  definePracticeProgram,
  practiceReports,
} from "@handijitcom/engine-practice-management";
import { initialValues } from "@handijitcom/report";
import { expect, it } from "vitest";

import { sampleOf } from "../../host/sample";
import { DAY, openPractice } from "../support/practice";
import type { Row } from "../support/practice";

/** The records of what was given on paper, and of the name the practice itself gave a list. */
const KEPT = new Set([
  "billing.invoice",
  "billing.payment",
  "services.price-list",
]);
const CARDS = ["party.institution", "party.client"] as const;
const FILE_READS = ["party.open", "party.timeline"] as const;

it("calls a renamed card by its new name in every list, page and report", () => {
  const practice = openPractice({
    program: definePracticeProgram({
      id: "names-test",
      name: "Names Test",
      glyph: "program-frame",
      clients: "people",
      hasGroups: true,
    }),
    sector: { sample: sampleOf({ clients: "people" }) },
  });
  const { answer, call, change, list } = practice;
  call("sample.load");
  const every = (channel: string): readonly Row[] =>
    list(channel, { limit: 200 }).rows;
  const isListed = (channel: string): boolean =>
    answer<{ ok?: boolean }>(`${channel}:list`, { limit: 1 }).ok !== false;
  const names = CARDS.flatMap((channel) =>
    every(channel).map((card, index) => {
      const old = (card["name"] ?? card["display_name"]) as string;
      change(channel, card, { name: `Yenilenen ${channel} ${String(index)}` });
      return old;
    })
  );
  expect(names.length).toBeGreaterThan(5);

  const stale: string[] = [];
  const look = (where: string, value: unknown): void => {
    const text = JSON.stringify(value);
    for (const name of names)
      if (text.includes(name)) stale.push(`${where}: ${name}`);
  };
  for (const { channel } of Object.values(ALL_RECORDS))
    if (channel !== undefined && !KEPT.has(channel) && isListed(channel)) {
      const rows = every(channel);
      look(channel, rows);
      for (const { id } of rows)
        look(`${channel}:get`, practice.get(channel, id));
    }
  for (const { id } of every("party.client"))
    for (const channel of FILE_READS)
      look(channel, call(channel, { client: id }));
  for (const report of practiceReports(String)) {
    const filters = initialValues(report as never, DAY);
    look(
      `report ${report.id}`,
      call("dashboard.report.page", {
        id: report.id,
        request: {
          filters:
            "from" in filters ? { ...filters, from: "2026-01-01" } : filters,
        },
      })
    );
  }
  expect([...new Set(stale)]).toEqual([]);
});
