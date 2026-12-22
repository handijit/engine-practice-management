// The design standard's acceptance gates (TASARIM section 12) on the built host, with
// @handijitcom/qa: every screen, tab and dialog in both themes and the size set, of people's files
// and of animals'. The report goes to host/qa-report.
import { join } from "node:path";

import {
  assertQaPassed,
  defineQa,
  electronHooks,
  runQa,
} from "@handijitcom/qa";
import type { QaPage } from "@handijitcom/qa";
import { test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { PROGRAM } from "../program";
import { click, menu, more, openRow, settings, tab } from "./drive";
import { launchHost, launchReadOnlyHost, passFirstStart } from "./launch";

/** qa hands its structural page; the program's page is Playwright's. */
const asPage = (page: QaPage): Page => page as unknown as Page;
type Dialog = { name: string; open: (page: QaPage) => Promise<void> };

const section = (name: string, dialogs: readonly string[] = []) => ({
  name: `Ayarlar: ${name}`,
  open: (page: QaPage) => settings(asPage(page), name),
  dialogs: dialogs.map(pressed),
});
/** A page of the menu on some of its tabs, with the dialogs those tabs open. */
const menuPage = (
  item: string,
  tabs: readonly string[],
  ...dialogs: readonly string[]
) => ({
  name: `${item}: ${tabs.join(", ")}`,
  open: async (page: QaPage): Promise<void> => {
    await menu(asPage(page), item);
    await tab(asPage(page), new RegExp(`^${String(tabs[0])}`, "u"));
  },
  tabs,
  dialogs: dialogs.map(pressed),
});
const pressed = (name: string): Dialog => ({
  name,
  open: (page) => click(asPage(page), name),
});
const act = (name: string): Dialog => ({
  name,
  open: (page) => more(asPage(page), name),
});
const row = (name: string, text: RegExp): Dialog => ({
  name,
  open: (page) => openRow(asPage(page), text),
});
/** Opens the page of a row in a list of the menu, on its tab. */
const listed =
  (item: string, listTab: RegExp, text: RegExp) =>
  async (page: QaPage): Promise<void> => {
    await menu(asPage(page), item);
    await tab(asPage(page), listTab);
    await openRow(asPage(page), text);
  };
const FILE_TABS = ["Özet", "Formlar ve ölçümler", "Belgeler", "Hesap", "Rıza"];

/** Every screen of the engine; the read-only turn opens no dialog, its ways in are greyed. */
const peopleRoutes = ({ hasDialogs }: { readonly hasDialogs: boolean }) =>
  [
    { name: "Bugün", open: { menu: "Bugün" } },
    {
      name: "Danışanlar",
      open: { menu: "Danışanlar" },
      tabs: ["Aktif", "Ön kayıt", "Pasif", "Borçlular", "Gruplar", "Tümü"],
    },
    {
      name: "Danışan",
      open: listed("Danışanlar", /^Tümü/, /Ayşe Yılmaz/),
      tabs: FILE_TABS,
      dialogs: [
        act("Bilgileri düzenle"),
        act("İletişimi düzenle"),
        act("Form doldur"),
        act("Ölçüm gir"),
        act("Aynı kaydı birleştir"),
        act("Kişisel veriyi imha et"),
        act("Boş dosyayı sil"),
      ],
    },
    {
      name: "Çocuk danışan",
      open: listed("Danışanlar", /^Tümü/, /Deniz Arslan/),
    },
    ...(hasDialogs
      ? [
          {
            name: "Yeni danışan",
            open: async (page: QaPage) => {
              await menu(asPage(page), "Danışanlar");
              await click(asPage(page), "Yeni danışan");
            },
          },
          {
            name: "Rıza kararı",
            open: async (page: QaPage) => {
              await listed("Danışanlar", /^Tümü/, /Ayşe Yılmaz/)(page);
              await tab(asPage(page), /^Rıza/);
            },
            dialogs: [pressed("Kararı yaz")],
          },
          {
            name: "İşlem rıza formu",
            open: async (page: QaPage) => {
              await listed("Danışanlar", /^Tümü/, /Ayşe Yılmaz/)(page);
              await tab(asPage(page), /^Rıza/);
              await click(asPage(page), "İşlem rıza formu");
            },
          },
        ]
      : []),
    {
      name: "Yarım form",
      open: async (page: QaPage) => {
        await listed("Danışanlar", /^Tümü/, /Ayşe Yılmaz/)(page);
        await tab(asPage(page), /^Formlar/);
        await openRow(asPage(page), /Yarım/);
      },
      tabs: ["Yanıtlar", "Öncekilerle karşılaştır"],
    },
    {
      name: "Uzman",
      open: listed("Personel", /^Tümü/, /Elif Demir/),
      tabs: ["Bilgiler", "Danışanlar"],
      dialogs: [
        act("Bilgileri düzenle"),
        act("Çalışma saatlerini düzenle"),
        act("İşten ayrıldı"),
      ],
    },
    {
      name: "Hizmet",
      open: listed("Hizmetler ve paketler", /^Hizmetler/, /Küçük girişim/),
      tabs: ["Bilgiler", "Onam metinleri"],
      dialogs: [act("Bilgileri düzenle"), act("Gereken belgeler ve durum")],
    },
    {
      name: "Kurum",
      open: listed("Kurumlar", /^Kurumlar/, /Güven Sigorta .*Sigorta 1$/),
      tabs: ["Bilgiler", "Hesap"],
      dialogs: [act("Bilgileri düzenle")],
    },
    {
      name: "Form şablonu",
      open: listed("Formlar ve ölçümler", /^Form şab/, /Başvuru formu/),
      tabs: ["Sorular", "Puanlar"],
      dialogs: [
        pressed("Soru ekle"),
        row("Seçenekli soru", /Uyku/),
        row("Ölçek sorusu", /Ağrı/),
        pressed("Yayınla"),
        act("Adını ve türünü düzenle"),
      ],
    },
    menuPage("Hizmetler ve paketler", ["Hizmetler"], "Yeni hizmet"),
    menuPage("Hizmetler ve paketler", ["Paketler"], "Yeni paket"),
    menuPage(
      "Hizmetler ve paketler",
      ["Fiyat listeleri"],
      "Yeni fiyat listesi"
    ),
    menuPage("Personel", ["Çalışan", "Ayrılan", "Tümü"], "Yeni uzman"),
    menuPage("Personel", ["Branşlar"], "Yeni branş"),
    menuPage("Kurumlar", ["Kurumlar"], "Yeni kurum"),
    menuPage("Kurumlar", ["Katkı payı kuralları"], "Yeni katkı payı kuralı"),
    menuPage("Formlar ve ölçümler", ["Form şablonları"], "Yeni form şablonu"),
    menuPage("Formlar ve ölçümler", ["Ölçüm tipleri"], "Yeni ölçüm tipi"),
    menuPage("Formlar ve ölçümler", ["Tanı listesi"], "Yeni tanı"),
    menuPage("Formlar ve ölçümler", ["Dosya alanları"]),
    menuPage("KVKK", ["Süresi dolanlar", "İmha tutanakları"]),
    menuPage("KVKK", ["Metinler"], "Tamamla ve yayınla", "Yeni metin"),
    menuPage("KVKK", ["Kurallar"], "Yeni saklama kuralı"),
    { name: "Raporlar", open: { menu: "Raporlar" } },
    section("Kurum bilgisi"),
    section("İçe ve dışa aktarma"),
    section("Örnek veri"),
    section("Yedekleme"),
    section("Lisans"),
  ].map((route) => (hasDialogs ? route : { ...route, dialogs: undefined }));

const animalRoutes = [
  { name: "Bugün", open: { menu: "Bugün" } },
  {
    name: "Hayvanlar",
    open: { menu: "Hayvanlar" },
    tabs: ["Aktif", "Borçlular", "Sahipler", "Tümü"],
  },
  {
    name: "Yeni hayvan",
    open: async (page: QaPage) => {
      await menu(asPage(page), "Hayvanlar");
      await click(asPage(page), "Yeni hayvan");
    },
  },
  {
    name: "Hayvan",
    open: listed("Hayvanlar", /^Tümü/, /Pamuk/),
    tabs: FILE_TABS,
    dialogs: [act("Bilgileri düzenle"), act("Kişisel veriyi imha et")],
  },
  {
    name: "Sahip",
    open: listed("Hayvanlar", /^Sahipler/, /Ayşe Yılmaz/),
    tabs: ["Bilgiler", "Hesap"],
    dialogs: [act("Bilgileri düzenle"), act("İletişimi düzenle")],
  },
];

/** Where a tile of Bugün lands: the list its number counts. */
const targetsOf = (list: string): Record<string, string> => ({
  "Ön kayıt 1 Listeyi gör →": list,
  "Ön kayıt 0 Listeyi gör →": list,
  "Geciken ödeme 0 Listeyi gör →": list,
  "Saklama süresi dolan 0 Listeyi gör →": "KVKK",
});

type Host = Awaited<ReturnType<typeof launchReadOnlyHost>>;
type Gate = {
  readonly routes: readonly object[];
  readonly folder: string;
  readonly check: "buttons" | "tour";
};

const gate = async (
  { app, page }: Host,
  { routes, folder, check }: Gate
): Promise<void> => {
  const report = await runQa(
    page,
    defineQa({
      app: { name: PROGRAM.name, surface: "desktop", ...electronHooks(app) },
      routes: routes as never,
      targets: targetsOf(
        folder.startsWith("animals") ? "Hayvanlar" : "Danışanlar"
      ),
      // What a button does depends on neither theme nor size.
      ...(check === "buttons"
        ? { viewports: [{ width: 1280, height: 800 }], themes: ["light"] }
        : {}),
    }),
    { out: join(import.meta.dirname, "../qa-report", folder), checks: [check] }
  );
  await app.close();
  assertQaPassed(report);
};

const openPeople = async (): Promise<Host> => {
  const host = await launchHost();
  await passFirstStart(host.page, { company: "Demir Klinik", isSample: true });
  return host;
};
const openAnimals = async (): Promise<Host> => {
  const host = await launchHost({ isAnimals: true });
  await passFirstStart(host.page, {
    company: "Demir Veteriner",
    isSample: true,
  });
  return host;
};

const PEOPLE = peopleRoutes({ hasDialogs: true });
/** Pressing buttons changes the data: a few screens at a time, each on a sample of its own. */
const GROUP = 4;

test("QA gates of people's files", async () => {
  test.setTimeout(30 * 60_000);
  await gate(await openPeople(), {
    routes: PEOPLE,
    folder: "people",
    check: "tour",
  });
});

for (let from = 0; from < PEOPLE.length; from += GROUP) {
  const routes = PEOPLE.slice(from, from + GROUP);
  test(`QA buttons: ${routes.map(({ name }) => name).join(", ")}`, async () => {
    test.setTimeout(30 * 60_000);
    await gate(await openPeople(), {
      routes,
      folder: `people-buttons-${from / GROUP}`,
      check: "buttons",
    });
  });
}

for (const check of ["tour", "buttons"] as const)
  test(`QA ${check} of animals' files`, async () => {
    test.setTimeout(30 * 60_000);
    await gate(await openAnimals(), {
      routes: animalRoutes,
      folder: `animals-${check}`,
      check,
    });
  });

test("QA gates of the read-only program", async () => {
  test.setTimeout(30 * 60_000);
  await gate(await launchReadOnlyHost("Demir Klinik"), {
    routes: peopleRoutes({ hasDialogs: false }),
    folder: "read-only",
    // Which of its buttons are greyed is the shell test's.
    check: "tour",
  });
});
