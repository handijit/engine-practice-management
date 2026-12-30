// The vet's half: animals kept overnight. A cage's empty day gives a stay, and leaving asks for the
// money of its nights.
import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

import { click, menu, tab } from "./drive";
import { launchHost, passFirstStart } from "./launch";

const dialog = (page: Page): Locator => page.getByRole("dialog").last();

/** `LOOK=<folder>` keeps the screens to look at. */
const look = async (page: Page, name: string): Promise<void> => {
  const folder = process.env["LOOK"];
  if (folder !== undefined)
    await page.screenshot({ path: `${folder}/${name}.png` });
};

test("a stay is given from the cages' days, and its nights are paid when it leaves", async () => {
  const { app, page } = await launchHost({ kind: "animals" });
  await passFirstStart(page, { company: "Demir Veteriner", isSample: true });
  await menu(page, "Takvim");
  await tab(page, /^Pet otel/);
  const board = page.getByTestId("stay-board").filter({ visible: true });
  const cage = (name: string): Locator =>
    board.getByRole("group", { name, exact: true });
  await expect(cage("Kafes 1").getByText("Minnoş")).toBeVisible();
  await look(page, "stays");

  await test.step("three nights in a few presses", async () => {
    const track = cage("Kafes 2").locator("> div").last();
    const box = await track.boundingBox();
    if (box === null) throw new Error("no cage is drawn");
    await track.click({ position: { x: box.width - 20, y: box.height / 2 } });
    await dialog(page)
      .getByLabel(/^Hayvan|^Hasta|^Danışan/)
      .first()
      .click();
    await page.getByRole("option", { name: "Karabaş" }).first().click();
    await expect(
      dialog(page)
        .getByLabel(/^Hizmet/)
        .first()
    ).toHaveValue("Pansiyon");
    await dialog(page)
      .getByLabel(/^Kaç gece/)
      .fill("3");
    await expect(dialog(page).getByText(/^Çıkış: /)).toBeVisible();
    await look(page, "stay-book");
    await dialog(page)
      .getByRole("button", { name: "Randevuyu kaydet" })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  await test.step("it leaves, and its two nights are collected", async () => {
    await cage("Kafes 1").getByText("Minnoş").click();
    await expect(
      page.getByTestId("visit-drawer").filter({ visible: true })
    ).toBeVisible();
    await look(page, "stay-open");
    await click(page, "Çıkış yap");
    await expect(dialog(page).getByLabel(/^Kaldığı gece/)).toHaveValue("2");
    await look(page, "stay-leave");
    await dialog(page).getByRole("button", { name: "Çıkış yap" }).click();
    await expect(dialog(page).getByText(/^Tahsil et · Minnoş/)).toBeVisible();
    await dialog(page).getByRole("button", { name: "Tahsil et" }).click();
    await expect(
      page.getByText("1.200,00 TL tahsil edildi.").filter({ visible: true })
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Çıkış yap", exact: true })
    ).toHaveCount(0);
  });
  await app.close();
});
