// What every host test does: go to a menu item or a settings section, answer the file dialogs.
import type { ElectronApplication, Page } from "@playwright/test";

/** Answers the system's file dialogs, which no test can click. */
export const answerDialogs = (
  app: ElectronApplication,
  paths: { open: string; save: string }
) =>
  app.evaluate(({ dialog }, { open, save }) => {
    dialog.showOpenDialog = () =>
      Promise.resolve({ canceled: false, filePaths: [open] });
    dialog.showSaveDialog = () =>
      Promise.resolve({ canceled: false, filePath: save });
  }, paths);

export const menu = (page: Page, name: string) =>
  page.getByRole("link", { name, exact: true }).first().click();
/** The same, leaving behind what an earlier press changed on the page: the program asks first. */
export const leaveTo = async (page: Page, name: string): Promise<void> => {
  await menu(page, name);
  // The press itself draws the question: two frames later it is there, or was not asked.
  await page.evaluate(
    "new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))"
  );
  const leave = page.getByRole("button", { name: "Sil ve çık" });
  if ((await leave.count()) > 0) await leave.click();
};

export const settings = async (page: Page, section: string): Promise<void> => {
  await leaveTo(page, "Ayarlar");
  await page
    .getByRole("navigation", { name: "Ayar bölümleri" })
    .getByRole("button", { name: section, exact: true })
    .click();
};

/** Opens a table's row by its text, on the cell that says it: a name beside it opens its own page. */
export const openRow = async (page: Page, text: RegExp): Promise<void> => {
  const row = page.getByRole("row", { name: text }).first();
  await row.waitFor();
  const cell = row.getByRole("cell", { name: text });
  await ((await cell.count()) > 0 ? cell : row.getByRole("cell"))
    .first()
    .click();
};

export const click = (page: Page, name: string | RegExp): Promise<void> =>
  page
    .getByRole("button", { name, exact: typeof name === "string" })
    .first()
    .click();

export const tab = (page: Page, name: RegExp): Promise<void> =>
  page.getByRole("tab", { name }).click();

/** An act of the record's "Diğer işlemler". */
export const more = async (page: Page, item: string): Promise<void> => {
  await click(page, "Diğer işlemler");
  await page.getByRole("menuitem", { name: item, exact: true }).click();
};

type Desktop = {
  readonly desktop: {
    readonly invoke: Readonly<
      Record<string, (input?: unknown) => Promise<unknown>>
    >;
  };
};

/** One of main's channels, called as the page calls it. */
export const bridge = <T>(
  page: Page,
  channel: string,
  input?: unknown
): Promise<T> =>
  page.evaluate(
    ([name, value]) =>
      (globalThis as unknown as Desktop).desktop.invoke[name]?.(value),
    [channel, input] as const
  ) as Promise<T>;

/** An operation of the data process; a refusal fails the test with its sentence. */
export const op = async <T = Record<string, unknown>>(
  page: Page,
  channel: string,
  input?: unknown
): Promise<T> => {
  const answer = await bridge<{
    ok?: boolean;
    row?: unknown;
    value?: unknown;
  } | null>(page, "program:invoke", { channel, input });
  if (answer?.ok === false)
    throw new Error(`${channel}: ${JSON.stringify(answer)}`);
  return (answer?.row ?? answer?.value ?? answer) as T;
};
