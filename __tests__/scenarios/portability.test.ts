import { suggestMapping, wireCell } from "@handijitcom/data";
import type { DataTable } from "@handijitcom/data";
import { writeXlsx } from "@handijitcom/data/sheet";
import { recordImportFields } from "@handijitcom/engine-kit";
import {
  ALL_RECORDS,
  definePracticeProgram,
  isImported,
  isKept,
  MODULE_LIST,
} from "@handijitcom/engine-practice-management";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { sampleOf } from "../../host/sample";
import { openPractice } from "../support/practice";

type Cell = Parameters<typeof wireCell>[0];
type Sheet = { name: string; rows: Cell[][] };
type Answer = {
  ok: boolean;
  message?: string;
  errorCount?: number;
  errors?: unknown;
};

/** The order a new computer is filled in: what a row names is there before it. */
const ORDER = [
  "staff.employee",
  "party.owner",
  "party.client",
  "party.animal",
  "party.institution",
  "services.service",
  "forms.measure-type",
  "forms.code",
];

describe.each(["people", "animals"] as const)(
  "S15: the records of %s leave as one Excel file",
  (clients) => {
    it("and are read by the import of another computer without a fault", () => {
      const options = {
        program: definePracticeProgram({
          id: "sample-test",
          name: "Sample Test",
          glyph: "program-frame",
          clients,
        }),
        sector: { sample: sampleOf({ clients }) },
      };
      const from = openPractice(options);
      from.call("sample.load");
      from.add("forms.code", {
        code: "G43",
        text: "Migren",
        code_system: "icd10",
      });
      const tables = from.call<DataTable[]>("transfer.export.tables", {});
      const path = join(from.directory, "disa-aktarma.xlsx");
      writeFileSync(path, writeXlsx(tables, new Date(from.clock.now)));

      const to = openPractice({ program: options.program });
      const { sheets } = to.request<{ sheets: Sheet[] }>({
        type: "read-sheet",
        path,
      });
      const { program } = options;
      const kept = ALL_RECORDS.filter(isImported).filter(isKept(clients));
      expect(
        from
          .call<{ kind: string }[]>("transfer.import.kinds", {})
          .map(({ kind }) => kind)
      ).toEqual(kept.map(({ channel }) => channel));
      for (const channel of ORDER) {
        const definition = kept.find((record) => record.channel === channel);
        if (definition === undefined) continue;
        const name = program.term(definition.terms.many as never);
        const sheet = sheets.find((each) => each.name === name);
        expect(sheet, name).toBeDefined();
        const [headers, ...rows] = (sheet as Sheet).rows.map((row) =>
          row.map(wireCell)
        );
        const request = {
          fileName: "disa-aktarma.xlsx",
          mapping: suggestMapping(
            (headers ?? []).map(String),
            recordImportFields(definition, program.text)
          ),
          rows,
        };
        if (rows.length === 0) continue;
        const preview = to.answer<Answer>(`${channel}:import-preview`, request);
        expect(preview, `${name}: ${JSON.stringify(preview)}`).toMatchObject({
          errorCount: 0,
        });
        to.answer(`${channel}:import-commit`, request);
        expect(to.list(channel).total, name).toBe(from.list(channel).total);
      }
      expect(to.list("forms.code").rows[0]).toMatchObject({ code: "G43" });
      const files = clients === "animals" ? "party.animal" : "party.client";
      const seen = (practice: typeof to) =>
        practice
          .list(files)
          .rows.map((row) => [row["file_no"], row["name"], row["birth_date"]]);
      expect(seen(to)).toEqual(seen(from));
    });
  }
);

it("offers no list of a module the program does not have", () => {
  const practice = openPractice({
    program: definePracticeProgram({
      id: "deneme",
      name: "Deneme",
      glyph: "program-frame",
      modules: MODULE_LIST.filter((module) => module !== "stock"),
    }),
  });
  const kinds = practice
    .call<{ kind: string }[]>("transfer.import.kinds", {})
    .map(({ kind }) => kind);
  expect(kinds).toContain("party.client");
  expect(kinds).not.toContain("catalog.product");
});

it("takes the owners, then their animals, from one list of a clinic", () => {
  const practice = openPractice({
    program: definePracticeProgram({
      id: "deneme",
      name: "Deneme",
      glyph: "program-frame",
      clients: "animals",
    }),
  });
  const headers = ["Ad", "Tür", "Sahip", "Sahibin telefonu"];
  const rows = [
    ["Fıstık", "Kedi", "Nehir Sayın", "0532 555 10 03"],
    ["Badem", "Köpek", "Nehir Sayın", "0532 555 10 03"],
    ["Zeytin", "Kedi", "Kaya Er", "0532 555 10 04"],
  ];
  for (const [channel, id] of [
    ["party.owner", "owner"],
    ["party.animal", "animal"],
  ] as const) {
    const definition = ALL_RECORDS.find((each) => each.id === id) as never;
    const request = {
      fileName: "liste.xlsx",
      mapping: suggestMapping(headers, recordImportFields(definition, String)),
      rows,
    };
    const { rows: preview } = practice.call<{
      rows: { row: number; repeats?: object }[];
    }>(`${channel}:import-preview`, request);
    // The owner of a second animal is in the list twice: the preview says so and leaves it out.
    const choices = preview
      .filter(({ repeats }) => repeats !== undefined)
      .map(({ row }) => ({ row, action: "skip" }));
    expect(choices).toHaveLength(id === "owner" ? 1 : 0);
    practice.call(`${channel}:import-commit`, { ...request, choices });
  }
  expect(practice.list("party.owner").total).toBe(2);
  expect(
    practice.list("party.animal").rows.map((row) => row["owner_name"])
  ).toEqual(["Nehir Sayın", "Nehir Sayın", "Kaya Er"]);
});
