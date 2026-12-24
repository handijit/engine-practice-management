// Starts the built host as every end-to-end test does: Turkish and Istanbul's time on every
// computer (qa 3.9), a data folder of its own, the system's keychain left alone.
import { join } from "node:path";

import { QA_LAUNCH_ARGS, qaLaunchEnv, qaFolder } from "@handijitcom/qa";
import { _electron } from "@playwright/test";
import type { ElectronApplication, Page } from "@playwright/test";

import type { HostKind } from "../program";

const HOST = join(import.meta.dirname, "..");

/** Starts it on a new data folder, or again on `folder` with other switches. */
export const launchHost = async ({
  folder = qaFolder("qa-"),
  switches = [],
  kind = "people",
}: {
  readonly folder?: string;
  readonly switches?: readonly string[];
  /** Which of the built hosts. */
  readonly kind?: HostKind;
} = {}): Promise<{
  app: ElectronApplication;
  page: Page;
  folder: string;
}> => {
  const app = await _electron.launch({
    args: [
      ...QA_LAUNCH_ARGS,
      kind === "people" ? HOST : join(HOST, `out-${kind}/main/index.js`),
      "--use-mock-keychain",
      `--handijit-app-data=${folder}`,
      ...switches,
    ],
    env: qaLaunchEnv(),
    // A host that throws at load never opens a window: say so soon.
    timeout: 30_000,
  });
  return { app, page: await app.firstWindow(), folder };
};

/**
 * The program read-only (ORTAK section 11): the first start, then again on the same data with a
 * revoked license, which only a local build can be opened with.
 */
export const launchReadOnlyHost = async (
  company: string
): Promise<{ app: ElectronApplication; page: Page }> => {
  const first = await launchHost();
  const code = await passFirstStart(first.page, { company, isSample: true });
  await first.app.close();
  const again = await launchHost({
    folder: first.folder,
    switches: ["--handijit-license=revoked"],
  });
  await unlock(again.page, code);
  await again.page.getByRole("heading", { name: "Bugün" }).first().waitFor();
  return again;
};

/**
 * The recovery code of the first start: read from the screen, taken as printed, its last two
 * groups typed back. Answers the code; every later start of the folder asks for it, because the
 * tests keep the system's keychain out (`--use-mock-keychain` remembers nothing).
 */
export const passRecoveryCode = async (page: Page): Promise<string> => {
  const code = (await page.getByTestId("recovery-code").innerText()).replace(
    /\s+/g,
    ""
  );
  await page.getByRole("button", { name: "Kod kâğıtta, devam et" }).click();
  await page
    .getByRole("textbox", { name: "Kodun son 8 karakteri" })
    .fill(code.replaceAll("-", "").slice(-8));
  await page.getByRole("button", { name: "Doğrula" }).click();
  return code;
};

/** Another start, or another computer: the printed code opens the records. */
export const unlock = async (page: Page, code: string): Promise<void> => {
  await page.getByRole("textbox", { name: "Kurtarma kodu" }).fill(code);
  await page.getByRole("button", { name: "Kayıtları aç" }).click();
};

/** The first start: the recovery code, the company's name, then the sample or an empty program. */
export const passFirstStart = async (
  page: Page,
  {
    company,
    isSample,
    isTourOffered = true,
  }: {
    company: string;
    isSample: boolean;
    /** The offer is this computer's, not the records': answered once, it is not made again. */
    isTourOffered?: boolean;
  }
): Promise<string> => {
  const code = await passRecoveryCode(page);
  await page.getByRole("textbox", { name: /Kurum adı/ }).fill(company);
  await page.getByRole("button", { name: "İleri" }).click();
  await page
    .getByText(isSample ? "Örnek veriyle başla" : "Boş başla", { exact: true })
    .click();
  await page.getByRole("button", { name: /Bitir|Başla/ }).click();
  if (isTourOffered)
    await page.getByRole("button", { name: "Sonra", exact: true }).click();
  await page.getByRole("heading", { name: "Bugün" }).first().waitFor();
  return code;
};
