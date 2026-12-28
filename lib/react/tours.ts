import { lowerText } from "@handijitcom/engine-practice-management";
import { tourTargets } from "@handijitcom/app-kit/react";
import type { GuidedTour } from "@handijitcom/app-kit/react";
import type { PracticeProgramDefinition } from "@handijitcom/engine-practice-management";

import { menuOf, searchTextOf, SETTINGS_ITEM, subjectOf } from "./menu";
import type { Route } from "./routes";
import type { SectorPage } from "./slots";

const { action, listRow, menu, search, tab } = tourTargets;

type MenuId = PracticeProgramDefinition["menu"][number];

/**
 * The guided tours (TASARIM section 11) in the program's own words: the general one first, which
 * the first start offers and which stops at every item of the sidebar, then one for each main task (ux section 3). A tour of a menu item the
 * program does not have is left out.
 */
const toursOf = (
  program: PracticeProgramDefinition,
  pages: readonly SectorPage[] = []
): readonly GuidedTour<Route>[] => {
  const { term } = program;
  const subject = subjectOf(program);
  const one = lowerText(term(subject));
  const work = lowerText(term("encounter"));
  const items = menuOf(program, pages);
  const has = (id: MenuId): boolean => program.menu.includes(id);
  /** What the general tour says at each menu item; it stops at every one the program has. */
  const about: Readonly<Record<MenuId, string>> = {
    today:
      "Bugünkü randevular, bekleyenler, aranacaklar ve geciken ödemeler burada. Bir kutuya tıklayınca listesi açılır.",
    calendar:
      "Günün ve haftanın randevuları. Boş saate tıklayınca randevu verilir; randevu sürüklenerek taşınır.",
    reception:
      "Gelenler sıra numarasıyla burada bekler; içeri alınan ve biten kendi sekmesindedir.",
    clients: `Her ${one} için bir sayfa: geçmişi, planları, belgeleri, borcu ve rızaları.`,
    plans:
      "Hazırlanan, süren ve biten planların hepsi. Bir plana tıklayınca sayfası açılır.",
    labwork:
      "Laboratuvara giden işler: gönderilen, geciken ve gelen kendi sekmesindedir.",
    stock:
      "Ürünler, partileri ve son kullanma tarihleri. Azalan ürün kendi sekmesinde görünür.",
    followups: `${term("control.time")} gelenler ve uzun süredir gelmeyenler; arayınca sonucunu yazarsınız.`,
    billing:
      "Ödenmemiş ücretler, taksitler, tahsilatlar, faturalar ve kasa. Gün sonu da buradadır.",
    commission:
      "Çalışanların ay ay hakedişi. Bir aya tıklayınca dökümü açılır.",
    services:
      "Hizmetlerinizin süresi ve fiyatı. Randevu ve ücret buradan okunur.",
    staff: "Çalışanlarınızın listesi. Buradaki adlar randevu verirken seçilir.",
    institutions: "Anlaşmalı kurumlar ve karşıladıkları tutarlar.",
    forms: "Doldurduğunuz formların ve ölçümlerin hazır tanımları.",
    privacy: "Aydınlatma ve rıza metinleriniz ile saklama süreleri.",
    reports:
      "Gelir, randevu ve öteki dökümler. Bir rapora tıklayınca açılır; dönemini üstünden seçersiniz.",
  };
  const tour = (
    needs: MenuId,
    each: GuidedTour<Route>
  ): readonly GuidedTour<Route>[] => (has(needs) ? [each] : []);
  return [
    {
      id: "general",
      title: "Programı tanıyın",
      summary: "Bölümler ve günlük işin sırası.",
      steps: [
        ...items.map(({ id, label, route }) => ({
          id,
          target: menu(label),
          title: label,
          content:
            pages.find((page) => page.id === id)?.about ?? about[id as MenuId],
          route,
        })),
        {
          id: "settings",
          target: menu("Ayarlar"),
          title: "Ayarlar",
          content:
            "Firma bilgileriniz, belgelerin görünüşü, mesaj metinleri, yedekleme ve lisans burada.",
          route: SETTINGS_ITEM.route,
        },
        {
          id: "help",
          target: menu("Yardım"),
          title: "Yardım",
          content:
            "Bir işin nasıl yapıldığını buradan okursunuz; bu turu ve ötekileri istediğiniz an yeniden başlatırsınız.",
          route: { view: "today" },
        },
      ],
    },
    ...tour("clients", {
      id: "new-client",
      title: `Yeni ${one} kaydedin ve randevu verin`,
      summary: "Ad, telefon, aydınlatma; sonra ilk randevu.",
      steps: [
        {
          id: "add",
          target: action(`Yeni ${one}`),
          title: `Yeni ${one}`,
          content:
            "Adı ve telefonu yazın, aydınlatma metnini verdiğinizi işaretleyin. Gerisi “Diğer bilgiler”dedir; dosya numarası boş kalırsa program verir.",
          route: { view: "clients", tab: "all" },
        },
        {
          id: "book",
          target: listRow,
          title: "İlk randevuyu verin",
          content:
            "Açılan sayfada sıradaki adım “Randevu ver”dir. Hizmeti seçin, önerilen saatlerden birine basın.",
          route: { view: "clients", tab: "all" },
        },
      ],
    }),
    ...tour("calendar", {
      id: "see",
      title: `Gelen ${one} için ${work} açın`,
      summary: "Randevudan açın, yazın, bitirin.",
      steps: [
        {
          id: "arrive",
          target: menu(term("page.calendar")),
          title: "Randevuya tıklayın",
          content: `“${term("encounter")} aç”a basın; geldiği kendiliğinden yazılır. Form ve ölçümler ${work} sayfasındadır.`,
          route: { view: "calendar" },
        },
        {
          id: "close",
          target: listRow,
          title: "Bitirin",
          content: `${term("encounter")} sayfasında “Bitir”e basınca yapılan hizmetleri ve ${term("control.next").toLocaleLowerCase("tr")} gününü yazarsınız. Ücret kendiliğinden yazılır.`,
          route: { view: "clients", tab: "all" },
        },
      ],
    }),
    ...tour("calendar", {
      id: "move",
      title: "Randevuyu taşıyın",
      summary: "Sürükleyin ya da yeni günü seçin.",
      steps: [
        {
          id: "drag",
          target: menu(term("page.calendar")),
          title: "Sürükleyip bırakın",
          content:
            "Aynı hafta içinde randevuyu yeni saatine sürükleyin. Başka bir güne taşımak için randevuya tıklayıp “Taşı ya da değiştir”i seçin.",
          route: { view: "calendar" },
        },
        {
          id: "waitlist",
          target: tab("Bekleme listesi"),
          title: "Boşalan saat",
          content:
            "Yer açılınca aranmak isteyenler bekleme listesindedir; iptal ederken program onları da gösterir.",
          route: { view: "calendar", tab: "waitlist" },
        },
      ],
    }),
    ...tour("calendar", {
      id: "remind",
      title: "Randevuyu WhatsApp’tan hatırlatın",
      summary: "Metin hazır gelir, siz gönderirsiniz.",
      steps: [
        {
          id: "message",
          target: menu(term("page.calendar")),
          title: "Randevudan mesaj yazın",
          content:
            "Randevuya tıklayın, “Mesaj yaz”a basın. Metin hazır gelir; WhatsApp açılınca gönderirsiniz. Program kendiliğinden mesaj göndermez.",
          route: { view: "calendar" },
        },
        {
          id: "texts",
          target: menu("Ayarlar"),
          title: "Metinler sizin",
          content:
            "Hatırlatma ve öteki mesajların metinlerini Ayarlar > Mesaj metinleri’nde değiştirirsiniz.",
          route: { view: "settings", section: "messages" },
        },
      ],
    }),
    ...tour("followups", {
      id: "followup",
      title: `${term("control.time")} gelenleri arayın`,
      summary: "Arayın, sonucu ve randevuyu yazın.",
      steps: [
        {
          id: "list",
          target: tab(term("control.time")),
          title: term("control.time"),
          content: `${term("encounter")} bitirirken yazdığınız ${term("control.next").toLocaleLowerCase("tr")} günü gelince ad buraya düşer.`,
          route: { view: "followups", tab: "control" },
        },
        {
          id: "result",
          target: listRow,
          title: "Sonucu yazın",
          content:
            "Arayınca satırdaki “Sonuç yaz”a basın. Gelecekse satırın ⋯ menüsünden randevusunu verin.",
          route: { view: "followups", tab: "all" },
        },
      ],
    }),
    ...tour("billing", {
      id: "collect",
      title: "Ücreti tahsil edin",
      summary: "Ödenmemiş ücret, ödeme şekli, makbuz.",
      steps: [
        {
          id: "unpaid",
          target: tab("Ödenmemiş"),
          title: "Ödenmemiş ücretler",
          content:
            "Ücrete tıklayıp “Tahsil et”e basın. Tutar hazır gelir; nasıl ödendiğini seçin.",
          route: { view: "billing", tab: "unpaid" },
        },
        {
          id: "receipt",
          target: tab("Tahsilatlar"),
          title: "Makbuz",
          content:
            "Tahsil edince çıkan bildirimden makbuzu yazdırın. Eski makbuzlar Tahsilatlar’dan yeniden basılır.",
          route: { view: "billing", tab: "payments" },
        },
      ],
    }),
    ...tour("billing", {
      id: "invoice",
      title: "Faturayı kesin",
      summary: "Ücretten fatura, e-Fatura dosyası.",
      steps: [
        {
          id: "charge",
          target: tab("Ödenmemiş"),
          title: "Ücretten başlayın",
          content:
            "Ücrete tıklayıp “Fatura hazırla”ya basın. Taslak açılır; bakıp “Faturayı kes” dersiniz.",
          route: { view: "billing", tab: "unpaid" },
        },
        {
          id: "file",
          target: tab("Faturalar"),
          title: "e-Fatura dosyası",
          content:
            "Kesilen faturanın sayfasından e-Fatura XML dosyasını kaydedip GİB portalına ya da entegratörünüze yüklersiniz. Yanlış kesilen fatura aynı sayfadan iptal edilir.",
          route: { view: "billing", tab: "invoices" },
        },
      ],
    }),
    ...tour("billing", {
      id: "day-end",
      title: "Gün sonunu yapın",
      summary: "Kasayı sayın, farkı yazın, kapatın.",
      steps: [
        {
          id: "cash",
          target: action("Gün sonu yap"),
          title: "Kasayı kapatın",
          content:
            "Kasadaki parayı sayıp yazın. Fark varsa nedenini sorar; onaylayınca gün kapanır ve özeti yazdırılır.",
          route: { view: "billing", tab: "cash" },
        },
      ],
    }),
    {
      id: "history",
      title: "Geçmişi ve borcu bulun",
      summary: "Arama kutusuna adı yazın.",
      steps: [
        {
          id: "search",
          target: search(`${searchTextOf(program)} ara`),
          title: "Her yerden arayın",
          content: `Adın birkaç harfi, telefon ya da dosya numarası yeter. Sayfanın başında borç, sekmelerinde geçmiş ${lowerText(term("encounter.plural"))} ve ödemeler durur.`,
          route: { view: "today" },
        },
      ],
    },
    ...tour("reception", {
      id: "admit",
      title: "Randevusuz geleni kabul edin",
      summary: "Kim, kime, ne için; sıra fişi.",
      steps: [
        {
          id: "admit",
          target: action(`${term("client")} kabul et`),
          title: "Kabul edin",
          content:
            "Geleni seçip “Kabul et”e basın; sıra numarası verilir, fişi bildirimden yazdırılır. Hizmet yazarsanız ücreti hemen alabilirsiniz.",
          route: { view: "reception" },
        },
      ],
    }),
    ...tour("labwork", {
      id: "labwork",
      title: "Laboratuvara iş gönderin",
      summary: "Gönderin, dönünce maliyetini yazın.",
      steps: [
        {
          id: "send",
          target: action("Laboratuvara gönder"),
          title: "Gönderin",
          content:
            "Kimin işi olduğunu, laboratuvarı ve beklenen günü yazın. Prova randevusu bağlarsanız iş gelmeden onaylanmaz.",
          route: { view: "labwork" },
        },
        {
          id: "late",
          target: tab("Geciken"),
          title: "Gecikenler",
          content:
            "Beklenen günü geçenler buradadır. İş gelince satıra tıklayıp “Döndü”ye basın ve maliyetini yazın.",
          route: { view: "labwork", tab: "late" },
        },
      ],
    }),
    ...tour("stock", {
      id: "stock",
      title: "Stoğu tutun",
      summary: "Mal kabul, kullanım, sayım.",
      steps: [
        {
          id: "receive",
          target: action("Mal kabul yaz"),
          title: "Gelen malı yazın",
          content:
            "Tedarikçiyi ve gelen ürünleri yazın; lotla tutulan ürünün lot numarası ve son kullanma tarihi sorulur.",
          route: { view: "stock", tab: "receipts" },
        },
        {
          id: "usages",
          target: tab(term("usage.plural")),
          title: "Kimde ne kullanıldı",
          content: `${term("encounter")} bitince hizmetin malzemeleri kendiliğinden düşer. Bir lotun kimlerde kullanıldığını burada arayın.`,
          route: { view: "stock", tab: "usages" },
        },
      ],
    }),
  ];
};

export { toursOf };
