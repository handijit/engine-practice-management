// A list a screen asks for by something its record does not know is refused, and a screen that shows
// only what arrived shows nothing: every filter written in the screens is one the lists take.
import { readdirSync, readFileSync } from "node:fs";

import { recordsOf } from "@handijitcom/engine-practice-management";
import { expect, test } from "vitest";

import { hostProgram } from "../host/program";

const SCREENS = new URL("../lib/react/", import.meta.url);

/** The lists the screens ask for, with the names they are narrowed by. */
const asked = (): Map<string, string> => {
  const found = new Map<string, string>();
  for (const file of readdirSync(SCREENS, { recursive: true }) as string[]) {
    if (!file.endsWith(".tsx")) continue;
    const text = readFileSync(new URL(file, SCREENS), "utf8");
    const lists = [
      ...text.matchAll(
        /"([\w.-]+):list",\s*\{\s*filters: \{((?:[^{}]|\{[^{}]*\})*)\}/gu
      ),
      ...text.matchAll(
        /channel="([\w.-]+)"\s+filters=\{\{((?:[^{}]|\{[^{}]*\})*)\}\}/gu
      ),
    ];
    for (const [, channel, body] of lists)
      for (const [, name] of (body as string)
        .replaceAll(/\{[^{}]*\}|\[[^\]]*\]|\([^()]*\)/gu, "")
        .matchAll(/(?:^|,)\s*(\w+)\b/gu))
        found.set(`${channel as string} ${name as string}`, file);
  }
  return found;
};

test("the lists take every filter the screens send", () => {
  const known = new Map(
    recordsOf(hostProgram("people")).map(({ channel, list }) => [
      channel,
      (list.filters ?? []).map(({ id }) => id),
    ])
  );
  const filters = asked();
  expect(filters.size).toBeGreaterThan(15);
  const unknown = [...filters].filter(([key]) => {
    const [channel, name] = key.split(" ") as [string, string];
    return known.get(channel)?.includes(name) !== true;
  });
  expect(unknown).toEqual([]);
});
