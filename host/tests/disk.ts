// What stands on the disk of a host run: every file of its user folder, looked into as bytes.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

export const filesUnder = (folder: string): string[] =>
  readdirSync(folder, { recursive: true, encoding: "utf8" })
    .map((name) => join(folder, name))
    .filter((path) => existsSync(path) && statSync(path).isFile());

/** The files that hold one of the words as plain text, or in their own name. */
export const filesWithPlain = (
  folder: string,
  words: readonly string[]
): string[] => {
  const needles = words.flatMap((word) => [
    Buffer.from(word, "utf8"),
    Buffer.from(word, "utf16le"),
  ]);
  return filesUnder(folder).filter((path) => {
    const bytes = readFileSync(path);
    return (
      words.some((word) => path.slice(folder.length).includes(word)) ||
      needles.some((needle) => bytes.includes(needle))
    );
  });
};
