// Every page of the program opens on the sample business, and every tab of it: main answers what
// the page asks and the page draws it. A new view does not compile until it has its way here.
import type { Route } from "@handijitcom/engine-practice-management/react";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { click, menu, more, op, openRow, settings, tab } from "./drive";
import { launchHost, passFirstStart } from "./launch";

type Way = (page: Page) => Promise<void>;
const from =
  (item: string, listTab?: RegExp, row?: RegExp): Way =>
  async (page) => {
    await menu(page, item);
    if (listTab !== undefined) await tab(page, listTab);
    if (row !== undefined) await openRow(page, row);
  };
const file = from("Danışanlar", /^Tümü/, /Ayşe Yılmaz/);
const then =
  (first: Way, ...others: readonly Way[]): Way =>
  async (page) => {
    await first(page);
    for (const other of others) await other(page);
  };
const press =
  (name: string): Way =>
  (page) =>
    click(page, name);

/** The way to each page, by clicks; a paper the sample does not have is written first. */
const WAYS: Readonly<Record<Route["view"], Way | null>> = {
  today: from("Bugün"),
  calendar: from("Takvim"),
  clients: from("Danışanlar"),
  client: file,
  "new-client": then(from("Danışanlar"), press("Yeni danışan")),
  encounter: then(
    file,
    (page) => tab(page, /^Görüşmeler/),
    (page) => openRow(page, /Kontrol/)
  ),
  procedure: then(
    file,
    (page) => tab(page, /^Rıza/),
    press("İşlem rıza formu")
  ),
  form: then(
    file,
    (page) => tab(page, /^Formlar/),
    (page) => openRow(page, /Yarım/)
  ),
  plans: from("Planlar"),
  plan: from("Planlar", /^Tümü/, /Tedavi planı/),
  reception: from("Kabul"),
  labwork: from("Laboratuvar"),
  stock: from("Stok"),
  product: from("Stok", /^Ürünler/, /Örnek aşı/),
  goods: from("Stok", /^Mal kabuller/, /Ege Ecza/),
  "receive-goods": then(from("Stok", /^Mal kabuller/), press("Mal kabul yaz")),
  "stock-count": then(from("Stok"), (page) => more(page, "Sayım yap")),
  followups: from("Takip"),
  commission: from("Hakediş"),
  "commission-month": then(from("Hakediş"), press("Ayın hakedişini hesapla")),
  billing: from("Tahsilat ve kasa"),
  invoice: async (page) => {
    const { rows } = await op<{ rows: { id: string; payer: string }[] }>(
      page,
      "billing.charge:list",
      { filters: { status: ["open"] }, limit: 1 }
    );
    const [charge] = rows;
    await op(page, "billing.invoice.draft", {
      account: charge?.payer,
      charges: [charge?.id],
    });
    await from("Tahsilat ve kasa", /^Fatura/, /TL/)(page);
  },
  "institution-statement": then(from("Tahsilat ve kasa"), (page) =>
    more(page, "Kurum dökümü")
  ),
  "day-end": then(from("Tahsilat ve kasa", /^Kasa/), press("Gün sonu yap")),
  "day-ends": then(from("Tahsilat ve kasa", /^Kasa/), (page) =>
    more(page, "Geçmiş gün sonları")
  ),
  staff: from("Personel"),
  employee: from("Personel", /^Tümü/, /Elif Demir/),
  services: from("Hizmetler ve paketler"),
  service: from("Hizmetler ve paketler", /^Hizmetler/, /Küçük girişim/),
  institutions: from("Kurumlar"),
  institution: from("Kurumlar", /^Kurumlar/, /Güven Sigorta/),
  forms: from("Formlar ve ölçümler"),
  "form-template": from("Formlar ve ölçümler", /^Form şab/, /Başvuru formu/),
  privacy: from("KVKK"),
  reports: from("Raporlar"),
  report: then(from("Raporlar"), async (page) => {
    await page.getByRole("main").getByRole("button").first().click();
  }),
  import: then(
    (page) => settings(page, "İçe ve dışa aktarma"),
    press("İçe aktarmayı başlat")
  ),
  settings: from("Ayarlar"),
  // An animal's owner is another host's page; the qa gates open it.
  owner: null,
  // The records are gone after it: the tasks' test destroys a file and reads its paper.
  disposal: null,
};

const failed = (page: Page) =>
  page.locator('.hd-pattern-state[role="alert"]:visible');
/** The page has what it asked for: nothing is loading any more, nothing failed. */
const isLoaded = async (page: Page, name: string): Promise<void> => {
  // What the click opened has had the time to ask.
  await page.waitForTimeout(250);
  await expect(page.locator('[aria-busy="true"]:visible'), name).toHaveCount(0);
  await expect.soft(failed(page), name).toHaveCount(0);
};

test("every page and every tab of it loads", async () => {
  test.setTimeout(6 * 60_000);
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Klinik", isSample: true });
  for (const [view, open] of Object.entries(WAYS)) {
    if (open === null) continue;
    await test.step(view, async () => {
      await open(page);
      await isLoaded(page, view);
      const tabs = await page.getByRole("tab").allInnerTexts();
      for (const [index, name] of tabs.entries()) {
        await page.getByRole("tab").nth(index).click();
        await isLoaded(page, `${view}: ${name}`);
      }
    });
  }
  // ORTAK section 15: every program of the engine has the three, from the one settings screen.
  await test.step("the settings every program has", async () => {
    const main = page.getByRole("main");
    await settings(page, "Belge seçenekleri");
    for (const choice of ["Logo", "Telefon", "İmza alanı", "KDV sütunu"])
      await expect(
        main.getByRole("switch", { name: choice }).first(),
        choice
      ).toBeVisible();
    await settings(page, "Görünüm");
    await expect(main.getByText("Çok büyük").first()).toBeVisible();
    await settings(page, "Yedekleme");
    await expect(
      main.getByRole("button", { name: "Tüm verileri sil" }).first()
    ).toBeVisible();
  });
  await app.close();
});
