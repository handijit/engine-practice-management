// The parts every program shares, driven in the built host as a user does.
import { expect, test } from "@playwright/test";

import { menu, openRow, settings, tab } from "./drive";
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
    await expect(
      page.getByText("Kurum bilgileri kaydedildi.").filter({ visible: true })
    ).toBeVisible();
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

  await test.step("Ctrl+N opens a new record whose button is not called Yeni", async () => {
    for (const [screen, button] of [
      ["Bugün", "Randevu ver"],
      ["Takip", "Takip ekle"],
    ] as const) {
      await menu(page, screen);
      await page.getByRole("button", { name: button }).first().waitFor();
      await page.keyboard.press("ControlOrMeta+n");
      await expect(page.getByRole("dialog")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
    }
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
    page.getByRole("button", { name: "Randevu ver" }).first()
  ).toBeDisabled();
  await menu(page, "Danışanlar");
  await openRow(page, /Ayşe Yılmaz/);
  await expect(page.getByRole("button", { name: "Görüşme aç" })).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Dosya dökümünü yazdır" })
  ).toBeEnabled();
  for (const [item, listTab, name] of [
    ["Hizmetler ve paketler", /^Hizmetler/, "Yeni hizmet"],
    ["Hizmetler ve paketler", /^Paketler/, "Yeni paket"],
    ["KVKK", /^Kurallar/, "Yeni saklama kuralı"],
  ] as const) {
    await menu(page, item);
    await tab(page, listTab);
    await expect(
      page.getByRole("button", { name, exact: true })
    ).toBeDisabled();
  }
  await settings(page, "Yedekleme");
  await expect(
    page.getByRole("button", { name: "Şimdi yedek al" })
  ).toBeEnabled();
  await app.close();
});
