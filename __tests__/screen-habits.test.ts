// What every screen does the same way, read from the screens themselves.
import { readdirSync, readFileSync } from "node:fs";

import { expect, test } from "vitest";

import { rowActions } from "../lib/react/cells";

const SCREENS = new URL("../lib/react/", import.meta.url);
const FILES = (readdirSync(SCREENS, { recursive: true }) as string[])
  .filter((file) => file.endsWith(".tsx"))
  .map((file) => ({
    file,
    text: readFileSync(new URL(file, SCREENS), "utf8"),
  }));

/** From the brace that opens at `start` to the one that closes it. */
const block = (text: string, start: number): string => {
  let depth = 0;
  for (let at = start; at < text.length; at += 1) {
    if (text[at] === "{") depth += 1;
    if (text[at] === "}") depth -= 1;
    if (depth === 0) return text.slice(start, at + 1);
  }
  return text.slice(start);
};

test("a row's buttons stay in sight however wide the table is", () => {
  expect(rowActions).toMatchObject({ isAlwaysVisible: true, sticky: "end" });
  const columns = FILES.filter(({ text }) => text.includes("...rowActions"));
  expect(columns.length).toBeGreaterThan(15);
  // A column named for a screen reader only is one of buttons: it is built of the shared one.
  const own = FILES.filter(
    ({ file, text }) =>
      file !== "cells.tsx" &&
      text
        .split(/srLabel: "/u)
        .slice(0, -1)
        .some((before) => !/\.\.\.rowActions,\s*key: "\w+",\s*$/u.test(before))
  );
  expect(own.map(({ file }) => file)).toEqual([]);
});

test("a message's button opens its page through the shell", () => {
  // The page that said it may be closed by then, or behind another tab.
  const actions = FILES.flatMap(({ file, text }) =>
    [...text.matchAll(/\baction: \{/gu)].map(({ index }) => ({
      file,
      body: block(text, text.indexOf("{", index)),
    }))
  );
  expect(actions.some(({ body }) => body.includes("openTab("))).toBe(true);
  expect(
    actions
      .filter(({ body }) => /navigation\.(?:navigate|replace)\(/u.test(body))
      .map(({ file }) => file)
  ).toEqual([]);
});
