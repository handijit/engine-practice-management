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
import { click, leaveTo, more, openRow, settings, tab } from "./drive";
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
    await leaveTo(asPage(page), item);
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
    await leaveTo(asPage(page), item);
    await tab(asPage(page), listTab);
    await openRow(asPage(page), text);
  };
const FILE_TABS = ["Özet", "Formlar ve ölçümler", "Belgeler", "Hesap", "Rıza"];
const WORK_TABS = [...FILE_TABS, "Görüşmeler", "Planlar"];
/** The page a way of its own leads to: a list's row, then what is pressed there. */
const then =
  (
    first: (page: QaPage) => Promise<void>,
    next: (page: Page) => Promise<void>
  ) =>
  async (page: QaPage): Promise<void> => {
    await first(page);
    await next(asPage(page));
  };
const at = (item: string, listTab?: RegExp) => async (page: QaPage) => {
  await leaveTo(asPage(page), item);
  if (listTab !== undefined) await tab(asPage(page), listTab);
};

/** What is done with the files: the calendar, the work written, the plans, the money, the stock. */
const workRoutes = [
  {
    name: "Takvim",
    open: at("Takvim"),
    tabs: ["Randevular", "Bekleme listesi", "Odalar ve cihazlar", "Kurallar"],
    dialogs: [pressed("Randevu ver")],
  },
  menuPage("Takvim", ["Bekleme listesi"], "Bekleyen ekle"),
  {
    name: "Bekleyen",
    open: at("Takvim", /^Bekleme/),
  },
  {
    // On its own: the list's buttons take the one who waits off it.
    name: "Bekleyeni düzenle",
    open: then(at("Takvim", /^Bekleme/), (page) =>
      page
        .getByRole("row", { name: /Deniz/ })
        .getByRole("button", { name: "Düzenle" })
        .click()
    ),
  },
  {
    name: "Takvim: Ay",
    open: then(at("Takvim", /^Randevular/), (page) =>
      page.getByRole("radio", { name: "Ay" }).click()
    ),
  },
  menuPage("Takvim", ["Odalar ve cihazlar"], "Yeni oda ya da cihaz"),
  {
    name: "Görüşme",
    open: then(listed("Danışanlar", /^Tümü/, /Ayşe Yılmaz/), async (page) => {
      await tab(page, /^Görüşmeler/);
      await openRow(page, /Kontrol/);
    }),
    tabs: ["Not", "Tanı ve ilaç", "Formlar ve ölçümler"],
    dialogs: [act("Randevu ver"), act("Ek not yaz"), act("Yeniden aç")],
  },
  {
    name: "Açık görüşme",
    open: then(listed("Danışanlar", /^Tümü/, /Deniz Arslan/), async (page) => {
      await more(page, "Görüşme aç");
    }),
    tabs: ["Not", "Tanı ve ilaç", "Formlar ve ölçümler"],
    dialogs: [
      pressed("Bitir"),
      act("Form doldur"),
      act("Ölçüm gir"),
      act("İptal et"),
    ],
  },
  menuPage(
    "Planlar",
    ["Sunulan", "Kısmen kabul", "Bekletilen", "Tümü"],
    "Yeni plan"
  ),
  {
    name: "Plan",
    open: listed("Planlar", /^Tümü/, /Tedavi planı/),
    tabs: ["Kalemler", "Hedefler", "Teklifler"],
    dialogs: [act("Bilgileri düzenle")],
  },
  menuPage(
    "Kabul",
    ["Bekleyen", "İçeride", "Bugün biten", "Tümü"],
    "Danışan kabul et"
  ),
  menuPage(
    "Laboratuvar",
    ["Laboratuvarda", "Geciken", "Dönen", "Tümü"],
    "Laboratuvara gönder"
  ),
  menuPage(
    "Stok",
    ["Ürünler", "Azalanlar", "Lotlar", "Mal kabuller", "Kullanımlar"],
    "Yeni ürün"
  ),
  menuPage("Stok", ["Kullanımlar"], "Kullanım yaz"),
  menuPage("Stok", ["Ürün türleri"], "Yeni ürün türü"),
  {
    name: "Ürün",
    open: listed("Stok", /^Ürünler/, /Örnek aşı/),
    dialogs: [act("Stoktan düş")],
  },
  { name: "Gelen mal", open: listed("Stok", /^Mal kabuller/, /Ege Ecza/) },
  {
    name: "Mal kabul",
    open: then(at("Stok", /^Mal kabuller/), (page) =>
      click(page, "Mal kabul yaz")
    ),
  },
  {
    name: "Sayım",
    open: then(at("Stok", /^Ürünler/), (page) => more(page, "Sayım yap")),
  },
  menuPage("Takip", ["Tümü", "Kurallar"]),
  menuPage("Takip", ["Tümü"], "Takip ekle"),
  menuPage(
    "Tahsilat ve kasa",
    ["Ödenmemiş", "Taksitler", "Tahsilatlar", "Faturalar", "Kasa"],
    "Ücret yaz"
  ),
  menuPage("Tahsilat ve kasa", ["Masraf türleri", "Kurallar"]),
  {
    name: "Ücret",
    open: at("Tahsilat ve kasa", /^Ödenmemiş/),
    dialogs: [row("Ücret", /TL/)],
  },
  {
    name: "Kurum dökümü",
    open: then(at("Tahsilat ve kasa", /^Ödenmemiş/), (page) =>
      more(page, "Kurum dökümü")
    ),
  },
  {
    name: "Gün sonu",
    open: then(at("Tahsilat ve kasa", /^Kasa/), (page) =>
      click(page, "Gün sonu yap")
    ),
  },
  {
    name: "Geçmiş gün sonları",
    open: then(at("Tahsilat ve kasa", /^Kasa/), (page) =>
      more(page, "Geçmiş gün sonları")
    ),
  },
  { name: "Hakediş", open: at("Hakediş") },
  {
    name: "Ayın hakedişi",
    open: then(at("Hakediş"), (page) => click(page, "Ayın hakedişini hesapla")),
  },
  { name: "Yardım", open: at("Yardım") },
];

/** Every screen of the engine; the read-only turn opens no dialog, its ways in are greyed. */
const peopleRoutes = ({ hasDialogs }: { readonly hasDialogs: boolean }) =>
  [
    { name: "Bugün", open: at("Bugün") },
    {
      name: "Danışanlar",
      open: at("Danışanlar"),
      tabs: ["Aktif", "Ön kayıt", "Pasif", "Borçlular", "Gruplar", "Tümü"],
    },
    {
      name: "Danışan",
      open: listed("Danışanlar", /^Tümü/, /Ayşe Yılmaz/),
      tabs: WORK_TABS,
      dialogs: [
        act("Bilgileri düzenle"),
        act("Fatura bilgileri ve önceki borç"),
        act("Form doldur"),
        act("Ölçüm gir"),
        act("Aynı kaydı birleştir"),
        act("Kişisel veriyi imha et"),
      ],
    },
    {
      name: "Boş dosya",
      open: listed("Danışanlar", /^Tümü/, /Kemal Aydın/),
      dialogs: [act("Boş dosyayı sil")],
    },
    {
      name: "Çocuk danışan",
      open: then(listed("Danışanlar", /^Tümü/, /Deniz Arslan/), (page) =>
        tab(page, /^Özet/)
      ),
    },
    ...(hasDialogs
      ? [
          {
            name: "Yeni danışan",
            open: async (page: QaPage) => {
              await leaveTo(asPage(page), "Danışanlar");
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
    },
    {
      // On its own: the answers' buttons complete the form.
      name: "Yarım formu karşılaştır",
      open: async (page: QaPage) => {
        await listed("Danışanlar", /^Tümü/, /Ayşe Yılmaz/)(page);
        await tab(asPage(page), /^Formlar/);
        await openRow(asPage(page), /Yarım/);
        await tab(asPage(page), /^Öncekilerle karşılaştır/);
      },
    },
    {
      name: "Uzman",
      open: listed("Personel", /^Tümü/, /Elif Demir/),
      tabs: ["Bilgiler", "Danışanlar", "İzinler", "Hakediş"],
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
      dialogs: [
        act("Bilgileri düzenle"),
        act("Gereken belgeler ve durum"),
        act("Kullanılan malzeme"),
      ],
    },
    {
      name: "Kurum",
      open: listed("Kurumlar", /^Kurumlar/, /Güven Sigorta/),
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
    { name: "Raporlar", open: at("Raporlar") },
    section("Kurum bilgisi"),
    section("İçe ve dışa aktarma"),
    section("Örnek veri"),
    section("Yedekleme"),
    section("Lisans"),
  ].map((route) => (hasDialogs ? route : { ...route, dialogs: undefined }));

const animalRoutes = [
  { name: "Bugün", open: at("Bugün") },
  {
    name: "Hayvanlar",
    open: at("Hayvanlar"),
    tabs: ["Aktif", "Borçlular", "Sahipler", "Tümü"],
  },
  {
    name: "Yeni hayvan",
    open: async (page: QaPage) => {
      await leaveTo(asPage(page), "Hayvanlar");
      await click(asPage(page), "Yeni hayvan");
    },
  },
  {
    name: "Hayvan",
    open: listed("Hayvanlar", /^Tümü/, /Pamuk/),
    tabs: WORK_TABS,
    dialogs: [act("Bilgileri düzenle"), act("Kişisel veriyi imha et")],
  },
  {
    name: "Pet otel",
    open: at("Takvim", /^Pet otel/),
    dialogs: [
      pressed("Yer ayır"),
      {
        name: "Kalan hayvan",
        open: (page: QaPage) =>
          asPage(page)
            .getByTestId("stay-board")
            .getByText("Minnoş")
            .first()
            .click(),
      },
    ],
  },
  {
    name: "Sahip",
    open: listed("Hayvanlar", /^Sahipler/, /Ayşe Yılmaz/),
    tabs: ["Bilgiler", "Hesap"],
    dialogs: [act("Bilgileri düzenle")],
  },
];

/** A practice that gives plans without a price: a school's education plan, a dietitian's. */
const givenPlanRoutes = [
  menuPage("Planlar", ["Sürüyor", "Hazırlanan", "Biten", "Tümü"], "Yeni plan"),
  {
    name: "Verilmiş plan",
    open: listed("Planlar", /^Sürüyor/, /Dönem planı/),
    tabs: ["Hedefler", "Önceki hâlleri"],
    dialogs: [act("Planı değiştir")],
  },
  {
    name: "Hazırlanan plan",
    open: listed("Planlar", /^Tümü/, /Hazırlanan plan/),
    dialogs: [act("Bilgileri düzenle")],
  },
  {
    name: "Ölçümler",
    open: then(listed("Danışanlar", /^Tümü/, /Ayşe Yılmaz/), (page) =>
      tab(page, /^Ölçümler/)
    ),
    dialogs: [pressed("Ölçüm gir")],
  },
  {
    name: "İlaçsız görüşme",
    open: then(listed("Danışanlar", /^Tümü/, /Deniz Arslan/), (page) =>
      more(page, "Görüşme aç")
    ),
    tabs: ["Not", "Tanı", "Formlar ve ölçümler"],
  },
];

/**
 * Where Bugün's tiles and waiting items land, whatever number they say: it follows the hour and
 * what was pressed before.
 */
const targetsOf = (files: string): Record<string, string> => {
  const lands: readonly (readonly [RegExp, string])[] = [
    [/^Bugünkü randevu \d+/u, "Takvim"],
    [/^(?:Bekleyen|Sıra) \d+/u, "Kabul"],
    [/^Aranacak \d+/u, "Takip"],
    [/^(?:Ön kayıt|Geciken ödeme) \d+/u, files],
    [/^Saklama süresi dolan \d+/u, "KVKK"],
    [/^\d+ (?:ürün azaldı|lotu kontrol edin)$/u, "Stok"],
    [/^\d+ dosyanın saklama süresi doldu$/u, "KVKK"],
    [/^Laboratuvar: Ölçü kalıbı$/u, "Laboratuvar"],
    // The strip at the foot of the window.
    [/^Alacak [\d•−-]/u, files],
    [/^(?:Banka|Kasa) [\d•−-]/u, "Tahsilat ve kasa"],
  ];
  return new Proxy<Record<string, string>>(
    {},
    {
      get: (_, label) => lands.find(([said]) => said.test(String(label)))?.[1],
    }
  );
};

type Route = {
  readonly name: string;
  readonly open: (page: QaPage) => Promise<void>;
  readonly tabs?: readonly string[] | undefined;
};
/** A page stays in its tab as it was left: a route begins on the first of its own tabs. */
const fromFirstTab = (route: Route): Route => {
  const [first] = route.tabs ?? [];
  return first === undefined
    ? route
    : {
        ...route,
        open: then(route.open, (page) =>
          tab(page, new RegExp(`^${first}`, "u"))
        ),
      };
};

type Host = Awaited<ReturnType<typeof launchReadOnlyHost>>;
type Gate = {
  readonly routes: readonly Route[];
  readonly folder: string;
  readonly check: "buttons" | "tour" | "typing";
};

const gate = async (
  { app, page }: Host,
  { routes, folder, check }: Gate
): Promise<void> => {
  const report = await runQa(
    page,
    defineQa({
      app: { name: PROGRAM.name, surface: "desktop", ...electronHooks(app) },
      routes: routes.map(fromFirstTab) as never,
      // A till's money that went out is signed; it is no account's debt.
      rules: {
        balanceExempt: routes.flatMap(({ name }) =>
          String(name).startsWith("Tahsilat ve kasa") ? [String(name)] : []
        ),
      },
      targets: targetsOf(
        folder.startsWith("animals") ? "Hayvanlar" : "Danışanlar"
      ),
      // What a button does, and a letter typed, depends on neither theme nor size.
      ...(check === "tour"
        ? {}
        : { viewports: [{ width: 1280, height: 800 }], themes: ["light"] }),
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
const openPlans = async (): Promise<Host> => {
  const host = await launchHost({ kind: "plans" });
  await passFirstStart(host.page, { company: "Demir Merkezi", isSample: true });
  return host;
};
const openAnimals = async (): Promise<Host> => {
  const host = await launchHost({ kind: "animals" });
  await passFirstStart(host.page, {
    company: "Demir Veteriner",
    isSample: true,
  });
  return host;
};

const PEOPLE = [...peopleRoutes({ hasDialogs: true }), ...workRoutes];
/** Pressing buttons changes the data: a few screens at a time, each on a sample of its own. */
const GROUP = 2;
/** What another screen's buttons use up is pressed on a sample nobody has touched. */
const ALONE = ["Bekleyeni düzenle", "Yarım formu karşılaştır"];
const GROUPS = PEOPLE.reduce<Route[][]>((groups, route) => {
  const last = groups.at(-1);
  const isAlone = [route, ...(last ?? [])].some(({ name }) =>
    ALONE.includes(String(name))
  );
  if (last === undefined || isAlone || last.length === GROUP)
    groups.push([route]);
  else last.push(route);
  return groups;
}, []);

for (const [name, routes] of [
  ["files", peopleRoutes({ hasDialogs: true })],
  ["work", workRoutes],
] as const)
  for (const check of ["tour", "typing"] as const)
    test(`QA ${check} of people's ${name}`, async () => {
      test.setTimeout(60 * 60_000);
      await gate(await openPeople(), {
        routes,
        folder: `people-${name}-${check}`,
        check,
      });
    });

for (const [index, routes] of GROUPS.entries()) {
  test(`QA buttons: ${routes.map(({ name }) => name).join(", ")}`, async () => {
    test.setTimeout(30 * 60_000);
    await gate(await openPeople(), {
      routes,
      folder: `people-buttons-${index}`,
      check: "buttons",
    });
  });
}

for (const check of ["tour", "typing", "buttons"] as const) {
  test(`QA ${check} of animals' files`, async () => {
    test.setTimeout(30 * 60_000);
    await gate(await openAnimals(), {
      routes: animalRoutes,
      folder: `animals-${check}`,
      check,
    });
  });
  test(`QA ${check} of plans without a price`, async () => {
    test.setTimeout(30 * 60_000);
    await gate(await openPlans(), {
      routes: givenPlanRoutes,
      folder: `plans-${check}`,
      check,
    });
  });
}

/** Ayarlar has its own way in; the kinds whose list is not a menu item of their name. */
const openImport = async (page: QaPage): Promise<void> => {
  await settings(asPage(page), "İçe ve dışa aktarma");
  await click(asPage(page), "İçe aktarmayı başlat");
};
const listTab = (item: string, name: RegExp) => async (page: QaPage) => {
  await leaveTo(asPage(page), item);
  await tab(asPage(page), name);
};
const IMPORTS = {
  open: openImport,
  // A measure's code is a specName; an animal's owner and a product's group are the sample's.
  values: {
    "forms.measure-type": { code: "qa_kod" },
    "catalog.product": { group: "İlaç" },
    "party.animal": { owner: "Ayşe Yılmaz" },
  },
  lists: {
    // Each on its own tab: a page stays on the one a tour or the kind before it left open.
    "party.client": listTab("Danışanlar", /^Tümü/),
    "party.animal": listTab("Hayvanlar", /^Tümü/),
    "party.institution": listTab("Kurumlar", /^Kurumlar/),
    "staff.employee": listTab("Personel", /^Tümü/),
    "services.service": listTab("Hizmetler ve paketler", /^Hizmetler/),
    "catalog.product": listTab("Stok", /^Ürünler/),
    "forms.measure-type": listTab("Formlar ve ölçümler", /^Ölçüm/),
    "forms.code": listTab("Formlar ve ölçümler", /^Tanı/),
    "party.owner": listTab("Hayvanlar", /^Sahipler/),
  },
};

/** What is pressed once, in one theme and size: every guided tour and every import. */
for (const [name, open] of [
  ["people", openPeople],
  ["animals", openAnimals],
] as const)
  test(`QA guided tours and imports of ${name}`, async () => {
    test.setTimeout(30 * 60_000);
    const { app, page } = await open();
    const report = await runQa(
      page,
      defineQa({
        app: { name: PROGRAM.name, surface: "desktop", ...electronHooks(app) },
        routes: [{ name: "Bugün", open: { menu: "Bugün" } }],
        viewports: [{ width: 1280, height: 800 }],
        themes: ["light"],
        tours: { open: at("Yardım") },
        imports: IMPORTS,
      }),
      {
        out: join(import.meta.dirname, `../qa-report/${name}-tours`),
        checks: ["tours", "imports"],
      }
    );
    await app.close();
    assertQaPassed(report);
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
