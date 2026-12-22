// The practice's daily tasks (ux/practice-management.md section 3), done by clicks and counted:
// each stays in its budget. The report goes to host/qa-report/tasks.
import { join } from "node:path";

import {
  assertQaPassed,
  defineQa,
  electronHooks,
  runQa,
} from "@handijitcom/qa";
import type { QaPage } from "@handijitcom/qa";
import { test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { PROGRAM } from "../program";
import { answerDialogs, click, menu, openRow, tab } from "./drive";
import { launchHost, passFirstStart } from "./launch";

const asPage = (page: QaPage): Page => page as unknown as Page;
const dialog = (page: Page) => page.getByRole("dialog").last();
const field = (page: Page, name: string | RegExp) =>
  page.getByRole("textbox", { name }).first();
const next = (page: Page) => click(page, "İleri");
/** Searches a record in the open dialog and takes the first one found. */
const pick = async (page: Page, name: string, text: string) => {
  const box = dialog(page).getByRole("combobox", { name }).first();
  await box.click();
  await page.keyboard.type(text);
  await page.getByRole("option", { name: text }).first().click();
};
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
    await menu(asPage(page), item);
    if (listTab !== undefined) await tab(asPage(page), listTab);
  },
});

test("the daily tasks stay in their click budgets", async () => {
  test.setTimeout(20 * 60_000);
  const { app, page, folder } = await launchHost();
  await passFirstStart(page, { company: "Demir Klinik", isSample: true });
  await answerDialogs(app, { open: "", save: join(folder, "fatura.xml") });
  const report = await runQa(
    page,
    defineQa({
      app: { name: PROGRAM.name, surface: "desktop", ...electronHooks(app) },
      routes: [
        screen("Danışanlar", "Danışanlar"),
        screen("Takvim", "Takvim"),
        screen("Takip", "Takip"),
        screen("Kabul", "Kabul"),
        screen("Ödenmemiş", "Tahsilat ve kasa", /^Ödenmemiş/),
        screen("Kasa", "Tahsilat ve kasa", /^Kasa/),
      ],
      viewports: [{ width: 1280, height: 800 }],
      themes: ["light"],
      tasks: [
        task(
          "G1 Yeni danışan ve ilk randevu",
          "Danışanlar",
          10,
          async (page) => {
            await click(page, "Yeni danışan");
            await field(page, /^Ad/).fill("Zeynep Karadağ");
            await next(page);
            await field(page, "Telefon").fill("0532 100 00 01");
            await next(page);
            await next(page);
            await click(page, "Dosyayı aç");
            await click(page, "Randevu ver");
            await pick(page, "Hizmet", "Görüşme");
            await hour(page);
            await click(page, "Randevuyu kaydet");
          },
          "Randevu verildi"
        ),
        task(
          "G3 Ücreti tahsil et, makbuz bas",
          "Ödenmemiş",
          4,
          async (page) => {
            await openRow(page, /TL/);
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
          "G4 Randevuyu başka saate taşı",
          "Takvim",
          4,
          async (page) => {
            await page
              .getByRole("main")
              .getByRole("button", { name: /\d{2}:\d{2}.*Planlandı/u })
              .first()
              .click();
            await click(page, "Taşı ya da değiştir");
            await hour(page);
            await click(page, "Randevuyu kaydet");
          },
          "Randevu değişti"
        ),
        task(
          "G5 Aranan danışana randevu ver",
          "Takip",
          6,
          async (page) => {
            await click(page, /^Diğer işlemler, /u);
            await page.getByRole("menuitem", { name: "Randevu ver" }).click();
            await pick(page, "Hizmet", "Görüşme");
            await hour(page);
            await click(page, "Randevuyu kaydet");
          },
          "Randevu verildi"
        ),
        task(
          "G6 Gün sonu",
          "Kasa",
          4,
          async (page) => {
            await click(page, "Gün sonu yap");
            await page
              .getByRole("main")
              .getByRole("textbox")
              .first()
              .fill("1000");
            await next(page);
          },
          "Fark"
        ),
        task(
          "G7 Geçmişi ve borcu bul",
          "Takvim",
          3,
          async (page) => {
            await page
              .getByRole("searchbox")
              .or(page.getByRole("combobox", { name: /dosya no ara/u }))
              .first()
              .fill("Ayşe Yıl");
            await page
              .getByRole("option", { name: /Ayşe Yılmaz/ })
              .first()
              .click();
            await tab(page, /^Görüşmeler/);
            await tab(page, /^Hesap/);
          },
          "Kalan"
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
            await openRow(page, /TL/);
            await click(page, "Fatura hazırla");
            await dialog(page)
              .getByRole("button", { name: /fatura/iu })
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
            await click(page, /fişi yazdır/u);
          },
          "Sıra"
        ),
      ],
    }),
    {
      out: join(import.meta.dirname, "../qa-report/tasks"),
      checks: ["tasks"],
    }
  );
  await app.close();
  assertQaPassed(report);
});
