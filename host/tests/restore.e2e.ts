// The ways back from a backup in an encrypted program (app-kit 7.6): a damaged file on the same
// computer, a computer without the key, a wrong code, a broken backup. A restore is good only when
// the documents open again, byte for byte.
import {
  copyFileSync,
  readFileSync,
  readdirSync,
  statSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { deflateRawSync } from "node:zlib";

import { qaFolder } from "@handijitcom/qa";
import { expect, test } from "@playwright/test";
import type { ElectronApplication, Page } from "@playwright/test";

import { filesUnder, filesWithPlain } from "./disk";
import { answerDialogs, bridge, click, op, settings } from "./drive";
import { launchHost, passFirstStart, unlock } from "./launch";

const PATIENT = "Zeynep Karadağ";
const PLAIN = ["Karadağ", "karadag", "tahlil", "Hemoglobin"];
const outside = qaFolder("qa-files-");

const crc = (bytes: Buffer): number => {
  let sum = ~0;
  for (const byte of bytes) {
    sum ^= byte;
    for (let bit = 0; bit < 8; bit += 1)
      sum = (sum >>> 1) ^ (sum & 1 ? 0xedb88320 : 0);
  }
  return ~sum >>> 0;
};
/** A small zip: what a Word or an Excel file is to the attachments. */
const zip = (entries: Readonly<Record<string, string>>): Buffer => {
  const locals: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(entries)) {
    const raw = Buffer.from(text);
    const packed = deflateRawSync(raw);
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0);
    common.writeUInt16LE(8, 4);
    common.writeUInt16LE(0x5c21, 8);
    common.writeUInt32LE(crc(raw), 10);
    common.writeUInt32LE(packed.length, 14);
    common.writeUInt32LE(raw.length, 18);
    common.writeUInt16LE(name.length, 22);
    const local = Buffer.concat([
      Buffer.from("PK\u0003\u0004"),
      common,
      Buffer.from(name),
      packed,
    ]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    directory.push(
      Buffer.concat([
        Buffer.from("PK\u0001\u0002"),
        Buffer.from([20, 0]),
        common,
        tail.subarray(0, 14),
        Buffer.from(name),
      ])
    );
    locals.push(local);
    offset += local.length;
  }
  const central = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.write("PK\u0005\u0006", "latin1");
  end.writeUInt16LE(locals.length, 8);
  end.writeUInt16LE(locals.length, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, central, end]);
};

const office = (part: string): Buffer =>
  zip({
    "[Content_Types].xml": "<Types/>",
    "_rels/.rels": "<Relationships/>",
    [part]: "<x>Hemoglobin 12,4</x>",
  });
/** One document of every kind the program takes. */
const DOCUMENTS: Readonly<Record<string, Buffer>> = {
  "tahlil.pdf": Buffer.from(
    "%PDF-1.4\n1 0 obj <</Type /Catalog>> endobj\n% Hemoglobin 12,4\ntrailer <</Root 1 0 R>>\n%%EOF\n"
  ),
  "tahlil-foto.png": Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC",
    "base64"
  ),
  "tahlil-rapor.docx": office("word/document.xml"),
  "tahlil-tablo.xlsx": office("xl/workbook.xml"),
  "tahlil-not.txt": Buffer.from("Hemoglobin 12,4\n"),
  "tahlil-veri.xml": Buffer.from('<?xml version="1.0"?><t>Hemoglobin</t>'),
};

type Kept = { readonly id: string; readonly title: string };
const attachments = async <T>(
  page: Page,
  method: string,
  ...args: unknown[]
): Promise<T> => {
  const answer = await bridge<{ ok: boolean; value: T }>(
    page,
    "attachments:call",
    { method, args }
  );
  expect(answer, `${method}: ${JSON.stringify(answer)}`).toMatchObject({
    ok: true,
  });
  return answer.value;
};

/** The patient is there, and every document opens outside with the bytes it was added with. */
const expectAll = async (
  app: ElectronApplication,
  page: Page,
  patient: string
): Promise<void> => {
  expect(
    (await op<{ name: string }>(page, "party.client:get", patient)).name
  ).toBe(PATIENT);
  await app.evaluate(({ shell }) => {
    const seen: string[] = [];
    (globalThis as unknown as { opened: string[] }).opened = seen;
    shell.openPath = (path: string) => {
      seen.push(path);
      return Promise.resolve("");
    };
  });
  const kept = await attachments<Kept[]>(page, "list", {
    type: "practice.client",
    id: patient,
  });
  expect(kept).toHaveLength(Object.keys(DOCUMENTS).length);
  for (const { id } of kept)
    await attachments(page, "open", { documentId: id });
  const opened = await app.evaluate(
    () => (globalThis as unknown as { opened: string[] }).opened
  );
  const bytes = opened.map((path) => readFileSync(path).toString("base64"));
  expect(bytes.sort()).toEqual(
    Object.values(DOCUMENTS)
      .map((content) => content.toString("base64"))
      .sort()
  );
};

const backupsOf = (folder: string): string[] =>
  filesUnder(folder).filter((path) => path.endsWith(".zip"));
const dataFileOf = (folder: string): string =>
  filesUnder(folder).find((path) => path.endsWith("/veri.db")) as string;
/** The middle of the data file written over: a bad sector, a cut copy. */
const damage = (folder: string): void => {
  const path = dataFileOf(folder);
  const bytes = readFileSync(path);
  bytes.fill(7, Math.floor(bytes.length / 3), Math.floor(bytes.length / 2));
  writeFileSync(path, bytes);
};
/** The beginning of the data file gone, and with it the envelope a recovery code opens. */
const behead = (folder: string): void => {
  const path = dataFileOf(folder);
  const bytes = readFileSync(path);
  bytes.fill(0, 0, 4096);
  writeFileSync(path, bytes);
};
const damagedScreen = (page: Page) =>
  page.getByRole("heading", { name: "Kayıtlarınız açılamadı" });
const today = (page: Page) =>
  page.getByRole("heading", { name: "Bugün" }).first();
const told = (page: Page, text: string | RegExp) =>
  expect(page.getByText(text).filter({ visible: true }).first()).toBeVisible({
    timeout: 20_000,
  });
const codeDialog = (page: Page) =>
  page.getByRole("dialog", { name: "Bu yedeğin kurtarma kodu" });
const typeCode = async (page: Page, code: string): Promise<void> => {
  await codeDialog(page)
    .getByRole("textbox", { name: "Kurtarma kodu" })
    .fill(code);
  await codeDialog(page)
    .getByRole("button", { name: "Yedeği geri yükle" })
    .click();
};
/** Ayarlar > Yedekleme > Dosyadan geri yükle, the file already answered to the dialog. */
const restoreFromSettings = async (page: Page): Promise<void> => {
  await settings(page, "Yedekleme");
  await click(page, "Dosyadan geri yükle");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Yedeği seç" })
    .click();
};
/** "Boş başla" on the damaged data's screen, its warning read and accepted. */
const startOver = async (page: Page): Promise<void> => {
  await click(page, "Boş başla");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Boş başla" })
    .click();
};
/** A close that hangs is a fault: a program waiting for its data must still quit. */
const close = async (app: ElectronApplication): Promise<void> => {
  const ended = app.close().then(() => "closed");
  const late = new Promise((resolve) =>
    setTimeout(() => resolve("still open"), 20_000)
  );
  expect(await Promise.race([ended, late])).toBe("closed");
};

test("an encrypted program comes back from its backups with its documents", async () => {
  test.setTimeout(8 * 60_000);
  let { app, page, folder } = await launchHost();
  const code = await passFirstStart(page, {
    company: "Demir Klinik",
    isSample: false,
  });
  const patient = (
    await op<{ id: string }>(page, "party.client:save", { name: PATIENT })
  ).id;
  for (const [name, content] of Object.entries(DOCUMENTS)) {
    writeFileSync(join(outside, name), content);
    await answerDialogs(app, { open: join(outside, name), save: "" });
    const outcomes = await attachments<{ status: string }[]>(page, "pick", {
      entity: { type: "practice.client", id: patient },
    });
    expect(
      outcomes.map(({ status }) => status),
      `${name}: ${JSON.stringify(outcomes)}`
    ).toEqual(["added"]);
  }

  const carried = join(outside, "yedek.zip");
  await test.step("the close takes a backup", async () => {
    const before = backupsOf(folder);
    await close(app);
    const fresh = backupsOf(folder).filter((path) => !before.includes(path));
    expect(fresh).toHaveLength(1);
    copyFileSync(fresh[0] as string, carried);
    expect(filesWithPlain(folder, PLAIN)).toEqual([]);
  });
  const half = join(outside, "yarim.zip");
  copyFileSync(carried, half);
  truncateSync(half, Math.floor(statSync(half).size / 2));
  const spoiled = join(outside, "bozuk.zip");
  const bytes = readFileSync(carried);
  bytes.fill(
    9,
    Math.floor(bytes.length / 3),
    Math.floor(bytes.length / 3) + 400
  );
  writeFileSync(spoiled, bytes);
  const other = join(outside, "baska.zip");
  writeFileSync(other, office("word/document.xml"));

  await test.step("waiting for the code, the program still quits", async () => {
    ({ app, page } = await launchHost({ folder }));
    await page.getByRole("textbox", { name: "Kurtarma kodu" }).waitFor();
    await close(app);
  });

  await test.step("a damaged file: the last sound backup, from the list", async () => {
    damage(folder);
    ({ app, page } = await launchHost({ folder }));
    await unlock(page, code);
    await damagedScreen(page).waitFor();
    await told(page, "Son sağlam yedekler");
    const back = page.getByRole("button", { name: /^Geri yükle: / }).first();
    await expect(back).toBeVisible({ timeout: 20_000 });
    await page.screenshot({ path: join(outside, "acilamadi.png") });
    await back.click();
    await today(page).waitFor();
    await expectAll(app, page, patient);
    await close(app);
    expect(filesWithPlain(folder, PLAIN)).toEqual([]);
  });

  await test.step("a damaged file: a file from elsewhere, after three that are no backup", async () => {
    damage(folder);
    ({ app, page } = await launchHost({ folder }));
    await unlock(page, code);
    await damagedScreen(page).waitFor();
    for (const wrong of [half, spoiled, other]) {
      await answerDialogs(app, { open: wrong, save: "" });
      await click(page, "Dosyadan geri yükle");
      const alert = page.getByRole("alert").first();
      await expect(alert).not.toContainText("son yedeği geri yükleyin", {
        ignoreCase: true,
        timeout: 20_000,
      });
      test.info().annotations.push({
        type: "said",
        description: `${wrong}: ${await alert.innerText()}`,
      });
      await expect(damagedScreen(page)).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Dosyadan geri yükle" })
      ).toBeEnabled();
    }
    // The program closes while its data is not open, and asks for no backup of it.
    const before = backupsOf(folder).length;
    await close(app);
    expect(backupsOf(folder)).toHaveLength(before);
    ({ app, page } = await launchHost({ folder }));
    await unlock(page, code);
    await damagedScreen(page).waitFor();
    await answerDialogs(app, { open: carried, save: "" });
    await click(page, "Dosyadan geri yükle");
    await today(page).waitFor();
    await expectAll(app, page, patient);
    await close(app);
    expect(filesWithPlain(folder, PLAIN)).toEqual([]);
  });

  await test.step("a computer without the key: a broken file, a wrong code, the right one", async () => {
    ({ app, page, folder } = await launchHost());
    const own = await passFirstStart(page, {
      company: "Yeni Bilgisayar",
      isSample: false,
    });
    await op(page, "staff.skill:save", { name: "Buranın kaydı" });
    const untouched = async (): Promise<void> => {
      expect(
        (await op<{ total: number }>(page, "staff.skill:list", {})).total
      ).toBe(1);
    };
    await answerDialogs(app, { open: spoiled, save: "" });
    await restoreFromSettings(page);
    if (
      await codeDialog(page)
        .waitFor({ timeout: 5000 })
        .then(
          () => true,
          () => false
        )
    ) {
      await typeCode(page, code);
      await expect(codeDialog(page).getByRole("textbox")).toHaveAttribute(
        "aria-invalid",
        "true"
      );
      test.info().annotations.push({
        type: "said",
        description: await codeDialog(page).innerText(),
      });
      await codeDialog(page).getByRole("button", { name: "Vazgeç" }).click();
    }
    await untouched();
    await answerDialogs(app, { open: carried, save: "" });
    await restoreFromSettings(page);
    await codeDialog(page).waitFor();
    for (const wrong of ["", "ABCD", own]) {
      await typeCode(page, wrong);
      await expect(codeDialog(page).getByRole("textbox")).toHaveAttribute(
        "aria-invalid",
        "true"
      );
      test.info().annotations.push({
        type: "said",
        description: await codeDialog(page).innerText(),
      });
    }
    await untouched();
    await typeCode(page, code);
    await told(page, /Yedek geri yüklendi/);
    await expectAll(app, page, patient);
    await close(app);
    expect(filesWithPlain(folder, PLAIN)).toEqual([]);

    // Damaged there too, and brought back from the first computer's file by its code.
    damage(folder);
    ({ app, page } = await launchHost({ folder }));
    await unlock(page, own);
    await damagedScreen(page).waitFor();
    await answerDialogs(app, { open: carried, save: "" });
    await click(page, "Dosyadan geri yükle");
    await codeDialog(page).waitFor();
    await typeCode(page, own);
    await expect(codeDialog(page).getByRole("textbox")).toHaveAttribute(
      "aria-invalid",
      "true"
    );
    await typeCode(page, code);
    await today(page).waitFor();
    await expectAll(app, page, patient);
    await close(app);
    ({ app, page } = await launchHost({ folder }));
    await unlock(page, own);
    await today(page).waitFor();
    await expectAll(app, page, patient);
    await close(app);
    // Nothing opened outside is left behind.
    expect(
      filesUnder(folder).filter((path) => path.includes("acilan-belgeler"))
    ).toEqual([]);
    expect(readdirSync(outside).length).toBeGreaterThan(0);
  });
  for (const { type, description } of test.info().annotations)
    console.log(type, description);
});

test("a data file without its beginning, on a computer without the key, comes back from a backup or starts empty", async () => {
  test.setTimeout(6 * 60_000);
  let { app, page, folder } = await launchHost();
  const code = await passFirstStart(page, {
    company: "Demir Klinik",
    isSample: false,
  });
  const patient = (
    await op<{ id: string }>(page, "party.client:save", { name: PATIENT })
  ).id;
  const expectPatient = async (): Promise<void> => {
    expect(
      (await op<{ name: string }>(page, "party.client:get", patient)).name
    ).toBe(PATIENT);
  };
  const again = async (): Promise<void> => {
    ({ app, page } = await launchHost({ folder }));
  };
  const patients = async (): Promise<number> =>
    (await op<{ total: number }>(page, "party.client:list", {})).total;
  await bridge(page, "backup:create", undefined);
  await bridge(page, "backup:create", undefined);
  await settings(page, "Yedekleme");
  await page.screenshot({ path: join(outside, "ayni-dakika.png") });
  await close(app);
  const carried = join(outside, "tasinan.zip");
  copyFileSync(backupsOf(folder).sort().at(-1) as string, carried);

  await test.step("the listed backup, by the code on paper", async () => {
    behead(folder);
    await again();
    await damagedScreen(page).waitFor();
    await told(page, "Bu bilgisayardaki yedekler");
    await page.screenshot({ path: join(outside, "anahtarsiz.png") });
    await page
      .getByRole("button", { name: /^Geri yükle: / })
      .first()
      .click();
    await codeDialog(page).waitFor();
    await typeCode(page, "ABCD");
    await expect(codeDialog(page).getByRole("textbox")).toHaveAttribute(
      "aria-invalid",
      "true"
    );
    await typeCode(page, code);
    await today(page).waitFor();
    await expectPatient();
    await close(app);
    // The code opens what was restored, at the next start too.
    await again();
    await unlock(page, code);
    await today(page).waitFor();
    await expectPatient();
    await close(app);
  });

  await test.step("a file from elsewhere", async () => {
    writeFileSync(dataFileOf(folder), "");
    await again();
    await damagedScreen(page).waitFor();
    await answerDialogs(app, { open: carried, save: "" });
    await click(page, "Dosyadan geri yükle");
    await codeDialog(page).waitFor();
    await typeCode(page, code);
    await today(page).waitFor();
    await expectPatient();
    await close(app);
  });

  let fresh = "";
  await test.step("empty data: nothing changes until the new code is on paper", async () => {
    behead(folder);
    await again();
    await damagedScreen(page).waitFor();
    await startOver(page);
    await page.getByTestId("recovery-code").filter({ visible: true }).waitFor();
    await close(app);
    await again();
    await damagedScreen(page).waitFor();
    await startOver(page);
    fresh = await passFirstStart(page, {
      company: "Demir Klinik",
      isSample: false,
      isTourOffered: false,
    });
    expect(fresh).not.toBe(code);
    expect(await patients()).toBe(0);
    expect(filesUnder(folder).some((path) => path.includes(".bozuk-"))).toBe(
      true
    );
    // The old backup still opens with the old code.
    await answerDialogs(app, { open: carried, save: "" });
    await restoreFromSettings(page);
    await codeDialog(page).waitFor();
    await typeCode(page, code);
    await told(page, /Yedek geri yüklendi/);
    await expectPatient();
    await close(app);
  });

  await test.step("empty data where the key is there", async () => {
    damage(folder);
    await again();
    await unlock(page, fresh);
    await damagedScreen(page).waitFor();
    await startOver(page);
    await page.getByRole("textbox", { name: /Kurum adı/ }).waitFor();
    expect(await patients()).toBe(0);
    await close(app);
    await again();
    await unlock(page, fresh);
    await page.getByRole("textbox", { name: /Kurum adı/ }).waitFor();
    await close(app);
    expect(filesWithPlain(folder, PLAIN)).toEqual([]);
  });
  console.log("screens", outside);
});
