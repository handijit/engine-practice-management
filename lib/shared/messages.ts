import type { JsonValue } from "@handijitcom/data";

/** A ready text of Ayarlar › Mesaj metinleri, in app-kit's `MessageTextDefinition` shape. */
type MessageText = {
  readonly kind: string;
  readonly label: string;
  readonly setting: string;
  readonly marks: readonly string[];
};

/**
 * The program's ready texts (ORTAK section 13: the program sends nothing, the user presses Send
 * in WhatsApp). Every text also has {müşteri}, {firma} and {telefon}.
 */
const MESSAGE_TEXTS: readonly MessageText[] = Object.freeze([]);

/** Every setting's value until the user changes it. */
const SETTING_DEFAULTS: Readonly<Record<string, JsonValue>> = Object.freeze({
  // A practice whose people are not under a duty of secrecy (KVKK art. 6/3-e) needs the
  // person's consent to keep health data at all.
  "consent.healthProfession": true,
  // An appointment given up fewer hours before is a late one.
  "calendar.cancelHours": 24,
});

export type { MessageText };
export { MESSAGE_TEXTS, SETTING_DEFAULTS };
