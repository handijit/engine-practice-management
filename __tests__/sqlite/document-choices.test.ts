import {
  definePracticeProgram,
  DOCUMENT_RULES,
  MODULE_LIST,
  OUTPUT_NAMES,
} from "@handijitcom/engine-practice-management";
import { expect, it } from "vitest";

import { openPractice } from "../support/practice";

it("has a rule line for every printed output, and for nothing else", () => {
  expect(Object.keys(DOCUMENT_RULES).sort()).toEqual(
    [...Object.keys(OUTPUT_NAMES), "report"].sort()
  );
});

it("keeps the signature boxes and the VAT where the paper is nothing without them", () => {
  const always = (code: string, choice: "signs" | "vat"): boolean =>
    (DOCUMENT_RULES[code]?.[choice] ?? "always") === "always";
  for (const code of [
    "notice",
    "consent",
    "procedure-consent",
    "cash-close",
    "handover",
    "disposal-report",
    "session-sheet",
  ])
    expect(always(code, "signs"), code).toBe(true);
  expect(always("invoice", "vat")).toBe(true);
  expect(always("quote", "vat")).toBe(false);
});

it("offers what its papers have, and keeps what the practice chose", () => {
  const { call } = openPractice();
  expect(call("core.document.choices", null)).toMatchObject({
    offered: ["logo", "phone", "signs", "vat", "note"],
    choices: { signs: true, vat: true, note: "" },
  });
  const chosen = {
    logo: true,
    phone: false,
    signs: false,
    vat: false,
    note: "Randevunuza on dakika erken gelin.",
  };
  expect(call("core.document.choices.save", chosen)).toMatchObject({
    choices: chosen,
  });
  expect(call("core.document.choices", null)).toMatchObject({
    choices: chosen,
  });
});

it("offers no VAT column in a program without quotes", () => {
  const { call } = openPractice({
    program: definePracticeProgram({
      id: "az",
      name: "Az",
      glyph: "program-frame",
      modules: MODULE_LIST.filter((module) => module !== "quotes"),
    }),
  });
  expect(call("core.document.choices", null)).toMatchObject({
    offered: ["logo", "phone", "signs", "note"],
  });
});
