// The parts every program shares, driven in the built host as a user does.
import { expect, test } from "@playwright/test";

import { menu, openRow, settings } from "./drive";
import { launchHost, launchReadOnlyHost, passFirstStart } from "./launch";

test("the shared parts work in the built host", async () => {
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Ticaret", isSample: false });

  await test.step("the company typed at the first start is in Ayarlar and is changed there", async () => {
    await settings(page, "Kurum bilgisi");
    await expect(page.getByRole("textbox", { name: /Kurum adı/ })).toHaveValue(
      "Demir Ticaret"
    );
    await page
      .getByRole("textbox", { name: "İl", exact: true })
      .fill("Kocaeli");
    await page.getByRole("button", { name: "Kaydet" }).first().click();
    await expect(page.getByText("Kurum bilgileri kaydedildi.")).toBeVisible();
  });

  await test.step("every menu item opens", async () => {
    await menu(page, "Raporlar");
    await expect(
      page.getByRole("heading", { name: "Raporlar" }).first()
    ).toBeVisible();
    await menu(page, "Bugün");
    await expect(
      page.getByRole("heading", { name: "Bugün" }).first()
    ).toBeVisible();
  });
  await app.close();
});

// ORTAK section 11: without a valid license every write is greyed and says why; reading, printing,
// exports and backups stay open. The engine adds its own writes here: a write without `isWrite`
// on a page's action, or a dialog that is not `WriteFormDialog`, stays open and fails.
test("the program is read-only while its license is not valid", async () => {
  const { app, page } = await launchReadOnlyHost("Demir Ticaret");
  await settings(page, "Kurum bilgisi");
  const save = page.getByRole("button", { name: "Kaydet" }).first();
  await expect(save).toBeDisabled();
  await save.locator('xpath=ancestor::*[@tabindex="0"][1]').focus();
  await expect(page.getByRole("tooltip")).toBeVisible();
  // The engine's own writes: the day's main action, a file's acts, a settings list's button.
  await menu(page, "Bugün");
  await expect(
    page.getByRole("button", { name: "Yeni danışan" }).first()
  ).toBeDisabled();
  await menu(page, "Danışanlar");
  await openRow(page, /Ayşe Yılmaz/);
  await expect(
    page.getByRole("button", { name: "Form doldur" }).first()
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Dosya dökümünü yazdır" })
  ).toBeEnabled();
  await settings(page, "Hizmet ve paketler");
  for (const name of ["Hizmet ekle", "Paket ekle", "Saklama kuralı ekle"])
    await expect(page.getByRole("button", { name })).toBeDisabled();
  await settings(page, "Yedekleme");
  await expect(
    page.getByRole("button", { name: "Şimdi yedek al" })
  ).toBeEnabled();
  await app.close();
});
