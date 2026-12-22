// S22 on the real program: the process killed while it writes, its journal cut in the middle of
// the last line, the file opened again with the printed code, and no plain word on the disk: the
// data, the journal, the documents with their thumbnails, the backup, the logs, the page's cache.
import { mkdtempSync, statSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { filesUnder, filesWithPlain } from "./disk";
import { answerDialogs, bridge, op } from "./drive";
import { launchHost, passFirstStart, unlock } from "./launch";

const NAME = "Zeynep Karadağ";
/** The name as written and as the search folds it, an allergy, a document's name and content. */
const PLAIN = [
  "Karadağ",
  "karadag",
  "Penisilin",
  "penisilin",
  "tahlil-sonucu",
  "Hemoglobin",
];
const PDF = `%PDF-1.4\n1 0 obj <</Type /Catalog>> endobj\n% ${NAME} Hemoglobin 12,4\ntrailer <</Root 1 0 R>>\n%%EOF\n`;
/** One red pixel: a photo with a thumbnail. */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC",
  "base64"
);

type Hit = { readonly id: string; readonly title: string };
const search = (page: Page, text: string): Promise<Hit[]> =>
  op<Hit[]>(page, "shell.search", { text });

test("S22: the encrypted file survives a kill and holds no plain word", async () => {
  const { app, page, folder } = await launchHost();
  const code = await passFirstStart(page, {
    company: "Demir Klinik",
    isSample: false,
  });
  const patient = await op<{ id: string }>(page, "party.client:save", {
    name: NAME,
    phone: "+905321000001",
    alert_note: "Penisilin alerjisi",
  });
  // The documents come from a folder outside the program's own.
  const outside = mkdtempSync(join(tmpdir(), "qa-files-"));
  for (const [file, bytes] of [
    ["tahlil-sonucu.pdf", PDF],
    ["tahlil-sonucu.png", PNG],
  ] as const) {
    writeFileSync(join(outside, file), bytes);
    await answerDialogs(app, { open: join(outside, file), save: "" });
    const picked = await bridge<{ ok: boolean }>(page, "attachments:call", {
      method: "pick",
      args: [{ entity: { type: "practice.client", id: patient.id } }],
    });
    expect(picked, JSON.stringify(picked)).toMatchObject({ ok: true });
  }
  // The looking itself works: the same files are found where they came from.
  expect(filesWithPlain(outside, PLAIN)).toHaveLength(2);
  await bridge(page, "backup:create");
  const backups = await bridge<unknown[]>(page, "backup:list");
  expect(backups.length).toBeGreaterThan(0);
  // The backup lies in the folder that is looked through.
  expect(filesUnder(folder).some((path) => path.endsWith("_elle.zip"))).toBe(
    true
  );
  expect(filesWithPlain(folder, PLAIN)).toEqual([]);
  for (let at = 0; at < 40; at += 1)
    await op(page, "party.client:save", { name: `Hasta ${String(at)}` });
  const found = await search(page, "karadağ");
  expect(found).toHaveLength(1);
  const total = (await op<{ total: number }>(page, "party.client:list", {}))
    .total;

  // Killed while it writes: the answers that came are the ones that must be there.
  let answered = 0;
  const writing = (async () => {
    for (let at = 0; at < 500; at += 1) {
      await op(page, "party.client:save", { name: `Sonradan ${String(at)}` });
      answered += 1;
    }
  })().catch(() => undefined);
  await expect.poll(() => answered).toBeGreaterThan(20);
  app.process().kill("SIGKILL");
  await writing;
  expect(filesWithPlain(folder, PLAIN)).toEqual([]);

  const journal = filesUnder(folder).find((path) =>
    path.endsWith("veri.db-gunluk")
  ) as string;
  truncateSync(journal, statSync(journal).size - 5);

  const again = await launchHost({ folder });
  await unlock(again.page, code);
  await again.page.getByRole("heading", { name: "Bugün" }).first().waitFor();
  const after = await op<{ total: number }>(
    again.page,
    "party.client:list",
    {}
  );
  // The cut line was the last write; the one before it had been answered.
  expect(after.total).toBeGreaterThanOrEqual(total + answered - 1);
  expect(await search(again.page, "karadağ")).toEqual(found);
  const kept = await bridge<{ ok: boolean; value: unknown[] }>(
    again.page,
    "attachments:call",
    {
      method: "list",
      args: [{ type: "practice.client", id: patient.id }],
    }
  );
  expect(kept.value).toHaveLength(2);
  await again.app.close();
  expect(filesWithPlain(folder, PLAIN)).toEqual([]);
});
