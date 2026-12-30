// The practice's daily tasks (ux/practice-management.md section 3) as clicks.
import { addDays, addMonths, getIsoWeekday, today } from "@handijitcom/date";
import type { QaPage } from "@handijitcom/qa";
import type { Page } from "@playwright/test";

import { click, leaveTo, tab } from "./drive";

const asPage = (page: QaPage): Page => page as unknown as Page;
const dialog = (page: Page) => page.getByRole("dialog").last();
/** A name or a phone that suggests who is registered is a combobox. */
const field = (page: Page, name: string | RegExp) =>
  page
    .getByRole("textbox", { name })
    .or(page.getByRole("combobox", { name }))
    .first();
/** Searches a record in the open dialog and takes the first one found. */
const pick = async (page: Page, name: string, text: string) => {
  const box = dialog(page).getByRole("combobox", { name }).first();
  await box.click();
  await page.keyboard.type(text);
  await page.getByRole("option", { name: text }).first().click();
};
/** Opens the first charge by its amount: the names beside it open their own records. */
const openCharge = (page: Page): Promise<void> =>
  page.getByRole("cell", { name: /TL/u }).first().click();
/** The first hour offered. */
const hour = (page: Page) =>
  dialog(page)
    .getByRole("button", { name: /\d{2}:\d{2}/u })
    .or(dialog(page).getByRole("radio", { name: /\d{2}:\d{2}/u }))
    .first()
    .click();
const task = (
  name: string,
  start: string,
  clicks: number,
  run: (page: Page) => Promise<void>,
  text: string
) => ({
  name,
  start,
  budget: { clicks },
  run: (page: QaPage) => run(asPage(page)),
  end: { text },
});
const screen = (name: string, item: string, listTab?: RegExp) => ({
  name,
  open: async (page: QaPage): Promise<void> => {
    // The task before may have left something half written (the day-end count): it is dropped.
    await leaveTo(asPage(page), item);
    if (listTab !== undefined) await tab(asPage(page), listTab);
  },
});

const DAILY_SCREENS = [
  screen("Danışanlar", "Danışanlar"),
  screen("Takvim", "Takvim"),
  screen("Takip", "Takip"),
  screen("Kabul", "Kabul"),
  screen("Ödenmemiş", "Tahsilat ve kasa", /^Ödenmemiş/),
  screen("Kasa", "Tahsilat ve kasa", /^Kasa/),
];

const DAILY_TASKS = [
  task(
    "G1 Yeni danışan ve ilk randevu",
    "Danışanlar",
    7,
    async (page) => {
      await click(page, "Yeni danışan");
      await field(page, /^Ad/).fill("Zeynep Karadağ");
      await field(page, "Telefon").fill("0532 100 00 01");
      await page
        .getByRole("checkbox", { name: "Aydınlatma metni verildi" })
        .click();
      await click(page, "Dosyayı aç");
      await click(page, "Randevu ver");
      await hour(page);
      await click(page, "Randevuyu kaydet");
    },
    "Randevu verildi"
  ),
  task(
    "G2 Geleni gör, ölç, kapat, kontrolünü yaz",
    "Takvim",
    7,
    async (page) => {
      await page
        .getByRole("main")
        .getByRole("button", { name: /Deniz Arslan/u })
        .first()
        .click();
      await click(page, "Görüşme aç");
      await tab(page, /^Formlar ve ölçümler/);
      await click(page, "Ölçüm gir");
      await dialog(page).getByRole("textbox", { name: /Kilo/u }).fill("72");
      await dialog(page).getByRole("button", { name: "Kaydet" }).click();
      await dialog(page).waitFor({ state: "hidden" });
      await click(page, "Bitir");
      await dialog(page)
        .getByLabel("Sonraki kontrol")
        .fill(addMonths(today(), 3));
      await dialog(page).getByRole("button", { name: "Bitir" }).click();
    },
    "Kapandı"
  ),
  task(
    "G3 Ücreti tahsil et, makbuz bas",
    "Ödenmemiş",
    4,
    async (page) => {
      await openCharge(page);
      await click(page, "Tahsil et");
      await dialog(page)
        .getByRole("button", { name: "Tahsil et" })
        .last()
        .click();
      await click(page, "Makbuzu yazdır");
    },
    "Tahsilat makbuzu"
  ),
  task(
    "G4 Randevuyu başka güne taşı",
    "Takvim",
    3,
    async (page) => {
      await page.getByRole("radio", { name: "Hafta" }).click();
      // From Friday on the day after is no working day: the visit of three days on is moved.
      const weekday = getIsoWeekday(today());
      const isWeekOver = weekday >= 5;
      if (isWeekOver) await click(page, "Sonraki");
      // The week is drawn when its Sunday is: a box measured before is another view's.
      const sunday = addDays(today(), (isWeekOver ? 14 : 7) - weekday);
      await page
        .getByRole("main")
        .getByText(new RegExp(`^Paz ${Number(sunday.slice(8))}$`, "u"))
        .first()
        .waitFor();
      const event = page
        .getByRole("main")
        .getByRole("button", { name: /Ayşe Yılmaz/u })
        .first();
      const box = await event.boundingBox();
      if (box === null) throw new Error("no appointment to move");
      const [x, y] = [box.x + box.width / 2, box.y + 8];
      await page.mouse.move(x, y);
      await page.mouse.down();
      // The column of the day after, a little at a time as a hand does it.
      await page.mouse.move(x + box.width, y, { steps: 8 });
      await page.mouse.up();
      // The board hands a move on once the appointment rests in its place.
      await page
        .getByText(/Randevu taşındı/u)
        .filter({ visible: true })
        .first()
        .waitFor();
    },
    "taşındı"
  ),
  task(
    "G5 Aranan danışana randevu ver",
    "Takip",
    5,
    async (page) => {
      await click(page, /^Diğer işlemler, /u);
      await page.getByRole("menuitem", { name: "Randevu ver" }).click();
      await hour(page);
      await click(page, "Randevuyu kaydet");
    },
    "Randevu verildi"
  ),
  task(
    "G6 Gün sonu",
    "Kasa",
    3,
    async (page) => {
      await click(page, "Gün sonu yap");
      await page.getByRole("main").getByRole("textbox").first().fill("1000");
    },
    "Fark"
  ),
  task(
    "G7 Geçmişi ve borcu bul",
    "Takvim",
    3,
    async (page) => {
      await page
        .getByPlaceholder(/dosya no ara/u)
        .filter({ visible: true })
        .first()
        .click();
      await page.keyboard.type("Ayşe Yıl");
      await page
        .getByRole("option", { name: /Ayşe Yılmaz/u })
        .first()
        .click();
      // What is owed now stands on the file's first page.
      await page
        .getByText("Güncel borç")
        .filter({ visible: true })
        .first()
        .waitFor();
      await tab(page, /^Görüşmeler/);
    },
    "Kapandı"
  ),
  task(
    "G8 Yarınki randevuyu hatırlat",
    "Takvim",
    3,
    async (page) => {
      await click(page, /^Hatırlat/u);
      await click(page, /Mesaj yaz/u);
    },
    "WhatsApp"
  ),
  task(
    "G9 Fatura kes, e-Fatura dosyasını kaydet",
    "Ödenmemiş",
    5,
    async (page) => {
      await openCharge(page);
      await click(page, "Fatura hazırla");
      await dialog(page)
        .getByRole("button", { name: "Taslağı hazırla" })
        .last()
        .click();
      await click(page, "Faturayı kes");
    },
    "Kesildi"
  ),
  task(
    "H1 Randevusuz geleni kabul et, sıra fişi bas",
    "Kabul",
    5,
    async (page) => {
      await click(page, "Danışan kabul et");
      await pick(page, "Danışan", "Deniz Arslan");
      await click(page, "Kabul et");
      await click(page, "Fişi yazdır");
    },
    "Sıra"
  ),
];

export { DAILY_SCREENS, DAILY_TASKS };
