// What a record keeps, a screen asks for: a field no dialog names could only be written by an
// import.
import {
  ALL_RECORDS,
  PROCEDURE_TOPICS,
} from "@handijitcom/engine-practice-management";
import { auditRecordFields } from "@handijitcom/engine-kit/testing";
import { expect, it } from "vitest";

const PAGES = import.meta.glob<string>("../lib/react/**/*.{ts,tsx}", {
  query: "?raw",
  import: "default",
  eager: true,
});

it("asks for every field a record keeps", () => {
  expect(Object.keys(PAGES).length).toBeGreaterThan(0);
  const elsewhere = [
    // A text is in force from the day it is published.
    "consent_notice.effective_on",
    // Drawn from this list on the service's own tab.
    ...PROCEDURE_TOPICS.map(({ field }) => `service.${field}`),
    // domain-commercial-document's own pages ask for them.
    "invoice.due_date",
    "quote.due_date",
  ];
  expect(
    auditRecordFields({ records: ALL_RECORDS, pages: PAGES, elsewhere })
  ).toEqual([]);
});
