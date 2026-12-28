// A paper that is out keeps its look (ORTAK section 15): through a newer theme, a backup and a restore.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, it, onTestFinished } from "vitest";

import { openPractice, tl } from "../support/practice";
import type { Practice } from "../support/practice";

const font = '@font-face{font-family:x;src:url("data:font/woff2;base64,AAAA")}';
const OLD = `${font}.hd-doc{color:red}`;
const NEW = `${font}.hd-doc{color:blue}`;

const folder = (): string => {
  const path = mkdtempSync(join(tmpdir(), "looks-"));
  onTestFinished(() => rmSync(path, { recursive: true, force: true }));
  return path;
};
const receiptOf = (clinic: Practice): string => {
  const { accountId } = clinic.file(clinic.client("Zeynep Karadağ").id);
  return clinic.call<{ id: string }>("billing.collect", {
    account: accountId,
    amount: tl(400),
    method: "cash",
    accept: ["over_debt"],
  }).id;
};
const page = (clinic: Practice, record: string): string =>
  clinic.call<{ html: string }>("outputs.render", { output: "receipt", record })
    .html;

it("goes with the backup, and comes back under another version's theme", () => {
  const copy = join(folder(), "veri.db");
  const old = openPractice({ stylesheet: OLD });
  const receipt = receiptOf(old);
  const paper = page(old, receipt);
  expect(paper).toContain(OLD);
  old.request({ type: "copy-to", path: copy });

  // An emptied program of the next version: nothing of the old file is in it.
  const next = openPractice({ stylesheet: NEW });
  next.request({ type: "replace-with", path: copy, keepPrevious: false });
  expect(page(next, receipt)).toBe(paper);
  expect(page(next, receiptOf(next))).toContain(NEW);
});

it("of 1.0.0 is that version's theme and pages, over the program's fonts", () => {
  const clinic = openPractice({ stylesheet: NEW });
  const receipt = receiptOf(clinic);
  // As 1.0.0 left it: the paper kept, its look not.
  clinic
    .engine()
    .data.db.exec(
      "UPDATE doctemplate_print SET look_hash = NULL; DELETE FROM doctemplate_look"
    );
  clinic.restart();
  const paper = page(clinic, receipt);
  expect(paper).toContain(font);
  expect(paper).not.toContain("color:blue");
  // 1.6.2 gave the last line no room at the right, and stood no line off the boxes.
  expect(paper).toContain("min-width: 50mm");
  expect(paper).not.toContain("margin-right:0.3mm");
});
