// The first slice's work, done as a user does it: by clicks, in the built host. The words a
// patient brings are looked for in every file of the user folder afterwards, and not found.
import { copyFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { qaFolder } from "@handijitcom/qa";
import { expect, test } from "@playwright/test";
import type { ElectronApplication, Page } from "@playwright/test";

import { filesUnder, filesWithPlain } from "./disk";
import {
  answerDialogs,
  bridge,
  click,
  menu,
  more,
  op,
  openRow,
  settings,
  tab,
} from "./drive";
import { launchHost, passFirstStart, unlock } from "./launch";

/** One red pixel: a photo with a thumbnail. */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC",
  "base64"
);
const PLAIN = [
  "Karadağ",
  "karadag",
  "Penisilin",
  "penisilin",
  "Migren",
  "migren",
  "kan-tahlili",
  "Topçuoğlu",
  "topcuoglu",
];

/** A name or a phone that suggests who is registered is a combobox. */
const field = (page: Page, name: string | RegExp) =>
  page
    .getByRole("textbox", { name })
    .or(page.getByRole("combobox", { name }))
    .first();
/** The same in the open dialog: the page behind it has fields of like names. */
const asked = (page: Page, name: string | RegExp) =>
  dialogOf(page).getByRole("textbox", { name }).first();
const dialogOf = (page: Page) => page.getByRole("dialog").last();
/** Picks an option of a select or a searched choice. */
const choose = async (page: Page, name: string, option: string | RegExp) => {
  await dialogOf(page).getByRole("combobox", { name }).first().click();
  await page.getByRole("option", { name: option }).first().click();
};
/** A choice of the page: an open page's tab may be called the same, and is a button. */
const chip = (page: Page, name: string) =>
  page.getByRole("radio", { name, exact: true }).first();
const told = (page: Page, text: string | RegExp) =>
  expect(page.getByText(text).filter({ visible: true }).first()).toBeVisible();

const openFile = async (page: Page, name: RegExp) => {
  await menu(page, "Danışanlar");
  await tab(page, /^Tümü/);
  await openRow(page, name);
};
const outside = qaFolder("qa-files-");
const outsideFile = (name: string, content: Buffer | string): string => {
  const path = join(outside, name);
  writeFileSync(path, content);
  return path;
};
const total = async (page: Page, channel: string): Promise<number> =>
  (await op<{ total: number }>(page, `${channel}:list`, {})).total;

test("a clinic's first day, a destruction, a backup and another computer", async () => {
  test.setTimeout(8 * 60_000);
  let app: ElectronApplication;
  let page: Page;
  const first = await launchHost();
  ({ app, page } = first);
  const { folder } = first;
  const code = await passFirstStart(page, {
    company: "Demir Klinik",
    isSample: false,
  });

  await test.step("the ready notice is completed and published", async () => {
    await menu(page, "KVKK");
    await tab(page, /^Metinler/);
    await click(page, "Tamamla ve yayınla");
    await dialogOf(page).getByRole("button", { name: "Yayınla" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(await total(page, "consent.notice")).toBe(1);
    await click(page, "Yeni metin");
    await asked(page, "Konu").fill("Mesajla hatırlatma");
    await dialogOf(page)
      .getByRole("textbox", { name: "Metin" })
      .fill("{kurum} randevumu mesajla hatırlatabilir.");
    await dialogOf(page).getByRole("button", { name: "Yayınla" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  await test.step("a new patient on one screen, with the notice", async () => {
    await menu(page, "Danışanlar");
    await click(page, "Yeni danışan");
    await field(page, /^Ad/).fill("Zeynep Karadağ");
    await field(page, "Telefon").fill("0532 100 00 01");
    await page.getByText("Diğer bilgiler").filter({ visible: true }).click();
    await field(page, "Uyarı notu").fill("Penisilin alerjisi");
    await click(page, "Dosyayı aç");
    await told(page, "Penisilin alerjisi");
  });

  await test.step("a document is added from the tab", async () => {
    await answerDialogs(app, {
      open: outsideFile("kan-tahlili.png", PNG),
      save: "",
    });
    await tab(page, /^Belgeler/);
    await click(page, "Dosya ekle");
    await told(page, /kan-tahlili/);
  });

  await test.step("a consent is given, then withdrawn; both decisions stay", async () => {
    await tab(page, /^Rıza/);
    const topic = page.getByRole("row", { name: /Mesajla hatırlatma/ }).first();
    await topic.getByRole("button", { name: "Kararı yaz" }).click();
    // A decision is never assumed: nothing is chosen, and nothing is saved until it is.
    await dialogOf(page).getByRole("button", { name: "Kararı kaydet" }).click();
    await told(page, "Rıza verildi mi, verilmedi mi, seçin.");
    await dialogOf(page).getByRole("radio", { name: "Rıza verdi" }).click();
    await dialogOf(page).getByRole("button", { name: "Kararı kaydet" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await topic.getByRole("button", { name: "Geri çek" }).click();
    await dialogOf(page).getByRole("button", { name: "Geri çek" }).click();
    await told(page, "Rıza geri çekildi.");
    const { rows } = await op<{ rows: { state: string }[] }>(
      page,
      "consent.record:list",
      {}
    );
    expect(rows.map(({ state }) => state)).toEqual(
      expect.arrayContaining(["withdrawn", "given"])
    );
  });

  await test.step("a form is made, published, filled and completed", async () => {
    await menu(page, "Formlar ve ölçümler");
    await click(page, "Yeni form şablonu");
    await asked(page, "Formun adı").fill("Başvuru formu");
    await click(page, "Şablonu aç");
    await click(page, "Soru ekle");
    await asked(page, "Soru").fill("Yakınma");
    await dialogOf(page).getByRole("button", { name: "Kaydet" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await click(page, "Soru ekle");
    await asked(page, "Soru").fill("Ağrı");
    await choose(page, "Yanıt türü", "Puan ölçeği");
    await dialogOf(page).getByRole("button", { name: "Kaydet" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await click(page, "Yayınla");
    await dialogOf(page).getByRole("button", { name: "Yayınla" }).click();
    await told(page, "Form yayınlandı.");

    await openFile(page, /Karadağ/);
    await more(page, "Form doldur");
    await choose(page, "Form", "Başvuru formu");
    await click(page, "Formu aç");
    await field(page, "Yakınma").fill("Migren");
    // Written meanwhile from elsewhere: the page says so and writes over nothing.
    const { rows } = await op<{ rows: { id: string }[] }>(
      page,
      "forms.response.open",
      { limit: 5 }
    );
    const id = rows[0]?.id;
    const { response } = await op<{
      response: {
        version: number;
        revision: { fields: { code: string }[] };
      };
    }>(page, "forms.response.get", { id });
    await op(page, "forms.response.answer", {
      id,
      version: response.version,
      values: { [response.revision.fields[0]?.code ?? ""]: "Baş dönmesi" },
    });
    await click(page, "Yarım kaydet");
    await told(page, /siz düzenlerken başka bir yerde değiştirildi/);
    await page.screenshot({
      path: join(test.info().outputDir, "form-conflict.png"),
    });
    await expect(field(page, "Yakınma")).toHaveValue("Migren");
    // What stands is read again once the page's tab is closed, which asks about what was typed.
    await page
      .locator(".hd-tab-strip__tab[data-shown] .hd-tab-strip__close")
      .click();
    await page.getByRole("button", { name: /^Sil ve/ }).click();
    await openFile(page, /Karadağ/);
    await tab(page, /^Formlar/);
    await openRow(page, /Başvuru formu/);
    await expect(field(page, "Yakınma")).toHaveValue("Baş dönmesi");
    await field(page, "Yakınma").fill("Migren");
    await click(page, "Tamamla");
    await told(page, "Form tamamlandı.");
    await told(page, "Migren");
  });

  await test.step("a measurement of the clinic's own is written and read back", async () => {
    await menu(page, "Formlar ve ölçümler");
    await tab(page, /^Ölçüm tipleri/);
    await click(page, "Yeni ölçüm tipi");
    await asked(page, "Ad").fill("Nabız");
    await asked(page, "Kod").fill("nabiz");
    await asked(page, "Referans üst sınırı").fill("100");
    await dialogOf(page).getByRole("button", { name: "Kaydet" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await openFile(page, /Karadağ/);
    await more(page, "Ölçüm gir");
    // Today's date is already there: typing begins with the first value.
    await expect(
      dialogOf(page).locator('input:not([type="date"])').first()
    ).toBeFocused();
    await asked(page, "Nabız").fill("130");
    await dialogOf(page).getByRole("button", { name: "Kaydet" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await tab(page, /^Formlar/);
    await told(page, /130/);
  });

  await test.step("a list is imported and taken back", async () => {
    const before = await total(page, "party.client");
    await answerDialogs(app, {
      open: outsideFile(
        "hastalar.csv",
        "Ad Soyad;Telefon\nHasan Topçuoğlu;05321000011\nMerve Topçuoğlu;05321000012\n"
      ),
      save: "",
    });
    await settings(page, "İçe ve dışa aktarma");
    await click(page, "İçe aktarmayı başlat");
    await chip(page, "Danışanlar").click();
    await click(page, "Dosya seç");
    for (let step = 0; step < 4; step += 1) {
      const commit = page.getByRole("button", { name: /^İçe aktar$/ });
      const go = page.getByRole("button", { name: /^(İleri|Denetle)$/ });
      await expect(commit.or(go).first()).toBeEnabled();
      if (await commit.isVisible()) {
        await commit.click();
        break;
      }
      await go.first().click();
    }
    await expect.poll(() => total(page, "party.client")).toBe(before + 2);
    // Taken back while the list that shows them is open: they leave it by themselves.
    await menu(page, "Danışanlar");
    await tab(page, /^Tümü/);
    await expect(
      page.getByText("Hasan Topçuoğlu").filter({ visible: true })
    ).toBeVisible();
    await click(page, "Geri al");
    await expect(
      page.getByText("Topçuoğlu").filter({ visible: true })
    ).toHaveCount(0);
    await expect.poll(() => total(page, "party.client")).toBe(before);
  });

  await test.step("nothing of it is plain on the disk", () => {
    expect(filesWithPlain(folder, PLAIN)).toEqual([]);
  });

  await bridge(page, "backup:create");
  const backup = filesUnder(folder).find((path) =>
    path.endsWith("_elle.zip")
  ) as string;
  const carried = join(outside, "yedek.zip");
  copyFileSync(backup, carried);
  // Written after the backup: it is gone once the backup is back.
  await op(page, "staff.skill:save", { name: "Sonradan" });

  await test.step("the patient is destroyed on their request", async () => {
    const files = filesUnder(folder).filter((path) =>
      path.includes("/attachments/")
    );
    expect(files.length).toBeGreaterThan(0);
    await openFile(page, /Karadağ/);
    await more(page, "Kişisel veriyi imha et");
    await chip(page, "Sil").click();
    await dialogOf(page)
      .getByRole("checkbox", { name: "Geri alınamayacağını biliyorum" })
      .check();
    await dialogOf(page).getByRole("button", { name: "İmha et" }).click();
    await told(page, "Tamamlandı");
    expect(await total(page, "party.client")).toBe(0);
    // The page asks for the purge once the run is over: the files go with their rows.
    await expect
      .poll(() => files.filter((path) => filesUnder(folder).includes(path)))
      .toEqual([]);
  });

  await test.step("the older backup restored here: the destruction is done again", async () => {
    await answerDialogs(app, { open: backup, save: "" });
    await settings(page, "Yedekleme");
    await click(page, "Dosyadan geri yükle");
    await dialogOf(page).getByRole("button", { name: "Yedeği seç" }).click();
    await expect
      .poll(() => total(page, "staff.skill").catch(() => -1), {
        timeout: 30_000,
      })
      .toBe(0);
    await expect
      .poll(() => total(page, "party.client"), { timeout: 30_000 })
      .toBe(0);
  });
  await app.close();
  expect(filesWithPlain(folder, PLAIN)).toEqual([]);

  await test.step("the backup opens on another computer with the printed code", async () => {
    const second = await launchHost();
    ({ app, page } = second);
    const own = await passFirstStart(page, {
      company: "Yeni Bilgisayar",
      isSample: false,
    });
    expect(own).not.toBe(code);
    await answerDialogs(app, { open: carried, save: "" });
    await settings(page, "Yedekleme");
    await click(page, "Dosyadan geri yükle");
    await dialogOf(page).getByRole("button", { name: "Yedeği seç" }).click();
    await asked(page, "Kurtarma kodu").fill(code);
    await dialogOf(page)
      .getByRole("button")
      .filter({ hasText: /geri yükle|aç/i })
      .last()
      .click();
    await expect
      .poll(() => total(page, "party.client").catch(() => -1), {
        timeout: 30_000,
      })
      .toBe(1);
    await openFile(page, /Karadağ/);
    await told(page, "Penisilin alerjisi");
    await tab(page, /^Belgeler/);
    await told(page, /kan-tahlili/);
    await app.close();
    expect(filesWithPlain(second.folder, PLAIN)).toEqual([]);

    // Started again there: its own code opens it now.
    ({ app, page } = await launchHost({ folder: second.folder }));
    await unlock(page, own);
    await openFile(page, /Karadağ/);
    await app.close();
  });
});

test("a file offered as the same person is only chosen; the merge waits for its button", async () => {
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Klinik", isSample: false });
  for (const name of ["Zeynep Karadağ", "Zeynep Karadag", "Z. Karadağ"])
    await op(page, "party.client:save", { name, phone: "0532 100 00 01" });
  await openFile(page, /Zeynep Karadağ/);
  await more(page, "Aynı kaydı birleştir");
  const use = (name: string) =>
    dialogOf(page).getByRole("button", { name: `Bunu kullan: ${name}` });
  // The second press found a file already chosen: it once sent the form, and merged.
  await use("Zeynep Karadag").click();
  await use("Z. Karadağ").click();
  await expect(dialogOf(page).getByRole("combobox").first()).toHaveValue(
    /Z\. Karadağ/
  );
  await expect(
    dialogOf(page).getByRole("button", { name: "Birleştir" })
  ).toBeEnabled();
  expect(await total(page, "party.client")).toBe(3);
  await dialogOf(page).getByRole("button", { name: "Birleştir" }).click();
  await told(page, "İki dosya birleştirildi.");
  expect(await total(page, "party.client")).toBe(2);
  await app.close();
});

test("a vet's file: a new animal with its owner, and its card", async () => {
  const { app, page, folder } = await launchHost({ kind: "animals" });
  await passFirstStart(page, { company: "Demir Veteriner", isSample: false });
  await menu(page, "Hayvanlar");
  await click(page, "Yeni hayvan");
  await field(page, /^Ad/).fill("Oya Topçuoğlu");
  await field(page, "Telefon").fill("0532 100 00 21");
  await page.getByRole("textbox", { name: /^Ad\b/ }).first().fill("Zeytin");
  await click(page, "Dosyayı aç");
  await told(page, /Oya Topçuoğlu/);
  await menu(page, "Hayvanlar");
  await tab(page, /^Sahipler/);
  await openRow(page, /Topçuoğlu/);
  await openRow(page, /Zeytin/);
  await expect(page.getByRole("heading", { name: "Zeytin" })).toBeVisible();
  await app.close();
  expect(filesWithPlain(folder, ["Topçuoğlu", "topcuoglu"])).toEqual([]);
});
