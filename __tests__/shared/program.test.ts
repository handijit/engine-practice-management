import {
  definePracticeProgram,
  isExported,
  isImported,
  MENU_ITEMS,
  MESSAGE_TEXTS,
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
