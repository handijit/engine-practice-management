// A button or a row that drops its work's promise (`onClick={() => void …}`) stands still until the answer
// and takes a second press. It returns the promise, or says itself that it is at work.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "../../lib/react");
/** A button's or a row's own handler, or the one given to a page's step, menu, list or paper. */
const DROPPED =
  /on(?:Click|Select|Print|Export|RowActivate|Open)(?:=\{|: )(?:\([^)]*\)|\w+) =>\s*(?:\{\s*(?:event\.stopPropagation\(\);\s*)?)?void (?=\w)/g;
/** A handler that drops its promise before it reaches the button. */
const NAMED =
  /const (\w+) = \([^)]*\): void =>\s*(?:\{\s*)?(?:\/\/[^\n]*\s*)?void (?!0\b)(?=\w)/g;
/** What opens a record from a link or a row, or answers a drag: no button. */
const NO_BUTTON = [
  "pages/BillingPage.tsx: openAccount",
  "pages/InvoicePage.tsx: openParty",
  "pages/StayBoard.tsx: move",
];

const files = readdirSync(ROOT, { recursive: true, encoding: "utf8" })
  .filter((file) => file.endsWith(".tsx"))
  .map((file) => ({ file, text: readFileSync(join(ROOT, file), "utf8") }));

it("has no button and no row that drops the promise of its work", () => {
  const found = files.flatMap(({ file, text }) =>
    [...text.matchAll(DROPPED)]
      .filter(({ index }) => {
        // The name in a row is a link: it opens what the row opens, and only reads.
        if (file === "cells.tsx") return false;
        const opened = text.lastIndexOf("Button\n", index);
        // A message's own action goes with its press.
        return (
          !text.slice(opened, index).includes("isLoading=") &&
          !/action: \{\s*label: [^{}]*$/.test(text.slice(0, index))
        );
      })
      .map(({ index }) => `${file}: ${text.slice(index, index + 60)}`)
  );
  expect(found).toEqual([]);
});

it("has no handler that drops it on the way to the button", () => {
  const found = files.flatMap(({ file, text }) =>
    [...text.matchAll(NAMED)].map(({ 1: name }) => `${file}: ${name}`)
  );
  expect(found.sort()).toEqual(NO_BUTTON);
});

it("draws a button that answers a promise with one that says it is at work", () => {
  // ui's own Button takes no promise; WriteButton does, with `isWrite={false}` where nothing is written.
  const found = files.flatMap(({ file, text }) =>
    [
      ...text.matchAll(
        /<Button\n(?:(?!<\/Button>|\/>)[\s\S])*?onClick=\{\([^)]*\) =>\s*(?:print|excel|act|run|call|keep)\(/g
      ),
    ]
      .filter(([tag]) => !tag.includes("isLoading="))
      .map(({ index }) => `${file}: ${text.slice(index, index + 60)}`)
  );
  expect(found).toEqual([]);
});
