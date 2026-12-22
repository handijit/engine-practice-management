// A word a screen or a module asks for by a key the engine does not have would be shown as the
// key itself ("owner.gen kararları"): every key written in the sources is looked up here.
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { definePracticeProgram } from "@handijitcom/engine-practice-management";
import { expect, it } from "vitest";

const LIB = resolve(import.meta.dirname, "../../lib");
const ASKED =
  /\b(?:term|lower)\(\s*["'`]([^"'`]+)["'`]|\bterm: "([a-z][A-Za-z.]*)"/g;

it("every word the sources ask for is one the program has", () => {
  const program = definePracticeProgram({
    id: "terms-test",
    name: "Terms Test",
    glyph: "program-frame",
  });
  const asked = readdirSync(LIB, { recursive: true, encoding: "utf8" })
    .filter((name) => /\.tsx?$/.test(name))
    .flatMap((name) => {
      const text = readFileSync(join(LIB, name), "utf8");
      return [...text.matchAll(ASKED)].flatMap((match) => {
        const key = (match[1] ?? match[2]) as string;
        // `${subject}.plural`: a person's and an animal's.
        const keys = key.includes("${")
          ? key.startsWith("${subject") || key.startsWith("${record}")
            ? ["client", "animal", "owner", "institution"].map((word) =>
                key.replace(/\$\{[^}]+\}\)?\}?/, word)
              )
            : []
          : [key];
        return keys
          .filter((each) => program.lookup(each) === undefined)
          .map((each) => `${name}: ${each}`);
      });
    });
  expect(asked).toEqual([]);
});
