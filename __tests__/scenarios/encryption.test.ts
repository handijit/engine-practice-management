import { cpSync, mkdtempSync, rmSync, statSync, truncateSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createDataKey } from "@handijitcom/data/node";
import { DATABASE_FILE } from "@handijitcom/engine-practice-management";
import { createTestWorld } from "@handijitcom/engine-practice-management/testing";
import { describe, expect, it, onTestFinished } from "vitest";

import { filesUnder, filesWithPlain } from "../support/plain-text";
import { openPractice } from "../support/practice";

/** What must stand in no file: a name as written, folded for the search, a phone, a note. */
const PLAIN = ["Karadağ", "karadag", "5321000001", "Penisilin", "penisilin"];

/** The folder of a process that was killed: its files as they are, nothing closed. */
const killed = (directory: string): string => {
  const copy = mkdtempSync(join(tmpdir(), "practice-killed-"));
  onTestFinished(() => rmSync(copy, { recursive: true, force: true }));
  cpSync(directory, copy, { recursive: true });
  return copy;
};
const journalOf = (directory: string): string =>
  join(directory, "data", `${DATABASE_FILE}-gunluk`);

describe("S22: the encrypted file", () => {
  it("opens with everything a killed process had answered, and drops a half line", () => {
    const clinic = openPractice();
    clinic.client("Zeynep Karadağ", { alert_note: "Penisilin alerjisi" });
    for (let at = 0; at < 30; at += 1) clinic.client(`Hasta ${String(at)}`);
    const search = (world: Pick<typeof clinic, "call">, text: string) =>
      world.call<{ id: string; title: string }[]>("shell.search", { text });
    const found = search(clinic, "karadağ");
    expect(found).toHaveLength(1);

    const whole = killed(clinic.directory);
    const before = statSync(journalOf(clinic.directory)).size;
    clinic.client("Yarım Kalan");
    const half = killed(clinic.directory);
    const after = statSync(journalOf(half)).size;
    expect(after).toBeGreaterThan(before);
    truncateSync(journalOf(half), after - 7);

    for (const directory of [whole, half]) {
      const again = createTestWorld({ directory });
      onTestFinished(again.close);
      expect(again.call<{ total: number }>("party.client:list", {}).total).toBe(
        31
      );
      expect(search(again, "karadağ")).toEqual(found);
      expect(search(again, "yarım")).toEqual([]);
      // The file goes on: what is written now is read by the next start.
      again.call("party.client:save", { name: "Sonradan Gelen" });
      again.restart();
      expect(search(again, "sonradan")).toHaveLength(1);
    }
  });

  it("holds no plain word in any file of the folder", () => {
    const clinic = openPractice();
    clinic.client("Zeynep Karadağ", {
      phone: "0532 100 00 01",
      alert_note: "Penisilin alerjisi",
    });
    expect(filesUnder(clinic.directory).length).toBeGreaterThan(1);
    expect(filesWithPlain(clinic.directory, PLAIN)).toEqual([]);
    clinic.restart();
    expect(filesWithPlain(clinic.directory, PLAIN)).toEqual([]);
  });

  it("does not open with another computer's key", () => {
    const clinic = openPractice();
    clinic.client("Zeynep Karadağ");
    const copy = killed(clinic.directory);
    expect(() =>
      createTestWorld({ directory: copy, dataKey: createDataKey().dataKey })
    ).toThrow();
  });
});
