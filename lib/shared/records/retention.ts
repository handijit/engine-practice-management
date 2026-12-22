import { defineRecord } from "@handijitcom/engine-kit";
import type { FieldMap } from "@handijitcom/engine-kit";

/** The kinds of record that are destroyed, as domain-privacy names them. */
const DISPOSAL_SUBJECTS = Object.freeze([
  { value: "party.contact", label: { term: "client.plural" } },
  { value: "practice.client", label: { term: "animal.plural" } },
] as const);

const RETENTION_UNITS = Object.freeze([
  { value: "year", label: "Yıl" },
  { value: "month", label: "Ay" },
  { value: "day", label: "Gün" },
] as const);

const DISPOSAL_METHODS = Object.freeze([
  { value: "anonymize", label: "Anonimleştir (rakamlar kalır)" },
  { value: "delete", label: "Sil" },
] as const);

/**
 * Saklama kuralı (`retention.rule`): how long a kind of record is kept after its last visit. The
 * program gives no period: the practice writes its own with the law it rests on.
 */
const RETENTION_RULE = defineRecord({
  id: "retention_rule",
  module: "retention",
  class: "main",
  channel: "retention.rule",
  terms: { one: "retentionRule", many: "retentionRule.plural" },
  fields: {
    subject: {
      kind: "choice",
      label: "Kayıt",
      required: true,
      options: DISPOSAL_SUBJECTS,
    },
    period: {
      kind: "integer",
      label: "Saklama süresi",
      required: true,
      min: 1,
      max: 1200,
    },
    unit: {
      kind: "choice",
      label: "Birim",
      required: true,
      default: "year",
      options: RETENTION_UNITS,
    },
    from_year_end: {
      kind: "boolean",
      label: "Son gelişin yılı bitince başlar",
      default: false,
    },
    disposal_method: {
      kind: "choice",
      label: "Süre dolunca",
      required: true,
      default: "anonymize",
      options: DISPOSAL_METHODS,
    },
    legal_basis: {
      kind: "text",
      label: "Dayanağı",
      required: true,
      maxLength: 200,
      help: "Süreyi hangi kurala göre seçtiğiniz; tutanakta yazar. Hukuk danışmanınıza sorun.",
    },
    active: { kind: "boolean", label: "Uygulanıyor", default: true },
  } as FieldMap,
  title: "subject",
  list: {
    columns: [
      { field: "subject" },
      { field: "period", sortable: false },
      { field: "unit", sortable: false },
      { field: "disposal_method", sortable: false, priority: 1 },
      { field: "legal_basis", sortable: false, priority: 2 },
    ],
    defaultSort: { field: "subject", direction: "asc" },
  },
  import: false,
  export: false,
  print: false,
});

export { DISPOSAL_METHODS, DISPOSAL_SUBJECTS, RETENTION_RULE, RETENTION_UNITS };
