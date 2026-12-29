import {
  definePracticeProgram,
  OUTPUT_NAMES,
  PRACTICE_CHANNELS,
} from "@handijitcom/engine-practice-management";
import { practiceProgramOptions } from "@handijitcom/engine-practice-management/main";
import { exposePracticeProgramBridge } from "@handijitcom/engine-practice-management/preload";
import { contextBridge } from "electron";
import { expect, it } from "vitest";

const program = definePracticeProgram({
  id: "deneme",
  name: "Deneme",
  glyph: "program-frame",
});

it("gives startProgram the page's channels, the guarded writes and the outputs' names", () => {
  const options = practiceProgramOptions(program);
  expect(options.channels).toEqual(PRACTICE_CHANNELS.all);
  expect(options.writeChannels).toEqual(
    expect.arrayContaining([...PRACTICE_CHANNELS.writes])
  );
  const { titleOf } = options.outputs(undefined as never);
  for (const [output, name] of Object.entries(OUTPUT_NAMES))
    // A paper called as the program calls its work keeps that word.
    expect(titleOf?.(output)).toBe(program.outputNames[output] ?? name);
  expect(titleOf?.("unknown")).toBeUndefined();
  expect(options.jobs(undefined as never)).toMatchObject([
    { id: expect.any(String) as unknown },
  ]);
});

it("lets the page ask for the sector's own operations, and names its printouts", () => {
  const options = practiceProgramOptions(
    definePracticeProgram({
      id: "deneme",
      name: "Deneme",
      glyph: "program-frame",
      channels: { "deneme.open": "read", "deneme.save": "write" },
      outputNames: { "deneme-paper": "Deneme kâğıdı" },
    })
  );
  expect(options.channels).toEqual([
    ...PRACTICE_CHANNELS.all,
    "deneme.open",
    "deneme.save",
  ]);
  expect(options.writeChannels).toContain("deneme.save");
  expect(options.writeChannels).not.toContain("deneme.open");
  const { titleOf } = options.outputs(undefined as never);
  expect(titleOf?.("deneme-paper")).toBe("Deneme kâğıdı");
  expect(titleOf?.("receipt")).toBe(OUTPUT_NAMES["receipt"]);
});

it("exposes one bridge, window.desktop", () => {
  exposePracticeProgramBridge();
  expect(contextBridge.exposeInMainWorld).toHaveBeenCalledWith(
    "desktop",
    expect.anything()
  );
});
