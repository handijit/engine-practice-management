import {
  definePracticeProgram,
  isExported,
  isImported,
  MENU_ITEMS,
  MESSAGE_TEXTS,
  messageTextsOf,
  MODULE_LIST,
  OUTPUT_NAMES,
  RECORDS,
  practiceReports,
  SERVICE_RECORDS,
  SETTING_DEFAULTS,
  PRACTICE_CHANNELS,
} from "@handijitcom/engine-practice-management";
import { describe, expect, it } from "vitest";

const SPEC = { id: "deneme", name: "Deneme", glyph: "program-frame" };

describe("a program on the engine", () => {
  it("has the engine's whole menu and every module unless its sector names fewer", () => {
    const program = definePracticeProgram(SPEC);
    expect(program.menu).toEqual(MENU_ITEMS);
    expect(program.modules).toEqual(MODULE_LIST);
    expect(program.isModuleOn("core")).toBe(true);
    expect(program.isModuleOn("unknown")).toBe(false);
  });

  it("shows the day and the money under its pages, and no figure without a list", () => {
    expect(definePracticeProgram(SPEC).bar).toEqual([
      "visits",
      "receivable",
      "cash",
      "bank",
    ]);
    for (const [bar, without] of [
      [["critical"], "stock"],
      [["waiting"], "reception"],
      [["calls:vaccine"], ""],
      [["profit"], ""],
    ] as const)
      expect(() =>
        definePracticeProgram({
          ...SPEC,
          bar: bar as never,
          modules: MODULE_LIST.filter(
            (module) => module !== without && module !== "labwork"
          ),
        })
      ).toThrow("has no list for the figure");
  });

  it("refuses a module set that lacks what one of its modules needs", () => {
    expect(() =>
      definePracticeProgram({
        ...SPEC,
        modules: MODULE_LIST.filter((module) => module !== "core"),
      })
    ).toThrow(TypeError);
  });

  it("refuses a reason to call that is called as another", () => {
    const own = { id: "vaccine", label: "Aşı zamanı" };
    expect(
      definePracticeProgram({ ...SPEC, followups: [own] }).followups
    ).toEqual([own]);
    for (const followups of [[own, own], [{ id: "manual", label: "Başka" }]])
      expect(() => definePracticeProgram({ ...SPEC, followups })).toThrow(
        TypeError
      );
  });

  it("becomes the kind of practice it was set up for", () => {
    const program = definePracticeProgram({
      ...SPEC,
      terms: { staff: "Uzman", "staff.plural": "Uzmanlar" },
      lists: { encounterKinds: ["Seans"], documentTypes: ["Rapor"] },
      setup: {
        label: "Merkezin türü",
        options: [
          { value: "plain", label: "Olduğu gibi" },
          {
            value: "school",
            label: "Özel eğitim",
            changes: {
              terms: { staff: "Öğretmen" },
              lists: { documentTypes: ["Tutanak"] },
              menu: ["today", "clients", "reports"],
              hasGroups: true,
            },
          },
        ],
      },
    });
    for (const nothing of [[], ["plain"], ["unknown"]])
      expect(program.as(nothing)).toBe(program);
    const unasked = definePracticeProgram(SPEC);
    expect(unasked.as(["school"])).toBe(unasked);
    const school = program.as(["school"]);
    expect(school).toMatchObject({
      hasGroups: true,
      menu: ["today", "clients", "reports"],
    });
    expect([school.term("staff"), school.term("staff.plural")]).toEqual([
      "Öğretmen",
      "Uzmanlar",
    ]);
    expect(school.lists).toMatchObject({
      encounterKinds: ["Seans"],
      documentTypes: ["Tutanak"],
    });
    expect(program.term("staff")).toBe("Uzman");
  });

  it("says the engine's words the sector's way", () => {
    const program = definePracticeProgram({
      ...SPEC,
      terms: {
        record: "Dosya",
        "record.plural": "Dosyalar",
        "record.acc": "dosyayı",
      },
    });
    expect(program.term("record")).toBe("Dosya");
    expect(program.lookup("record.plural")).toBe("Dosyalar");
    expect(program.lookup("unknown")).toBeUndefined();
    expect(program.text({ term: "record" })).toBe("Dosya");
    expect(program.text("Ad")).toBe("Ad");
    expect(program.terms["record.acc"]).toBe("dosyayı");
  });
});

describe("the engine's lists", () => {
  it("keeps the outputs to main and guards every write", () => {
    expect(PRACTICE_CHANNELS.all).toContain("core.settings.get");
    expect(PRACTICE_CHANNELS.all).not.toContain("outputs.render");
    expect(PRACTICE_CHANNELS.internal).toContain("outputs.render");
    expect(PRACTICE_CHANNELS.writes).toContain("core.settings.save");
    expect(PRACTICE_CHANNELS.writes).not.toContain("dashboard.report.page");
  });

  it("puts every record and report in a module of the engine", () => {
    for (const { module } of [...RECORDS, ...SERVICE_RECORDS])
      expect(MODULE_LIST).toContain(module);
    for (const { group } of practiceReports(String))
      expect(MODULE_LIST).toContain(group);
  });

  it("has a default for every message text, with only the marks the text fills", () => {
    expect(messageTextsOf(String).map(({ kind }) => kind)).toEqual(
      MESSAGE_TEXTS.map(({ kind }) => kind)
    );
    for (const { setting, marks } of MESSAGE_TEXTS) {
      const known = new Set([...marks, "müşteri", "firma", "telefon"]);
      const used = [
        ...String(SETTING_DEFAULTS[setting]).matchAll(/\{([^}]+)\}/gu),
      ].map((match) => match[1] as string);
      expect(used.filter((mark) => !known.has(mark))).toEqual([]);
    }
  });

  it("exports and imports the records that say how", () => {
    expect(isExported({ export: { columns: ["name"] } })).toBe(true);
    expect(isExported({})).toBe(false);
    expect(isExported({ export: false })).toBe(false);
    expect(isImported({ import: {} })).toBe(true);
    expect(isImported({})).toBe(false);
    expect(isImported({ import: false })).toBe(false);
  });

  it("names every output", () => {
    for (const name of Object.values(OUTPUT_NAMES)) expect(name).not.toBe("");
  });
});
