import { defineRecord } from "@handijitcom/engine-kit";
import type { FieldMap } from "@handijitcom/engine-kit";

const NOTICE_KINDS = Object.freeze([
  { value: "notice", label: "Aydınlatma" },
  { value: "consent", label: "Açık rıza" },
] as const);

const CONSENT_CHANNELS = Object.freeze([
  { value: "signature", label: "İmza" },
  { value: "paper", label: "Islak imzalı kâğıt (taranmış)" },
  { value: "verbal", label: "Sözlü beyan" },
] as const);

/** What a decision came to, a merge's lapse included. */
const CONSENT_STATES = Object.freeze([
  { value: "acknowledged", label: "Bilgilendirildi" },
  { value: "given", label: "Rıza verdi" },
  { value: "refused", label: "Rıza vermedi" },
  { value: "withdrawn", label: "Geri çekti" },
  { value: "lapsed", label: "Yeniden sorulacak" },
] as const);

/** Rıza metni (`consent.notice`): a topic's wording; a changed text is a new version of it. */
const CONSENT_NOTICE = defineRecord({
  id: "consent_notice",
  module: "consent",
  class: "main",
  channel: "consent.notice",
  terms: { one: "consentText", many: "consentText.plural" },
  fields: {
    title: {
      kind: "text",
      label: "Konu",
      required: true,
      maxLength: 120,
      search: true,
    },
    notice_kind: {
      kind: "choice",
      label: "Tür",
      required: true,
      default: "consent",
      options: NOTICE_KINDS,
    },
    /** The ready text it was made from; one of the user's own gets a code by itself. */
    code: { kind: "text", label: "Kod", maxLength: 60 },
    text: {
      kind: "text",
      label: "Metin",
      required: true,
      multiline: true,
      maxLength: 20_000,
    },
    effective_on: { kind: "date", label: "Yürürlük" },
    revision: { kind: "integer", label: "Sürüm", readOnly: true },
  } as FieldMap,
  title: "title",
  list: {
    columns: [
      { field: "title" },
      { field: "notice_kind", sortable: false },
      { field: "revision", priority: 1, sortable: false },
      { field: "effective_on", priority: 1, sortable: false },
    ],
    defaultSort: { field: "title", direction: "asc" },
    filters: [
      { id: "kind", label: "Tür", field: "notice_kind", kind: "choice" },
    ],
  },
  import: false,
  export: false,
  print: false,
});

/** Rıza kaydı (`consent.record`): one decision on one wording. It is written once. */
const CONSENT_RECORD = defineRecord({
  id: "consent_record",
  module: "consent",
  class: "main",
  channel: "consent.record",
  terms: { one: "consentRecord", many: "consentRecord.plural" },
  fields: {
    client: {
      kind: "ref",
      label: { term: "client" },
      record: "dossier",
      display: "name",
      table: "practice_client",
      required: true,
    },
    notice: {
      kind: "ref",
      label: "Konu",
      record: "consent_notice",
      display: "title",
      table: "privacy_notice",
      required: true,
    },
    /**
     * For a consent: given or refused, never assumed; a yes/no field could not say "not said".
     * A notice is only told.
     */
    decision: {
      kind: "choice",
      label: "Karar",
      options: [
        { value: "given", label: "Rıza verdi" },
        { value: "refused", label: "Rıza vermedi" },
      ],
    },
    given_channel: {
      kind: "choice",
      label: "Nasıl",
      required: true,
      default: "signature",
      options: CONSENT_CHANNELS,
    },
    /** Who answered for a child or a person under guardianship: one of their relatives. */
    given_by: {
      kind: "ref",
      label: "Kim adına verdi",
      record: "relation",
      display: "name",
      table: "party_contact_link",
    },
    given_on: { kind: "date", label: "Tarih" },
    /** The scan of the signed paper, already among the file's documents. */
    document: { kind: "text", label: "Belge", maxLength: 40 },
    note: { kind: "text", label: "Açıklama", maxLength: 500 },
    topic: { kind: "text", label: "Konu", readOnly: true },
    state: {
      kind: "choice",
      label: "Durum",
      readOnly: true,
      options: CONSENT_STATES,
    },
    /** Whether it is the topic's last word for this person, on the wording in force. */
    is_standing: { kind: "boolean", label: "Geçerli", readOnly: true },
    revision: { kind: "integer", label: "Sürüm", readOnly: true },
    given_by_name: { kind: "text", label: "Veren", readOnly: true },
  } as FieldMap,
  title: "topic",
  list: {
    columns: [
      { field: "given_on" },
      { field: "client", sortable: false },
      { field: "topic", sortable: false },
      { field: "state", sortable: false },
      { field: "revision", priority: 2, sortable: false },
    ],
    defaultSort: { field: "given_on", direction: "desc" },
    filters: [
      { id: "client", label: { term: "client" }, field: "client", kind: "ref" },
      { id: "notice", label: "Konu", field: "notice", kind: "ref" },
      { id: "state", label: "Durum", field: "state", kind: "choice" },
    ],
  },
  import: false,
  export: false,
  print: false,
});

export { CONSENT_CHANNELS, CONSENT_NOTICE, CONSENT_RECORD, CONSENT_STATES };
