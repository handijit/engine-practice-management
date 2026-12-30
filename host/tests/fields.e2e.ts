// What a record keeps is written in its window and read back in it: a field no dialog drew was
// found only by looking. Every value is typed, saved, and read again from a dialog opened anew.
import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

import { click, menu, more, openRow, tab } from "./drive";
import { launchHost, passFirstStart } from "./launch";
import { expectWhole } from "./lines";

const dialog = (page: Page): Locator => page.getByRole("dialog").last();
const field = (page: Page, label: string | RegExp): Locator =>
  dialog(page).getByLabel(label).first();

/** Picks a row's choice by typing a part of its name. */
const choose = async (
  page: Page,
  box: Locator,
  text: string
): Promise<void> => {
  await box.click();
  await page.getByRole("option", { name: text }).first().click();
};
const save = async (page: Page): Promise<void> => {
  await dialog(page).getByRole("button", { name: "Kaydet" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
};
const close = async (page: Page): Promise<void> => {
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
};
const cells = (page: Page, role: "combobox" | "textbox"): Locator =>
  dialog(page).getByRole("table").getByRole(role);
/** What a choice shows: a long list is a box to type in, a short one a button. */
const expectChosen = (choice: Locator, name: string): Promise<void> =>
  expect
    .poll(() =>
      choice.evaluate((node) =>
        node instanceof HTMLInputElement ? node.value : node.textContent
      )
    )
    .toContain(name);

test("what is typed in a record's dialog is there when it is opened again", async () => {
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Klinik", isSample: true });

  await test.step("a price list's prices", async () => {
    const open = async (): Promise<void> => {
      await menu(page, "Hizmetler ve paketler");
      await tab(page, /^Fiyat/);
      await openRow(page, /Güven/);
    };
    await open();
    await dialog(page).getByRole("button", { name: "Satır ekle" }).click();
    await choose(page, cells(page, "combobox").last(), "Kontrol");
    await cells(page, "textbox").last().fill("650,50");
    await save(page);
    await open();
    await expectChosen(cells(page, "combobox").last(), "Kontrol");
    await expect(cells(page, "textbox").last()).toHaveValue("650,50");
    await expectWhole(page, "a price list");
    await close(page);
  });

  await test.step("what a service uses", async () => {
    await menu(page, "Hizmetler ve paketler");
    await tab(page, /^Hizmetler/);
    await openRow(page, /Muayene/);
    await more(page, "Kullanılan malzeme");
    await dialog(page).getByRole("button", { name: "Satır ekle" }).click();
    await cells(page, "combobox").last().click();
    const product = page.getByRole("option").first();
    const name = (await product.innerText()).trim();
    await product.click();
    await cells(page, "textbox").last().fill("2,5");
    await save(page);
    await expect(
      page.getByText(`${name} × 2,5`).filter({ visible: true })
    ).toBeVisible();
    await more(page, "Kullanılan malzeme");
    await expectChosen(cells(page, "combobox").last(), name);
    await expect(cells(page, "textbox").last()).toHaveValue("2,5");
    await expectWhole(page, "what a service uses");
    await close(page);
  });

  await test.step("the papers a service asks for", async () => {
    await menu(page, "Hizmetler ve paketler");
    await tab(page, /^Hizmetler/);
    await openRow(page, /Muayene/);
    await more(page, "Gereken belgeler ve durum");
    await dialog(page).getByRole("button", { name: "Satır ekle" }).click();
    await cells(page, "textbox")
      .last()
      .fill("Sevk kâğıdı ve son altı ayın tahlilleri");
    await expectWhole(page, "the papers");
    await save(page);
    await expect(
      page.getByText("Sevk kâğıdı").filter({ visible: true }).first()
    ).toBeVisible();
  });

  await test.step("a working week", async () => {
    await menu(page, "Personel");
    await openRow(page, /Elif Demir/);
    await more(page, "Çalışma saatlerini düzenle");
    await expectWhole(page, "a working week");
    await close(page);
  });

  await test.step("the stages of a plan's item", async () => {
    await menu(page, "Planlar");
    await click(page, "Yeni plan");
    await choose(
      page,
      dialog(page).getByRole("combobox").first(),
      "Ayşe Yılmaz"
    );
    await field(page, /^Başlık/).fill("Kron planı");
    await save(page);
    await click(page, "Kalem ekle");
    await dialog(page).getByRole("button", { name: "Satır ekle" }).click();
    await cells(page, "textbox").last().fill("Ölçü ve prova randevusu");
    await expectWhole(page, "a plan's item");
    await choose(page, field(page, /^Hizmet/), "Kontrol");
    await save(page);
    await expect(
      page
        .getByText("Ölçü ve prova randevusu")
        .filter({ visible: true })
        .first()
    ).toBeVisible();
  });

  await test.step("the days that suit who waits", async () => {
    const open = async (): Promise<void> => {
      await menu(page, "Takvim");
      await tab(page, /^Bekleme/);
      await page
        .getByRole("row", { name: /Deniz/ })
        .getByRole("button", { name: "Düzenle" })
        .click();
    };
    await open();
    await dialog(page).getByRole("button", { name: "Satır ekle" }).click();
    await choose(page, cells(page, "combobox").last(), "Çarşamba");
    await field(page, "Saatten sonra").fill("14:00");
    await save(page);
    await open();
    await expectChosen(cells(page, "combobox").last(), "Çarşamba");
    await expect(field(page, "Saatten sonra")).toHaveValue("14:00");
    await expectWhole(page, "who waits");
    await close(page);
  });

  await test.step("a client's earlier debt and invoice details", async () => {
    await menu(page, "Danışanlar");
    await openRow(page, /Zeynep Koç/);
    await more(page, "Fatura bilgileri ve önceki borç");
    await field(page, "Vergi dairesi").fill("Körfez");
    await field(page, /Önceki borcu/).fill("400");
    await save(page);
    // With the 750,00 of today's visit.
    await expect(
      page.getByText("1.150,00 TL borçlu").filter({ visible: true }).first()
    ).toBeVisible();
    await more(page, "Fatura bilgileri ve önceki borç");
    await expect(field(page, "Vergi dairesi")).toHaveValue("Körfez");
    await expect(field(page, /Önceki borcu/)).toHaveValue("400,00");
    await close(page);
  });

  await test.step("a new client's earlier debt", async () => {
    await menu(page, "Danışanlar");
    await click(page, /Yeni danışan/);
    await page
      .getByRole("combobox", { name: /^Ad\b/ })
      .first()
      .fill("Mert Demir");
    await page.getByText("Diğer bilgiler").filter({ visible: true }).click();
    await page.getByLabel(/Önceki borcu/).fill("300");
    await click(page, "Dosyayı aç");
    await expect(
      page.getByText("300,00 TL borçlu").filter({ visible: true }).first()
    ).toBeVisible();
  });

  await test.step("an institution's earlier debt", async () => {
    await menu(page, "Kurumlar");
    await openRow(page, /Güven/);
    await more(page, "Bilgileri düzenle");
    await field(page, /Önceki borcu/).fill("1250,75");
    await save(page);
    await more(page, "Bilgileri düzenle");
    await expect(field(page, /Önceki borcu/)).toHaveValue("1.250,75");
    await close(page);
  });

  await test.step("what a measurement may be, and where it is taken", async () => {
    const open = async (): Promise<void> => {
      await menu(page, "Formlar ve ölçümler");
      await tab(page, /^Ölçüm/);
      await openRow(page, /Boy/);
    };
    await open();
    await field(page, "En az").fill("30");
    await field(page, "En çok").fill("250");
    await dialog(page).getByRole("button", { name: "Satır ekle" }).click();
    await cells(page, "textbox").last().fill("Ayakta");
    await save(page);
    await open();
    await expect(field(page, "En az")).toHaveValue("30");
    await expect(field(page, "En çok")).toHaveValue("250");
    await expect(cells(page, "textbox").last()).toHaveValue("Ayakta");
    await expectWhole(page, "a measurement");
    await close(page);
  });

  await test.step("the month is drawn", async () => {
    await menu(page, "Takvim");
    // Its tab stands at the waiting list, where an earlier step left it.
    await tab(page, /^Randevular/);
    await page.getByRole("radio", { name: "Ay", exact: true }).click();
    await expect(
      page.getByText("10:00 Ayşe Yılmaz").filter({ visible: true }).first()
    ).toBeVisible();
  });

  await test.step("an answer put off asks for its reason and is called about", async () => {
    await menu(page, "Planlar");
    await openRow(page, /Tedavi planı/);
    await click(page, "Kararı yaz");
    await choose(
      page,
      dialog(page).getByRole("combobox").first(),
      "Bekletiyor"
    );
    const submit = dialog(page).getByRole("button", { name: "Kararı yaz" });
    await submit.click();
    await expect(
      dialog(page).getByText("Nedenini yazın.").first()
    ).toBeVisible();
    await field(page, /^Neden/).fill("Maaşını bekliyor");
    await submit.click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(
      page.getByRole("cell", { name: /^Maaşını bekliyor · .* hatırlatılır$/ })
    ).toBeVisible();
    await click(page, "Yapıldı");
    // Nothing is left to be done, and what was marked by mistake is still taken back.
    await click(page, "Yapılmadı");
    await expect(
      page.getByRole("button", { name: "Yapıldı", exact: true })
    ).toBeVisible();
  });

  await test.step("what is sold at the desk is owed, then its money is asked for", async () => {
    await menu(page, "Kabul");
    await click(page, "Ürün sat");
    await choose(page, field(page, /^Danışan/), "Ayşe Yılmaz");
    await choose(page, field(page, /^Ürün ekle/), "Muayene eldiveni");
    await cells(page, "textbox").first().fill("3");
    await cells(page, "textbox").last().fill("12,50");
    await expect(dialog(page).getByText("Toplam 37,50 TL")).toBeVisible();
    await expectWhole(page, "a sale");
    await dialog(page).getByRole("button", { name: "Satışı yaz" }).click();
    await expect(dialog(page).getByText(/^Tahsil et · Ayşe/)).toBeVisible();
    await dialog(page).getByRole("button", { name: "Tahsil et" }).click();
    await expect(
      page.getByText("37,50 TL tahsil edildi.").filter({ visible: true })
    ).toBeVisible();
  });
  await app.close();
});
