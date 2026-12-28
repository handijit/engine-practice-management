import { VAT_RATE_SETTING } from "@handijitcom/app-kit";
import type { JsonValue } from "@handijitcom/data";
import { BANK_ACCOUNTS_SETTING } from "@handijitcom/engine-kit";
import type { TextRef } from "@handijitcom/engine-kit";

import type { PracticeProgramDefinition } from "./program";
import { ENGINE_TERMS } from "./terms";

/** A ready text of Ayarlar › Mesaj metinleri, in app-kit's `MessageTextDefinition` shape. */
type MessageText = {
  readonly kind: string;
  readonly label: TextRef;
  readonly setting: string;
  readonly marks: readonly string[];
};

/** What a text about an appointment fills; none names a service, a finding or a diagnosis. */
const VISIT = ["tarih", "saat", "uzman"];

/**
 * The program's ready texts (ORTAK section 13: the program sends nothing, the user presses Send
 * in WhatsApp). Every text also has {müşteri}, {firma} and {telefon}.
 */
const MESSAGE_TEXTS: readonly MessageText[] = Object.freeze([
  {
    kind: "appointment",
    label: "Randevu teyidi",
    setting: "messaging.text.appointment",
    marks: VISIT,
  },
  {
    kind: "appointmentReminder",
    label: "Randevu hatırlatması",
    setting: "messaging.text.appointmentReminder",
    marks: VISIT,
  },
  {
    kind: "followup",
    label: { term: "control.time" },
    setting: "messaging.text.followup",
    marks: ["tarih"],
  },
  {
    kind: "call",
    label: "Arama",
    setting: "messaging.text.call",
    marks: [],
  },
  {
    kind: "waitlist",
    label: "Boşalan saat",
    setting: "messaging.text.waitlist",
    marks: ["tarih", "saat"],
  },
  {
    kind: "documentExpiry",
    label: "Belge bitişi",
    setting: "messaging.text.documentExpiry",
    marks: ["belge", "tarih"],
  },
]);

/** The ready texts as a program says them, for app-kit's screens. */
const messageTextsOf = (
  text: (ref: TextRef) => string
): readonly (Omit<MessageText, "label"> & { readonly label: string })[] =>
  MESSAGE_TEXTS.map(({ label, ...each }) => ({ ...each, label: text(label) }));

/** The setting that keeps what the first start was answered. */
const SETUP_SETTING = "shell.setup";

/** %20, the general rate; a practice whose work is taxed otherwise writes its own. */
const DEFAULT_VAT_RATE = 2_000;

/** Every setting's value until the user changes it, in the program's words. */
const settingDefaultsOf = ({
  term,
  vatRate,
}: Pick<PracticeProgramDefinition, "term" | "vatRate">): Readonly<
  Record<string, JsonValue>
> => ({
  [VAT_RATE_SETTING]: vatRate,
  // Where the clients may pay to: printed under what they are asked to pay.
  [BANK_ACCOUNTS_SETTING]: [],
  // A practice whose people are not under a duty of secrecy (KVKK art. 6/3-e) needs the
  // person's consent to keep health data at all.
  "consent.healthProfession": true,
  [SETUP_SETTING]: [],
  // How far apart the hours offered and drawn stand.
  "calendar.slotMinutes": 15,
  // An appointment given up fewer hours before is a late one.
  "calendar.cancelHours": 24,
  // In kuruş; a late cancellation or an absence is charged only once the practice says how much.
  "calendar.lateCancelFee": 0,
  "calendar.noShowFee": 0,
  // How many days after the work it is to be paid; 0 is the same day.
  "billing.dueDays": 0,
  // The paper given for what is paid: the program's own invoice, or an e-SMM written elsewhere.
  "billing.paper": "invoice",
  "messaging.text.appointment":
    "Merhaba {müşteri}, {tarih} günü saat {saat} için randevunuz oluşturuldu. Uzmanınız: {uzman}. {firma} {telefon}",
  "messaging.text.appointmentReminder":
    "Merhaba {müşteri}, {tarih} günü saat {saat} randevunuzu hatırlatırız. Gelemeyecekseniz bize yazın. {firma} {telefon}",
  "messaging.text.followup": `Merhaba {müşteri}, {tarih} için planlanan ${term("control.yours")} zamanı geldi. Uygun gününüzü yazarsanız randevu verelim. {firma} {telefon}`,
  // Says nothing of why: a reason may tell of the person's health.
  "messaging.text.call":
    "Merhaba {müşteri}, sizinle görüşmek istiyoruz. Uygun olduğunuzda bizi arayabilir ya da buraya yazabilirsiniz. {firma} {telefon}",
  "messaging.text.waitlist":
    "Merhaba {müşteri}, {tarih} günü saat {saat} için yer açıldı. Gelmek isterseniz bize yazın. {firma} {telefon}",
  "messaging.text.documentExpiry":
    "Merhaba {müşteri}, {belge} belgenizin süresi {tarih} günü bitiyor. Yenilediğinizde bize iletin. {firma} {telefon}",
});

const SETTING_DEFAULTS = Object.freeze(
  settingDefaultsOf({
    term: ENGINE_TERMS.of({}),
    vatRate: DEFAULT_VAT_RATE,
  })
);

export type { MessageText };
export {
  DEFAULT_VAT_RATE,
  MESSAGE_TEXTS,
  messageTextsOf,
  SETTING_DEFAULTS,
  settingDefaultsOf,
  SETUP_SETTING,
};
