import type { HelpArticle } from "@handijitcom/app-kit/react";
import type { PracticeProgramDefinition } from "@handijitcom/engine-practice-management";

import { lowerText } from "@handijitcom/engine-practice-management";

import { subjectOf } from "./menu";
import type { Route } from "./routes";

/** The help panel's articles (TASARIM section 11): one per main task, the open screen's first. */
const helpOf = (
  program: PracticeProgramDefinition
): readonly HelpArticle<Route>[] => {
  const subject = subjectOf(program);
  const list = program.term(`${subject}.plural`);
  const one = lowerText(program.term(subject));
  const work = program.term("encounter");
  const calendar = program.term("page.calendar");
  const calls = program.term("page.followups");
  /** An article of a menu item, when the program has it. */
  const of = (
    needs: PracticeProgramDefinition["menu"][number],
    article: HelpArticle<Route>
  ): readonly HelpArticle<Route>[] =>
    program.menu.includes(needs) ? [article] : [];
  return [
    {
      id: "new-client",
      title: `Yeni ${one} kaydetmek`,
      summary: `${list} > Yeni ${one}: ad, telefon, aydınlatma; tek ekran.`,
      body: (
        <p>
          {list} ekranında Yeni {one} düğmesine basın. Adı ve telefonu yazın,
          aydınlatma metnini verdiğinizi işaretleyip Dosyayı aç&apos;a basın.
          Adres, kurum ve benzerleri Diğer bilgiler&apos;dedir; boş bıraktığınız
          dosya numarasını program verir.
        </p>
      ),
      keywords: ["yeni", "kayıt", "dosya", "ön kayıt"],
      screens: ["clients", "today"],
      route: { view: "new-client" },
    },
    ...of("calendar", {
      id: "booking",
      title: "Randevu vermek, taşımak, iptal etmek",
      summary: `${calendar}: boş saate tıklayın ya da Randevu ver'e basın.`,
      body: (
        <p>
          Hizmeti seçince uygun saatler çıkar; birine basıp kaydedin. Randevuyu
          sürükleyerek taşır, tıklayıp gelmedi ya da iptal olarak
          işaretlersiniz; {work} açılınca geldi kendiliğinden yazılır. İptal
          edince bekleme listesinde o saate uyanlar gösterilir.
          Hatırlatılacaklar, yarından bir sonraki açık gününüze kadar olan
          randevuları gösterir; cuma günü pazartesi de çıkar. Çalışma saatleri
          ve geç iptal ücreti {calendar} &gt; Kurallar&apos;dadır.
        </p>
      ),
      keywords: ["randevu", "takvim", "iptal", "taşı", "bekleme", "hatırlat"],
      screens: ["calendar", "today"],
      route: { view: "calendar" },
    }),
    ...of("calendar", {
      id: "encounter",
      title: `${work} yazmak ve bitirmek`,
      summary: `Randevu > ${work} aç; bitirince ücreti yazılır.`,
      body: (
        <p>
          Randevuya ya da dosyaya tıklayıp {lowerText(work)} açın. Notları ve
          formları yazın, Bitir&apos;e basıp yapılanları ve{" "}
          {lowerText(program.term("control.next"))} gününü girin. Bitince kayıt
          kilitlenir; yanlış yazdıysanız düzeltme ekleyin, ilk hali de durur.
        </p>
      ),
      keywords: ["not", "muayene", "seans", "bitir", "kilit", "düzeltme"],
      screens: ["encounter", "calendar", "clients"],
      route: { view: "calendar" },
    }),
    ...of("reception", {
      id: "reception",
      title: "Randevusuz geleni sıraya almak",
      summary: "Kabul: kabul edin, içeri alın, bitirin.",
      body: (
        <p>
          Kabul et düğmesiyle geleni seçin; bugünkü randevusu varsa
          kendiliğinden bağlanır. Sıra numarası verilir, fişini
          yazdırabilirsiniz. Görülmeden giderse satırına tıklayıp Görülmeden
          ayrıldı&apos;yı seçin; masada yazılan ücret geri alınır.
        </p>
      ),
      keywords: ["sıra", "kabul", "bekleyen", "fiş"],
      screens: ["reception"],
      route: { view: "reception" },
    }),
    ...(!program.plans.isPriced
      ? []
      : of("plans", {
          id: "plans",
          title: "Tedavi planı ve teklif hazırlamak",
          summary: `${list} > dosya > plan: kalemler, karar, randevu.`,
          body: (
            <p>
              Plana yapılacak hizmetleri ekleyin, teklifini yazdırıp verin.
              Kabul edilince kalemler işlenmeye hazır olur; yapılan kalemin
              ücreti son aşaması bitince yazılır. Ödemeyi taksitlere
              bölebilirsiniz.
            </p>
          ),
          keywords: ["plan", "teklif", "taksit", "karar"],
          screens: ["plans", "plan"],
          route: { view: "plans" },
        })),
    ...of("labwork", {
      id: "labwork",
      title: "Laboratuvar işini izlemek",
      summary: "Laboratuvar: gönderin, geciken işi arayın, dönünce yazın.",
      body: (
        <p>
          Laboratuvara gönder düğmesiyle işi ve beklenen günü yazın. Günü geçen
          iş Geciken sekmesine ve Bugün ekranına düşer. İş dönünce maliyetini
          yazın; laboratuvara borcunuz o zaman oluşur.
        </p>
      ),
      keywords: ["laboratuvar", "protez", "prova", "ölçü"],
      screens: ["labwork"],
      route: { view: "labwork" },
    }),
    ...of("stock", {
      id: "stock",
      title: "Stok, lot ve son kullanma tarihi",
      summary: "Stok: mal kabul, kullanım, sayım.",
      body: (
        <p>
          Gelen malı Mal kabuller sekmesinde yazın. Hizmetin malzemeleri iş
          bitince kendiliğinden düşer. Son kullanma tarihi yaklaşan lotlar
          Lotlar sekmesindedir; bozulanı ürünün sayfasındaki Stoktan düş ile
          çıkarın. Sayım için ⋯ menüsünden Sayım yap&apos;ı seçin.
        </p>
      ),
      keywords: ["stok", "lot", "son kullanma", "sayım", "mal kabul"],
      screens: ["stock", "product"],
      route: { view: "stock" },
    }),
    ...of("followups", {
      id: "followups",
      title: `${program.term("control.dat")} çağırmak`,
      summary: `${calls}: arayın, sonucunu yazın.`,
      body: (
        <p>
          Bitirirken yazdığınız {lowerText(program.term("control.day"))} gelince
          ad {calls} listesine düşer; uzun süredir gelmeyenler de buradadır.
          Arayınca sonucu yazın ya da randevusunu verin. Kaç gün sonra listeye
          düşeceğini {calls} &gt; Kurallar&apos;da değiştirirsiniz.
        </p>
      ),
      keywords: ["takip", "kontrol", "ara", "hatırlat"],
      screens: ["followups"],
      route: { view: "followups" },
    }),
    ...of("billing", {
      id: "collect",
      title: "Tahsilat, iade ve gün sonu",
      summary: "Tahsilat ve kasa: ödenmemiş ücretler, kasa, gün sonu.",
      body: (
        <p>
          Ücrete tıklayıp Tahsil et&apos;e basın; kısmi ödeme de alabilirsiniz.
          Yanlış tahsilatı Tahsilatlar sekmesinden geri alın, kaydı silinmez.
          Akşam Kasa sekmesinde Gün sonu yap ile parayı sayın; fark varsa nedeni
          sorulur.
        </p>
      ),
      keywords: ["ödeme", "tahsilat", "iade", "kasa", "gün sonu", "borç"],
      screens: ["billing", "day-end"],
      route: { view: "billing" },
    }),
    ...of("billing", {
      id: "invoice",
      title: "Fatura ya da serbest meslek makbuzu",
      summary: "Ücretten Fatura hazırla; e-Fatura dosyasını siz yüklersiniz.",
      body: (
        <p>
          Ücrete tıklayıp Fatura hazırla&apos;ya basın. Fatura alıcısı ödeyenle
          dolu gelir; şirkete ya da yakına kesilecekse değiştirin, borç ödeyende
          kalır. Hangi belgeyi kestiğinizi Tahsilat ve kasa &gt;
          Kurallar&apos;da seçersiniz. Program belgeyi GİB&apos;e göndermez:
          e-Fatura dosyasını kaydedip portala ya da entegratörünüze yüklersiniz.
          Yanlış kesilen faturayı kendi sayfasından iptal edin: listede “İptal”
          diye kalır, ücret ve ödeme değişmez, doğru alıcıya yeniden kesersiniz.
          İade faturası, hizmet geri alındığında kesilir.
        </p>
      ),
      keywords: ["fatura", "makbuz", "e-fatura", "gib", "iptal", "yanlış"],
      screens: ["invoice", "billing"],
      route: { view: "billing", tab: "invoices" },
    }),
    ...of("commission", {
      id: "commission",
      title: "Hakediş hesaplamak ve ödemek",
      summary: "Hakediş: ayı hesaplayın, onaylayın, ödeyin.",
      body: (
        <p>
          Personelin payını kendi sayfasındaki Hakediş sekmesinde yazın.
          Hakediş&apos;te ayın hakedişini hesaplayın, satırları denetleyin,
          onaylayıp ödeyin. Onaylanan dönem bir daha değişmez.
        </p>
      ),
      keywords: ["hakediş", "prim", "pay", "personel"],
      screens: ["commission", "employee"],
      route: { view: "commission" },
    }),
    {
      id: "consent",
      title: "Aydınlatma ve rıza almak, geri çekmek",
      summary: "Dosya > Rıza: metni yazdırın, cevabı kaydedin.",
      body: (
        <p>
          Aydınlatma bilgilendirmedir, açık rıza ayrı bir izindir; her biri ayrı
          kâğıttır. Rıza sekmesinde metni yazdırın, imzalatın ve cevabı
          kaydedin. Kişi vazgeçerse Geri çek&apos;e basın: eski kayıt silinmez,
          yanına yenisi yazılır. Metinleri KVKK &gt; Metinler sekmesinde
          yayınlarsınız.
        </p>
      ),
      keywords: ["kvkk", "rıza", "aydınlatma", "onam", "imza"],
      screens: ["clients", "privacy"],
      route: { view: "privacy", tab: "texts" },
    },
    {
      id: "forms",
      title: "Form doldurmak ve ölçüm girmek",
      summary: "Dosya > Form doldur; ölçümler Formlar ve ölçümler sekmesinde.",
      body: (
        <p>
          Dosyada Form doldur&apos;a basıp formu seçin. Yarım kaydedip sonra
          sürdürebilirsiniz; Tamamla dediğiniz form kilitlenir. Ölçüm gir ile
          kilo ya da tahlil gibi değerleri yazın; ölçüm tipine aralık
          yazdıysanız değerin yanında durur, program karşılaştırmaz. Kendi
          formlarınızı Formlar ve ölçümler sayfasında hazırlarsınız.
        </p>
      ),
      keywords: ["form", "ölçüm", "ölçek", "tahlil", "şablon"],
      screens: ["clients", "forms"],
      route: { view: "forms" },
    },
    {
      id: "merge",
      title: "Aynı kişinin iki dosyasını birleştirmek",
      summary: "Dosya > Diğer işlemler > Aynı kaydı birleştir.",
      body: (
        <p>
          Kalacak dosyayı açıp Diğer işlemler&apos;den Aynı kaydı
          birleştir&apos;i seçin. Belgeler, formlar, ölçümler, borç ve ödemeler
          kalan dosyada toplanır. Birinde rıza verilmiş, ötekinde verilmemişse o
          konu yeniden sorulur. Yanlış dosyayı birleştirdiyseniz Diğer
          işlemler&apos;den Birleştirmeyi geri al&apos;ı seçin; kalan dosyaya
          yeni kayıt yazıldıysa geri alınmaz.
        </p>
      ),
      keywords: ["birleştir", "çift kayıt", "mükerrer"],
      screens: ["clients"],
      route: { view: "clients" },
    },
    {
      id: "disposal",
      title: "Kişisel veriyi imha etmek",
      summary: "Dosya > Kişisel veriyi imha et ya da KVKK > Süresi dolanlar.",
      body: (
        <p>
          Saklama sürenizi ve dayanağını hukuk danışmanınıza sorup KVKK &gt;
          Kurallar sekmesine yazın; süresi dolanlar aynı sayfada listelenir.
          Borç ya da ödemesi olan dosyada rakamlar kalır, kişi bilgisi
          kaldırılır. İmha geri alınmaz; tutanağında ad yazmaz.
        </p>
      ),
      keywords: ["imha", "sil", "saklama", "anonim", "kvkk"],
      screens: ["privacy", "clients"],
      route: { view: "privacy" },
    },
    {
      id: "privacy",
      title: "Dosyalarınızı kim görebilir?",
      summary: "Programda giriş yoktur; bilgisayarı açan dosyaları görür.",
      body: (
        <p>
          Bu programda kullanıcı adı ve parola yoktur. Bilgisayarınıza parola
          koyun, masadan kalkarken ekranı kilitleyin. Dosyalar diskte ve yedekte
          şifrelidir; başka bilgisayarda ancak kurtarma kodunuzla açılır.
          Kurtarma kodunu yazıp bilgisayardan ayrı bir yerde saklayın.
        </p>
      ),
      keywords: ["parola", "giriş", "şifre", "kurtarma kodu", "gizlilik"],
      screens: ["settings", "today"],
      route: { view: "settings", section: "backup" },
    },
    {
      id: "backup",
      title: "Yedek almak ve geri yüklemek",
      summary:
        "Ayarlar > Yedekleme: otomatik yedek, şimdi yedek al, geri yükle.",
      body: (
        <p>
          Program her gün bir kez ve kapanırken yedek alır. Ayarlar &gt;
          Yedekleme&apos;den hemen yedek alabilir, bir USB belleği ikinci klasör
          seçebilir ve eski bir yedeği geri yükleyebilirsiniz.
        </p>
      ),
      keywords: ["yedek", "geri yükle", "usb"],
      screens: ["settings"],
      route: { view: "settings", section: "backup" },
    },
  ];
};

export { helpOf };
