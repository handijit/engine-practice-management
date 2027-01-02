// Every page of the program opens on the sample business, and every tab of it: main answers what
// the page asks and the page draws it. A new view does not compile until it has its way here.
import type { Route } from "@handijitcom/engine-practice-management/react";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import type { HostKind } from "../program";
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
  // An animal's owner is another host's page.
  owner: null,
  // The records are gone after it: the tasks' test destroys a file and reads its paper.
  disposal: null,
};

const animal = from("Hayvanlar", /^Tümü/, /Pamuk/);
/** Where another host goes another way. */
const OTHER_WAYS: Readonly<
  Record<HostKind, Partial<Record<Route["view"], Way | null>>>
> = {
  people: {},
  animals: {
    clients: from("Hayvanlar"),
    client: animal,
    "new-client": then(from("Hayvanlar"), press("Yeni hayvan")),
    owner: from("Hayvanlar", /^Sahipler/, /Ayşe Yılmaz/),
    // The people's test opens them; a table of money in them is the same.
    encounter: null,
    procedure: null,
    form: null,
  },
  plans: {
    plan: from("Planlar", /^Sürüyor/, /Dönem planı/),
  },
};

const failed = (page: Page) =>
  page.locator('.hd-pattern-state[role="alert"]:visible');
/** A description as long as people write them: no column of money moves out for it. */
const LONG =
  "Geçen haftaki işlemin kalan farkı, telefonda konuşulup bu tarihte ödenmesi kararlaştırıldı";
const NAME = "Küçükosmanoğulları Yedek Parça Sanayi ve Ticaret Limited Şirketi";
/** The columns whose words have no end: whoever it is, whatever was sold or came in. */
const NAMED =
  "^(Ad|Alıcı|Ne için|Laboratuvar|İş|Hizmetler|Ürünler|Danışan|Hasta|Hayvan|Sahibi|Sahip|Öğrenci|Kurum|Hizmet|Ürün|Kime yazılacak|Taksit|Unvan|Uzman|Hekim|Diyetisyen|Irk|Neden|Nedeni|İşlem|Kaynak|Firma|Tedarikçi|Hesap|Not|Kimin|Sorumlu|Veteriner|Kim|Kime|Kimden)$";
/** Seven digits before the comma. */
const AMOUNT = 123_456_789;

/**
 * Writes long words into those columns of the tables on view, and seven digits into their amounts.
 * An account's statement decides by its words which of them wrap: it is measured with saved ones.
 */
const fill = (page: Page): Promise<void> =>
  page.evaluate(
    ({ long, name, named }) => {
      const kept: [Node, string | null][] = [];
      Object.assign(globalThis, { kept });
      for (const table of document.querySelectorAll("table")) {
        if (
          !table.checkVisibility() ||
          table.getAttribute("aria-label") === "Hesap dökümü"
        )
          continue;
        const heads = [...table.querySelectorAll("thead tr:last-child > *")];
        for (const row of [
          ...table.querySelectorAll<HTMLTableRowElement>("tbody tr"),
        ].slice(0, 30)) {
          if (row.cells.length !== heads.length) continue;
          for (const [at, cell] of [...row.cells].entries()) {
            const text = document
              .createTreeWalker(cell, NodeFilter.SHOW_TEXT)
              .nextNode();
            const said = text?.nodeValue ?? "";
            if (text === null) continue;
            kept.push([text, said]);
            const label = heads[at]?.textContent.trim() ?? "";
            if (/^-?\d[\d.]*,\d\d\sTL/u.test(said))
              text.nodeValue = said.replace(/\d[\d.]*,\d\d/u, "1.234.567,89");
            // A count under such a heading ("3 çeşit") stays one.
            else if (/^\d/u.test(said)) continue;
            else if (label.startsWith("Açıklama")) text.nodeValue = long;
            else if (new RegExp(named, "u").test(label)) text.nodeValue = name;
          }
        }
      }
    },
    { long: LONG, name: NAME, named: NAMED }
  );

/** The rows say again what they said: the next step finds them by it. */
const putBack = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const { kept } = globalThis as unknown as { kept: [Node, string][] };
    for (const [text, said] of kept) text.nodeValue = said;
  });

/**
 * The tables whose last column of money is cut at the edge of what is seen of them: a sum nobody reads without scrolling sideways. So is one its own cell cuts.
 */
const cutSums = (page: Page): Promise<{ cut: string[]; count: number }> =>
  page.evaluate(() => {
    // "1.200,00 TL borçlu" is money too.
    const money = /\d,\d{2}(?:\s(?:TL|USD|EUR|GBP|g))?(?:\s\p{L}+)?$/u;
    const isSeen = (element: Element): boolean =>
      element instanceof HTMLElement && element.offsetParent !== null;
    /** The right edge of what is seen of a cell: the nearest boxes that cut it, and the window. */
    const edgeOf = (cell: Element): number => {
      let edge = innerWidth;
      for (let box = cell.parentElement; box; box = box.parentElement)
        if (/auto|scroll|hidden|clip/u.test(getComputedStyle(box).overflowX))
          edge = Math.min(edge, box.getBoundingClientRect().right);
      return edge;
    };
    let count = 0;
    const cut = [...document.querySelectorAll("table")]
      .filter(isSeen)
      .flatMap((table) => {
        const heads = [...table.querySelectorAll("thead th")];
        const sums = [
          ...table.querySelectorAll<HTMLElement>("tbody td"),
        ].filter((cell) => money.test(cell.innerText.trim()));
        const last = sums.reduce<Element | null>(
          (found, cell) =>
            found === null ||
            cell.getBoundingClientRect().right >
              found.getBoundingClientRect().right
              ? cell
              : found,
          null
        );
        if (last === null) return [];
        count += 1;
        const over = last.getBoundingClientRect().right - edgeOf(last);
        const head = heads[(last as HTMLTableCellElement).cellIndex];
        return [
          ...(over > 0.5
            ? [`${head?.textContent ?? "?"}: ${String(Math.round(over))} px`]
            : []),
          ...sums
            .filter((cell) => cell.scrollWidth > cell.clientWidth + 1)
            .map((cell) => `${cell.innerText.trim()}: cut in its cell`),
        ];
      });
    return { cut, count };
  });
/** How many tables of money each host had. */
const sums = { people: 0, animals: 0, plans: 0 };
/** The page has what it asked for: nothing is loading any more, nothing failed, no sum is cut. */
const isLoaded = async (
  page: Page,
  kind: HostKind,
  name: string
): Promise<void> => {
  // What the click opened has had the time to ask.
  await page.waitForTimeout(250);
  await expect(page.locator('[aria-busy="true"]:visible'), name).toHaveCount(0);
  await expect.soft(failed(page), name).toHaveCount(0);
  await fill(page);
  const { cut, count } = await cutSums(page);
  await putBack(page);
  sums[kind] += count;
  expect.soft(cut, name).toEqual([]);
};

/** Whose accounts a host keeps: every one of them is opened, not the first alone. */
const ACCOUNTS: Readonly<
  Record<HostKind, readonly (readonly [string, RegExp])[]>
> = {
  people: [
    ["Danışanlar", /^Tümü/],
    ["Kurumlar", /^Kurumlar/],
  ],
  animals: [
    ["Hayvanlar", /^Tümü/],
    ["Hayvanlar", /^Sahipler/],
    ["Kurumlar", /^Kurumlar/],
  ],
  plans: [
    ["Danışanlar", /^Tümü/],
    ["Kurumlar", /^Kurumlar/],
  ],
};
const openAccounts = async (page: Page, kind: HostKind): Promise<void> => {
  for (const [item, listTab] of ACCOUNTS[kind]) {
    const rows = page.getByRole("main").locator("tbody tr:visible");
    const toList = async (): Promise<void> => {
      await menu(page, item);
      await tab(page, listTab);
      await rows.first().waitFor();
    };
    await toList();
    const count = await rows.count();
    for (let index = 0; index < count; index += 1) {
      await toList();
      const row = rows.nth(index);
      const name = (await row.innerText()).replaceAll(/\s+/gu, " ");
      await row.getByRole("cell").first().click();
      await tab(page, /^Hesap/);
      await isLoaded(page, kind, `${item}, ${name}: Hesap`);
    }
  }
};

/** Opens every page of a host and every tab of it, in the smallest window it is used in. */
const openAll = async (page: Page, kind: HostKind): Promise<void> => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await passFirstStart(page, { company: "Demir Klinik", isSample: true });
  for (const [view, open] of Object.entries({
    ...WAYS,
    ...OTHER_WAYS[kind],
  })) {
    if (open == null) continue;
    await test.step(view, async () => {
      await open(page);
      // A name in its row opens the file instead, which loads just as well.
      if (view === "plan")
        await expect(
          page.getByRole("heading", { name: /Tedavi planı|Dönem planı/ })
        ).toBeVisible();
      await isLoaded(page, kind, view);
      const tabs = await page.getByRole("tab").allInnerTexts();
      for (const [index, name] of tabs.entries()) {
        await page.getByRole("tab").nth(index).click();
        await isLoaded(page, kind, `${view}: ${name}`);
      }
    });
  }
  await test.step("every account", () => openAccounts(page, kind));
  // The tables of money were there to be measured.
  console.log(
    `${kind}: ${String(sums[kind])} tables of money measured at 1280x720`
  );
  expect(sums[kind]).toBeGreaterThan(15);
};

for (const kind of ["animals", "plans"] as const)
  test(`every page of the host of ${kind} loads, no sum of it cut`, async () => {
    test.setTimeout(10 * 60_000);
    const { app, page } = await launchHost({ kind });
    await openAll(page, kind);
    await app.close();
  });

test("every page and every tab of it loads", async () => {
  test.setTimeout(10 * 60_000);
  const { app, page } = await launchHost();
  await openAll(page, "people");
  // ORTAK section 15: every program of the engine has the three, from the one settings screen.
  await test.step("the settings every program has", async () => {
    const main = page.getByRole("main");
    await settings(page, "Belge seçenekleri");
    for (const choice of ["Logo", "Telefon", "İmza alanı"])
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

test("saved long names leave the amounts of the files, the till and a statement in sight", async () => {
  const { app, page } = await launchHost();
  page.setDefaultTimeout(10_000);
  await page.setViewportSize({ width: 1280, height: 720 });
  await passFirstStart(page, { company: "Demir Klinik", isSample: true });
  const { id: client } = await op<{ id: string }>(page, "party.enroll", {
    client: { name: NAME, phone: "0532 111 22 33" },
  });
  const { accountId: account } = await op<{ accountId: string }>(
    page,
    "party.open",
    { client }
  );
  for (const description of [LONG, NAME])
    await op(page, "party.charge", { account, amount: AMOUNT, description });
  await op(page, "billing.collect", {
    account,
    amount: AMOUNT,
    method: "cash",
    note: LONG,
  });
  const main = page.getByRole("main");
  const look = async (where: string, words: string): Promise<void> => {
    await expect(
      main
        .locator("tbody tr:visible")
        .filter({ hasText: words })
        .filter({ hasText: "1.234.567,89" })
        .first()
    ).toBeVisible();
    await page.waitForTimeout(400);
    await page.screenshot({ path: test.info().outputPath(`${where}.png`) });
    expect.soft((await cutSums(page)).cut, where).toEqual([]);
  };
  await menu(page, "Danışanlar");
  await tab(page, /^Tümü/);
  await main.getByRole("searchbox").first().fill("Küçükosmanoğulları");
  await look("list", NAME);
  await openRow(page, new RegExp(NAME, "u"));
  await tab(page, /^Hesap/);
  await look("statement", LONG);
  await menu(page, "Tahsilat ve kasa");
  await tab(page, /^Kasa/);
  await look("till", NAME);
  await app.close();
});
