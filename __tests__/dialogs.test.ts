// Every form of the engine is app-kit's WriteFormDialog: what is typed in it is not lost.
import { auditDialogs } from "@handijitcom/engine-kit/testing";
import { expect, it } from "vitest";

const PAGES = import.meta.glob<string>("../lib/react/**/*.tsx", {
  query: "?raw",
  import: "default",
  eager: true,
});

it("has no dialog that drops what is typed without a question", () => {
  expect(Object.keys(PAGES).length).toBeGreaterThan(0);
  // What a cancelled visit left: a press on an hour gives it at once, nothing is entered.
  const reads = ["dialogs/visit-cancel.tsx"];
  expect(auditDialogs({ pages: PAGES, reads })).toEqual([]);
});
