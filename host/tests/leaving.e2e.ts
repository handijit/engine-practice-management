// Leaving the program with unsaved work (app-kit 8.1) in the real window: staying keeps the whole
// program, leaving closes it with its backup, and an update or a shutdown is never held.
import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { answerUnsavedWork } from "@handijitcom/app-kit";
import { expect, test } from "@playwright/test";
import type { ElectronApplication, Page } from "@playwright/test";

import { filesUnder } from "./disk";
import { answerDialogs, click, menu, op, settings } from "./drive";
import { launchHost, passFirstStart } from "./launch";

const backupsIn = (folder: string): number =>
  filesUnder(folder).filter((path) => path.endsWith(".zip")).length;

const change = async (page: Page): Promise<void> => {
  await settings(page, "Kurum bilgisi");
  await page.getByRole("textbox", { name: "İl", exact: true }).fill("Kocaeli");
};
/** ⌘Q, Alt+F4 on the last window, "Çıkış": they all come to this. */
const quit = (app: ElectronApplication): Promise<void> =>
  app.evaluate(({ app: electron }) => {
    // After the answer, or the evaluation itself is cut.
    setTimeout(() => electron.quit(), 50);
  });
const closeWindow = (app: ElectronApplication): Promise<void> =>
  app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.close();
  });
const gone = (app: ElectronApplication): Promise<unknown> =>
  app.process().exitCode === null
    ? new Promise((resolve) => app.process().once("exit", resolve))
    : Promise.resolve(app.process().exitCode);

const open = async () => {
  const launched = await launchHost();
  await passFirstStart(launched.page, {
    company: "Demir Klinik",
    isSample: false,
  });
  return launched;
};

test("staying keeps the work, the data and the program; leaving closes with the backup", async () => {
  const { app, page, folder } = await open();
  await change(page);
  const before = backupsIn(folder);
  // The dialog of the operating system itself, answered "Programda kal" in its place.
  await answerUnsavedWork(app, "ask");
  await app.evaluate(({ dialog }) => {
    const asked: unknown[] = [];
    (globalThis as Record<string, unknown>)["asked"] = asked;
    dialog.showMessageBox = ((_window: unknown, options: unknown) => {
      asked.push(options);
      return new Promise((resolve) =>
        setTimeout(() => resolve({ response: 0, checkboxChecked: false }), 500)
      );
    }) as never;
  });
  const asked = (): Promise<{ message: string; buttons: string[] }[]> =>
    app.evaluate(
      () => (globalThis as Record<string, unknown>)["asked"] as never
    );
  await quit(app);
  await expect.poll(async () => (await asked()).length).toBe(1);
  expect((await asked())[0]).toMatchObject({
    message: "Yazdıklarınız kaydedilmedi",
    buttons: ["Programda kal", "Sil ve kapat"],
  });
  await page.waitForTimeout(1_500);
  await closeWindow(app);
  await expect.poll(async () => (await asked()).length).toBe(2);
  await page.waitForTimeout(1_500);
  // Still there, with its text, its data and no backup taken of a quit that did not happen.
  await expect(
    page.getByRole("textbox", { name: "İl", exact: true })
  ).toHaveValue("Kocaeli");
  await op(page, "party.client:save", { name: "Ayşe Demir" });
  expect(backupsIn(folder)).toBe(before);

  await answerUnsavedWork(app, "leave");
  await quit(app);
  await gone(app);
  expect(backupsIn(folder)).toBe(before + 1);
});

test("a dialog asks before what was entered in it is dropped, whichever way it closes", async () => {
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Klinik", isSample: true });
  await menu(page, "Takip");
  const dialog = page.getByRole("dialog", { name: "Takip ekle" });
  const question = page
    .getByTestId("ui-form-discard")
    .filter({ visible: true });
  const day = dialog.getByLabel("Aranacağı gün");
  const reason = dialog.getByRole("textbox", { name: "Neden aranacak" });
  const staff = dialog.getByRole("combobox", { name: "Kim arayacak" });
  const open = async () => {
    await click(page, "Takip ekle");
    await expect(dialog).toBeVisible();
  };
  /** Closes it, says "Yazmaya devam et" to the question, and it stands as it was. */
  const stays = async (close: () => Promise<unknown>) => {
    await close();
    await expect(question).toBeVisible();
    await question.getByRole("button", { name: "Yazmaya devam et" }).click();
    await expect(question).toBeHidden();
    await expect(dialog).toBeVisible();
  };
  const escape = () => page.keyboard.press("Escape");
  const cancel = () => dialog.getByRole("button", { name: "Vazgeç" }).click();

  // Opened and looked at: it closes at once.
  await open();
  await day.click();
  await staff.click();
  await escape();
  await cancel();
  await expect(dialog).toBeHidden();
  await expect(question).toBeHidden();

  // A day alone, then a choice alone, then a text: each is asked about.
  await open();
  const today = await day.inputValue();
  await day.fill("2030-01-15");
  await stays(escape);
  await expect(day).toHaveValue("2030-01-15");
  await day.fill(today);
  await escape();
  await expect(dialog).toBeHidden();

  await open();
  await staff.click();
  await page.getByRole("option", { name: /Elif Demir/ }).click();
  await stays(cancel);
  await expect(staff).toHaveValue(/Elif Demir/);
  await reason.fill("Sonuçları sorulacak");
  await stays(() => dialog.getByRole("button", { name: "Kapat" }).click());
  // A click outside closes nothing.
  await page.mouse.click(5, 5);
  await expect(reason).toHaveValue("Sonuçları sorulacak");

  // "Sil ve kapat" drops it: the window opened again holds none of it.
  await escape();
  await question.getByRole("button", { name: "Sil ve kapat" }).click();
  await expect(dialog).toBeHidden();
  await open();
  await expect(reason).toHaveValue("");
  await expect(staff).not.toHaveValue(/Elif Demir/);
  await reason.fill("Sonuçları sorulacak");

  // The window's own close is asked by the operating system's dialog.
  await answerUnsavedWork(app, "stay");
  await closeWindow(app);
  await page.waitForTimeout(1_000);
  await expect(reason).toHaveValue("Sonuçları sorulacak");

  // Saved, it asks nothing.
  await dialog.getByRole("combobox", { name: "Danışan" }).click();
  await page.getByRole("option", { name: /Zeynep Koç/ }).click();
  await dialog.getByRole("button", { name: "Takibi ekle" }).click();
  await expect(dialog).toBeHidden();
  await expect(question).toBeHidden();
  await closeWindow(app);
  await page.waitForEvent("close");
  await app.close();
});

test("an import waits in its tab, and asks before it is dropped, until it is written", async () => {
  const { app, page, folder } = await open();
  const file = join(folder, "..", `hastalar-${String(Date.now())}.csv`);
  writeFileSync(file, "Ad Soyad;Telefon\nHasan Topçu;05321000011\n");
  await answerDialogs(app, { open: file, save: "" });
  await answerUnsavedWork(app, "stay");
  await settings(page, "İçe ve dışa aktarma");
  await click(page, "İçe aktarmayı başlat");
  await click(page, "Dosya seç");
  const kept = page.getByText(/^hastalar-.*\.csv/).filter({ visible: true });
  await expect(kept).toBeVisible();
  const question = page.getByRole("dialog", {
    name: "Yazdıklarınız kaydedilmedi",
  });
  // Another page is another tab: nothing is asked, and the file waits where it was left.
  const back = async (): Promise<void> => {
    await expect(question).toBeHidden();
    await page
      .getByRole("navigation", { name: "Açık sekmeler" })
      .getByRole("button", { name: /içe aktar$/ })
      .click();
    await expect(kept).toBeVisible();
  };
  await menu(page, "Bugün");
  await expect(kept).toBeHidden();
  await back();
  await page.getByRole("button", { name: "Geri", exact: true }).click();
  await back();
  for (const key of ["[", "1", "2", "3", "4", "5", "6", "7", "8", "9"]) {
    await page.keyboard.press(`Meta+${key}`);
    await back();
  }
  // What would drop it asks.
  const closeTab = () =>
    page.getByRole("button", { name: /içe aktar sekmesini kapat$/ }).click();
  for (const leave of [closeTab, () => click(page, "Vazgeç")]) {
    await leave();
    await expect(question).toBeVisible();
    await question.getByRole("button", { name: "Ekranda kal" }).click();
    await expect(question).toBeHidden();
    await expect(kept).toBeVisible();
  }
  await closeWindow(app);
  await page.waitForTimeout(1_000);
  await expect(kept).toBeVisible();
  // Another kind chosen keeps the file.
  await page.getByRole("radio", { name: "Hizmetler" }).click();
  await expect(kept).toBeVisible();
  await page.getByRole("radio", { name: "Danışanlar" }).click();
  await click(page, "İleri");
  await click(page, "İleri");
  await click(page, "İçe aktar");
  await expect(
    page.getByText(/^İçe aktarıldı: 1 yeni/).filter({ visible: true })
  ).toBeVisible();
  await menu(page, "Danışanlar");
  await expect(question).toBeHidden();
  await expect(
    page.getByText("Hasan Topçu").filter({ visible: true })
  ).toBeVisible();
  // Dropped on purpose, the next import begins without it.
  const begin = async (): Promise<void> => {
    await settings(page, "İçe ve dışa aktarma");
    await click(page, "İçe aktarmayı başlat");
  };
  await begin();
  await click(page, "Dosya seç");
  await expect(kept).toBeVisible();
  await closeTab();
  await question.getByRole("button", { name: /^Sil ve/ }).click();
  await expect(question).toBeHidden();
  await begin();
  await expect(page.getByRole("button", { name: "Dosya seç" })).toBeVisible();
  await expect(kept).toBeHidden();
  await closeWindow(app);
  await page.waitForEvent("close");
  await app.close();
});

test("a clean quit asks nothing and takes its backup", async () => {
  const { app, page, folder } = await open();
  await change(page);
  await page.getByRole("button", { name: "Kaydet" }).first().click();
  await expect(
    page.getByText("Kurum bilgileri kaydedildi.").filter({ visible: true })
  ).toBeVisible();
  const before = backupsIn(folder);
  // An answer that would hold the program, were it asked.
  await answerUnsavedWork(app, "stay");
  await quit(app);
  await gone(app);
  expect(backupsIn(folder)).toBe(before + 1);
});

test("the window's own close drops the work once the user says so", async () => {
  const { app, page } = await open();
  await change(page);
  await answerUnsavedWork(app, "leave");
  const closed = page.waitForEvent("close");
  await closeWindow(app);
  await closed;
  if (process.platform !== "darwin") return;
  // On a Mac the program stays in the Dock and opens again, whole.
  const next = app.waitForEvent("window");
  await app.evaluate(({ app: electron }) => {
    electron.emit("activate");
  });
  const again = await next;
  await again.getByRole("heading", { name: "Bugün" }).first().waitFor();
  // What was not saved is gone.
  await settings(again, "Kurum bilgisi");
  await expect(
    again.getByRole("textbox", { name: "İl", exact: true })
  ).toHaveValue("");
  await app.close();
});

for (const [name, source, event] of [
  ["an update's installer", "autoUpdater", "before-quit-for-update"],
  ["a shutdown", "powerMonitor", "shutdown"],
] as const)
  test(`${name} is not held by unsaved work`, async () => {
    const { app, page, folder } = await open();
    await change(page);
    const before = backupsIn(folder);
    await answerUnsavedWork(app, "stay");
    await app.evaluate(
      (electron, [from, what]) => {
        (
          electron as unknown as Record<
            string,
            { emit: (event: string) => void }
          >
        )[from]?.emit(what);
      },
      [source, event] as const
    );
    await quit(app);
    await gone(app);
    expect(backupsIn(folder)).toBe(before + 1);
  });
