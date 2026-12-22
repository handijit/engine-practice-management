import type { HelpArticle } from "@handijitcom/app-kit/react";
import type { PracticeProgramDefinition } from "@handijitcom/engine-practice-management";

import { subjectOf } from "./menu";
import type { Route } from "./routes";

const small = (text: string): string => text.toLocaleLowerCase("tr-TR");

/** The help panel's articles (TASARIM section 11): one per main task, the open screen's first. */
const helpOf = (
  program: PracticeProgramDefinition
): readonly HelpArticle<Route>[] => {
  const subject = subjectOf(program);
  const list = program.term(`${subject}.plural`);
  const one = small(program.term(subject));
  return [
    {
      id: "new-client",
      title: `Yeni ${one} kaydetmek`,
      summary: `${list} > Yeni ${one}: kimlik, iletişim, aydınlatma.`,
      body: (
        <p>
          {list} ekranında Yeni {one} düğmesine basın. Adımları doldurun; boş
          bıraktığınız dosya numarasını program verir. Son adımda aydınlatma
          metnini yazdırıp verdiğinizi işaretleyin.
        </p>
      ),
      keywords: ["yeni", "kayıt", "dosya", "ön kayıt"],
      screens: ["clients", "today"],
      route: { view: "new-client" },
    },
    {
      id: "consent",
      title: "Aydınlatma ve rıza almak, geri çekmek",
      summary: "Dosya > Rıza: metni yazdırın, cevabı kaydedin.",
      body: (
        <p>
          Aydınlatma bilgilendirmedir, açık rıza ayrı bir izindir; her biri ayrı
          kâğıttır. Rıza sekmesinde metni yazdırın, imzalatın ve cevabı
          kaydedin. Kişi vazgeçerse Geri çek&apos;e basın: eski kayıt silinmez,
          yanına yenisi yazılır. Metinleri Ayarlar &gt; Aydınlatma ve rıza
          metinleri&apos;nde yayınlarsınız.
        </p>
      ),
      keywords: ["kvkk", "rıza", "aydınlatma", "onam", "imza"],
      screens: ["clients"],
      route: { view: "settings", section: "consents" },
    },
    {
      id: "forms",
      title: "Form doldurmak ve ölçüm girmek",
      summary: "Dosya > Form doldur; ölçümler Formlar ve ölçümler sekmesinde.",
      body: (
        <p>
          Dosyada Form doldur&apos;a basıp formu seçin. Yarım kaydedip sonra
          sürdürebilirsiniz; Tamamla dediğiniz form kilitlenir. Ölçüm gir ile
          kilo ya da tahlil gibi değerleri yazın; olağan aralığın dışındaki
          değer işaretlenir. Kendi formlarınızı Ayarlar &gt; Formlar ve
          ölçümler&apos;de hazırlarsınız.
        </p>
      ),
      keywords: ["form", "ölçüm", "ölçek", "tahlil", "şablon"],
      screens: ["clients", "settings"],
      route: { view: "settings", section: "forms" },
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
          konu yeniden sorulur.
        </p>
      ),
      keywords: ["birleştir", "çift kayıt", "mükerrer"],
      screens: ["clients"],
      route: { view: "clients" },
    },
    {
      id: "disposal",
      title: "Kişisel veriyi imha etmek",
      summary:
        "Dosya > Kişisel veriyi imha et ya da Ayarlar > Saklama ve imha.",
      body: (
        <p>
          Saklama sürenizi ve dayanağını hukuk danışmanınıza sorup Ayarlar &gt;
          Saklama ve imha&apos;ya yazın; süresi dolanlar orada listelenir. Borç
          ya da ödemesi olan dosyada rakamlar kalır, kişi bilgisi kaldırılır.
          İmha geri alınmaz; tutanağında ad yazmaz.
        </p>
      ),
      keywords: ["imha", "sil", "saklama", "anonim", "kvkk"],
      screens: ["settings", "clients"],
      route: { view: "settings", section: "retention" },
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
