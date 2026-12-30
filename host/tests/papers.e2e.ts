// A paper that is out opens again as it was given (ORTAK section 15): after "Tüm verileri sil" and the
// way back from the backup it takes first, byte for byte, its stylesheet and fonts included.
import { expect, test } from "@playwright/test";

import { filesUnder } from "./disk";
import { answerDialogs, click, op, settings } from "./drive";
import { launchHost, passFirstStart } from "./launch";

test("a receipt opens with the same look after everything was deleted and brought back", async () => {
  test.setTimeout(4 * 60_000);
  const { app, page, folder } = await launchHost();
  await passFirstStart(page, { company: "Demir Klinik", isSample: false });
  const { id: client } = await op<{ id: string }>(page, "party.client:save", {
    name: "Zeynep Karadağ",
  });
  const { accountId } = await op<{ accountId: string }>(page, "party.open", {
    client,
  });
  const receipt = await op<{ id: string }>(page, "billing.collect", {
    account: accountId,
    amount: 40_000,
    method: "cash",
    accept: ["over_debt"],
  });
  const paper = (): Promise<unknown> =>
    page.evaluate(
      (record) =>
        (
          window as unknown as {
            desktop: {
              invoke: Record<string, (input: unknown) => Promise<unknown>>;
            };
          }
        ).desktop.invoke["outputs:render"]?.({
          items: [{ output: "receipt", record }],
        }),
      receipt.id
    );
  const given = await paper();
  expect(JSON.stringify(given)).toContain("data:font/woff2");

  await settings(page, "Yedekleme");
  await click(page, "Tüm verileri sil");
  await page.getByRole("button", { name: "Devam et" }).click();
  await page.getByRole("dialog").getByRole("textbox").fill("SİL");
  // The page is opened anew once all of it is gone: what is typed before that is not kept.
  const opened = page.waitForEvent("load");
  await page.getByRole("button", { name: "Hepsini sil" }).click();
  await opened;
  await page.getByRole("textbox", { name: /Kurum adı/ }).fill("Boş");
  await page.getByRole("button", { name: "İleri" }).click();
  await page
    .getByText("Boş başla", { exact: true })
    .filter({ visible: true })
    .click();
  await page.getByRole("button", { name: /Bitir|Başla/ }).click();
  // The page's own marks went too: the tour is offered as on a first start.
  await page.getByRole("button", { name: "Sonra", exact: true }).click();
  await page.getByRole("heading", { name: "Bugün" }).first().waitFor();
  expect(JSON.stringify(await paper())).not.toContain("data:font/woff2");

  const taken = filesUnder(folder)
    .filter((path) => /sifirlama-oncesi[^/]*\.zip$/u.test(path))
    .sort()
    .at(-1) as string;
  await answerDialogs(app, { open: taken, save: "" });
  await settings(page, "Yedekleme");
  await click(page, "Dosyadan geri yükle");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Yedeği seç" })
    .click();
  await expect(
    page
      .getByText(/Yedek geri yüklendi/)
      .filter({ visible: true })
      .first()
  ).toBeVisible({
    timeout: 60_000,
  });
  expect(await paper()).toEqual(given);
  await app.close();
});
