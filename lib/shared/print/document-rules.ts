import type { DocumentChoiceRules } from "@handijitcom/doc-template";

/** A paper that stays in the practice, or whose words are its whole point: no note under it. */
const NO_NOTE: DocumentChoiceRules = Object.freeze({ note: "never" });

/**
 * What the company may switch on each printed output (Ayarlar › Belge seçenekleri, ORTAK §15), by
 * its code. The signature boxes stay where the paper is there to be signed: a notice, a consent, a
 * record of what was handed over or destroyed, a session's sheet. VAT is
 * said under the lines of an invoice and a quote, always: there is nothing to choose about it.
 * An output that is not here, a sector's own, follows doc-template's defaults or its `choices`.
 */
const DOCUMENT_RULES: Readonly<Record<string, DocumentChoiceRules>> =
  Object.freeze({
    notice: NO_NOTE,
    consent: NO_NOTE,
    "procedure-consent": NO_NOTE,
    "client-card": NO_NOTE,
    "account-statement": {},
    receipt: { signs: "on" },
    invoice: {},
    quote: {},
    "institution-statement": {},
    "commission-statement": { note: "never", signs: "on" },
    "cash-close": NO_NOTE,
    "lab-form": { note: "never", signs: "on" },
    "queue-slip": NO_NOTE,
    "prescription-note": { signs: "on" },
    "info-note": { signs: "on" },
    plan: { signs: "on" },
    "appointment-card": {},
    "day-list": NO_NOTE,
    "call-list": NO_NOTE,
    "session-sheet": NO_NOTE,
    form: NO_NOTE,
    "scale-summary": NO_NOTE,
    handover: NO_NOTE,
    "disposal-report": NO_NOTE,
    report: NO_NOTE,
  } satisfies Record<string, DocumentChoiceRules>);

export { DOCUMENT_RULES };
