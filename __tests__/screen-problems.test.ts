// "Kaydet" never does nothing: a field a window says it draws the problem of is drawn with it.
// Named and not drawn, the problem is said nowhere and the press looks dead.
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { expect, it } from "vitest";

const SCREENS = resolve(import.meta.dirname, "../lib/react");

/** Each form of a file: the fields it names, and its text up to the next component's form. */
const formsOf = (text: string) =>
  text
    .split(/useSave\(\[/u)
    .slice(1)
    .map((form) => ({
      named: [
        ...(form.split(/\]\)/u)[0] as string).matchAll(/"([\w.]+)"/gu),
      ].map((match) => match[1] as string),
      drawn: new Set(
        [...form.matchAll(/fieldError\(\s*"([\w.]+)"/gu)].map(
          (match) => match[1]
        )
      ),
      // Fields drawn from a list of theirs.
      isDrawnByList: /fieldError\(\s*[a-z]\w*\s*\)/u.test(form),
    }));

it("draws the problem of every field a window names", () => {
  const silent = readdirSync(SCREENS, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".tsx"))
    .flatMap((file) =>
      formsOf(readFileSync(join(SCREENS, file), "utf8")).flatMap(
        ({ drawn, isDrawnByList, named }) =>
          isDrawnByList
            ? []
            : named
                .filter((field) => !drawn.has(field))
                .map((field) => `${file}: ${field}`)
      )
    );
  expect(silent).toEqual([]);
});
