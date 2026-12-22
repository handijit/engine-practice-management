/** A ready wording the user completes and publishes (Ayarlar › Aydınlatma ve rıza metinleri). */
type ConsentDraft = {
  /** The topic, as domain-privacy keeps it; one wording at a time is in force for it. */
  readonly code: string;
  readonly kind: "notice" | "consent";
  readonly title: string;
  readonly text: string;
};

/** The topic of the notice every person is given (KVKK art. 10). */
const NOTICE_CODE = "kvkk";
/** The consent a practice without a duty of secrecy needs to keep health data at all. */
const HEALTH_DATA_CODE = "saglik-verisi";

const RIGHTS = `Haklarınız (6698 sayılı Kanun, madde 11): Bize başvurarak;
- verinizin işlenip işlenmediğini öğrenebilir, işlenmişse bilgi isteyebilirsiniz,
- neden işlendiğini ve amacına uygun kullanılıp kullanılmadığını öğrenebilirsiniz,
- yurt içinde ya da yurt dışında kimlere aktarıldığını öğrenebilirsiniz,
- eksik ya da yanlış verinin düzeltilmesini isteyebilirsiniz,
- kanundaki koşullar oluşmuşsa silinmesini ya da yok edilmesini isteyebilirsiniz,
- düzeltme ve silmenin, verinin aktarıldığı kişilere bildirilmesini isteyebilirsiniz,
- yalnız otomatik sistemlerle yapılan bir inceleme sonucunda aleyhinize çıkan sonuca itiraz edebilirsiniz,
- kanuna aykırı işleme yüzünden zarar gördüyseniz zararınızın giderilmesini isteyebilirsiniz.

Başvurunuzu yukarıdaki adrese yazılı olarak yapabilirsiniz.`;

type NoticeRows = {
  readonly data: string;
  readonly basis: string;
  readonly method: string;
  readonly receivers: string;
};

const noticeText = ({ data, basis, method, receivers }: NoticeRows): string =>
  [
    "Veri sorumlusu: {kurum}, {adres}, {telefon}",
    `Hangi verileriniz: ${data}`,
    `Neden ve hangi hukuki sebeple: ${basis}`,
    `Nasıl topluyoruz: ${method}`,
    `Kimlerle, neden paylaşıyoruz: ${receivers}`,
    RIGHTS,
  ].join("\n\n");

/** The texts of a practice whose clients are people. */
const CONSENT_DRAFTS: readonly ConsentDraft[] = Object.freeze([
  {
    code: NOTICE_CODE,
    kind: "notice",
    title: "Aydınlatma metni",
    text: noticeText({
      data: "Kimlik ve iletişim bilgileriniz; sağlık bilgileriniz (şikâyet, öykü, muayene, ölçüm, tanı, tetkik, tedavi ve görüşme kayıtları); randevu, ödeme ve borç kayıtlarınız; yakınınızın ya da velinin adı ve telefonu.",
      basis:
        "Teşhis, tedavi ve bakım hizmetini, sır saklama yükümlülüğü altındaki kişilerce yürütmek (KVKK md. 6/3-e). Randevu ve ücret işini yürütmek (md. 5/2-c). Fatura ve sağlık mevzuatının istediği kayıt (md. 5/2-ç). Alacak ve hukuki savunma (md. 5/2-e, 6/3-d).",
      method:
        "Sizden, yakınınızdan, getirdiğiniz belgelerden ve muayeneden; form ve bilgisayar kaydıyla.",
      receivers:
        "Kanunen yetkili sağlık kurumu ve kuruluşu; istediğiniz laboratuvar ya da sevk edildiğiniz hekim; anlaşmalı kurumunuz; Gelir İdaresi Başkanlığı ve mali müşavir (yalnız fatura bilgisi).",
    }),
  },
  {
    code: HEALTH_DATA_CODE,
    kind: "consent",
    title: "Sağlık verisi",
    text: "sağlık bilgilerimin, bana sunulan danışmanlığı yürütmek için {kurum} tarafından kaydedilmesine",
  },
  {
    code: "fotograf-yayimi",
    kind: "consent",
    title: "Fotoğrafın yayımı",
    text: "{çekim tarihi} tarihinde çekilen, kimliğimi gizleyen fotoğrafımın {yayın yeri} yerinde yayımlanmasına",
  },
  {
    code: "egitim-sunumu",
    kind: "consent",
    title: "Eğitim ve bilimsel sunum",
    text: "kaydımın adım ve kimliğim yazılmadan {etkinlik} sunumunda kullanılmasına",
  },
  {
    code: "yakina-bilgi",
    kind: "consent",
    title: "Yakına bilgi",
    text: "sağlık durumum hakkında {yakının adı} adlı kişiye bilgi verilmesine",
  },
  {
    code: "seans-kaydi",
    kind: "consent",
    title: "Seans kaydı",
    text: "görüşmemin ses ya da görüntü kaydının {kayıt amacı} için alınmasına ve {saklama süresi} sonra silinmesine",
  },
]);

/** The texts of a practice whose clients are animals: the data is the owner's. */
const ANIMAL_CONSENT_DRAFTS: readonly ConsentDraft[] = Object.freeze([
  {
    code: NOTICE_CODE,
    kind: "notice",
    title: "Aydınlatma metni",
    text: noticeText({
      data: "Sahibin kimlik ve iletişim bilgileri; hayvanın kaydı; randevu, ödeme ve borç kayıtları.",
      basis:
        "Hizmeti yürütmek (KVKK md. 5/2-c); fatura ve hayvan sağlığı kayıtları (md. 5/2-ç); alacağı izlemek (md. 5/2-e).",
      method: "Sahipten ve muayeneden; form ve bilgisayar kaydıyla.",
      receivers:
        "Yetkili tarım ve orman müdürlüğü; laboratuvar; Gelir İdaresi Başkanlığı ve mali müşavir.",
    }),
  },
]);

/** What every text may name; the printout fills them. */
const TEXT_MARKS = Object.freeze(["kurum", "adres", "telefon"] as const);

/** A text's own blanks (`{yayın yeri}`): asked for when it is printed or given. */
const blanksOf = (text: string): string[] => [
  ...new Set(
    [...text.matchAll(/\{([^{}\n]+)\}/g)]
      .map(([, mark]) => mark as string)
      .filter((mark) => !(TEXT_MARKS as readonly string[]).includes(mark))
  ),
];

/** The text with its marks filled; a mark without a value stays as it is written. */
const fillMarks = (
  text: string,
  values: Readonly<Record<string, string>>
): string =>
  text.replace(/\{([^{}\n]+)\}/g, (whole, mark: string) =>
    (values[mark] ?? "") === "" ? whole : (values[mark] as string)
  );

export type { ConsentDraft };
export {
  ANIMAL_CONSENT_DRAFTS,
  blanksOf,
  CONSENT_DRAFTS,
  fillMarks,
  HEALTH_DATA_CODE,
  NOTICE_CODE,
  TEXT_MARKS,
};
