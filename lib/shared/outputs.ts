/** Each output's name, on screen and as a file, by the code a page asks for it with. */
const OUTPUT_NAMES: Readonly<Record<string, string>> = Object.freeze({
  notice: "Aydınlatma metni",
  consent: "Açık rıza formu",
  "procedure-consent": "Bilgilendirme ve rıza formu",
  "client-card": "Dosya dökümü",
  "account-statement": "Hesap dökümü",
  receipt: "Tahsilat makbuzu",
  invoice: "Fatura",
  quote: "Teklif",
  "institution-statement": "Kurum dönem dökümü",
  "commission-statement": "Hakediş dökümü",
  "cash-close": "Gün sonu tutanağı",
  "lab-form": "Laboratuvar iş formu",
  "queue-slip": "Sıra fişi",
  "prescription-note": "Reçete notu",
  "info-note": "Bilgi notu",
  plan: "Plan",
  "appointment-card": "Randevu bilgisi",
  "day-list": "Gün listesi",
  "call-list": "Arama listesi",
  "session-sheet": "Seans föyü",
  form: "Form",
  "scale-summary": "Ölçek sonuç özeti",
  handover: "Devir tutanağı",
  "disposal-report": "Kişisel veri imha tutanağı",
});

export { OUTPUT_NAMES };
