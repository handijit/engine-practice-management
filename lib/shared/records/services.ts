import { EXEMPTION_FIELD } from "@handijitcom/domain-commercial-document";
import type { FieldIssue } from "@handijitcom/data";
import { PRODUCT_FIELDS } from "@handijitcom/domain-product";
import { defineRecord } from "@handijitcom/engine-kit";
import type { FieldMap } from "@handijitcom/engine-kit";

import { PROCEDURE_TOPICS } from "../procedure-consent";
import { PRODUCT_REF } from "./stock";

const active = {
  kind: "boolean",
  label: "Kullanımda",
  default: true,
} as const;
const activeFilter = {
  id: "active",
  label: "Kullanımda",
  field: "active",
  kind: "boolean",
} as const;

const SERVICE_REF = {
  kind: "ref",
  label: { term: "service" },
  record: "service",
  display: "name",
  table: "practice_service",
} as const;
const INSTITUTION_REF = {
  kind: "ref",
  label: { term: "institution" },
  record: "institution",
  display: "name",
  table: "party_account",
} as const;

/** Hizmet (`services.service`): domain-product's service card and `practice_service` beside it. */
const SERVICE = defineRecord({
  id: "service",
  module: "services",
  class: "main",
  channel: "services.service",
  terms: { one: "service", many: "service.plural" },
  fields: {
    name: PRODUCT_FIELDS.name,
    code: { ...PRODUCT_FIELDS.code, label: "Kod" },
    sale_price: {
      ...PRODUCT_FIELDS.sale_price,
      label: "Fiyat (KDV dahil)",
      required: true,
    },
    vat_rate: PRODUCT_FIELDS.vat_rate,
    exemption: EXEMPTION_FIELD,
    duration: {
      kind: "integer",
      label: "Süre (dk)",
      required: true,
      default: 30,
      min: 5,
      max: 1440,
    },
    prep_time: {
      kind: "integer",
      label: "Hazırlık payı (dk)",
      required: true,
      default: 0,
      min: 0,
      max: 240,
    },
    discipline: {
      kind: "ref",
      label: { term: "branch" },
      record: "skill",
      display: "name",
      table: "employee_skill",
    },
    followup_rule: {
      kind: "ref",
      label: { term: "followupRule" },
      record: "followup_rule",
      display: "name",
      table: "reminder_followup_rule",
      help: "Hizmet yapıldıktan sonra ne zaman aranacağı; kuralı takip sayfasının Kurallar sekmesinde yazılır.",
    },
    supplies: {
      kind: "rows",
      label: "Kullanılan malzeme",
      maxRows: 30,
      columns: {
        product: { ...PRODUCT_REF, required: true },
        quantity: {
          kind: "number",
          label: "Miktar",
          scale: "qty4",
          required: true,
          min: 1,
        },
      },
    },
    checklist: {
      kind: "rows",
      label: "Gereken belgeler",
      maxRows: 20,
      help: "“Numara ve tarih yeter” işaretliyse belge no ve son geçerlilik tarihi yazılan belge, dosyası eklenmeden de tamam sayılır. İmzalı kâğıtlarda işaretlemeyin.",
      columns: {
        title: { kind: "text", label: "Belge", required: true, maxLength: 80 },
        without_file: { kind: "boolean", label: "Numara ve tarih yeter" },
      },
    },
    stages: {
      kind: "rows",
      label: "Aşamalar",
      maxRows: 12,
      help: "Plana bu hizmeti eklediğinizde aşamalar hazır gelir.",
      columns: {
        title: { kind: "text", label: "Aşama", required: true, maxLength: 60 },
      },
    },
    ...Object.fromEntries(
      PROCEDURE_TOPICS.map(({ field, label }) => [
        field,
        { kind: "text", label, multiline: true, maxLength: 3000 },
      ])
    ),
    active,
  } as FieldMap,
  title: "name",
  list: {
    columns: [
      { field: "name" },
      { field: "code", priority: 2 },
      { field: "duration", priority: 1, sortable: false },
      { field: "sale_price" },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [
      {
        id: "discipline",
        label: { term: "branch" },
        field: "discipline",
        kind: "ref",
      },
      activeFilter,
    ],
  },
  import: {
    key: "name",
    headers: {
      name: ["hizmet", "hizmet adı", "işlem"],
      code: ["kod", "işlem kodu"],
      sale_price: ["fiyat", "tutar", "ücret"],
      vat_rate: ["kdv"],
      duration: ["süre", "dakika"],
    },
  },
  export: { columns: ["code", "name", "duration", "sale_price", "vat_rate"] },
  print: false,
});

/** Paket (`services.package`): sessions of one service sold under one price. */
const PACKAGE = defineRecord({
  id: "package",
  module: "services",
  class: "main",
  channel: "services.package",
  terms: { one: "package", many: "package.plural" },
  fields: {
    name: PRODUCT_FIELDS.name,
    service: { ...SERVICE_REF, required: true },
    sessions: {
      kind: "integer",
      label: "Seans",
      required: true,
      min: 1,
      max: 999,
    },
    valid_days: {
      kind: "integer",
      label: "Geçerlilik (gün)",
      min: 1,
      max: 3650,
      help: "Boş bırakılırsa paketin süresi dolmaz.",
    },
    sale_price: {
      ...PRODUCT_FIELDS.sale_price,
      label: "Fiyat (KDV dahil)",
      required: true,
    },
    vat_rate: PRODUCT_FIELDS.vat_rate,
    exemption: EXEMPTION_FIELD,
    active,
  } as FieldMap,
  title: "name",
  list: {
    columns: [
      { field: "name" },
      { field: "service", sortable: false },
      { field: "sessions", sortable: false, priority: 1 },
      { field: "sale_price" },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [activeFilter],
  },
  import: false,
  export: { columns: ["name", "sessions", "valid_days", "sale_price"] },
  print: false,
});

const COVERAGE_KINDS = Object.freeze([
  { value: "percent", label: "Yüzde öder" },
  { value: "fixed", label: "Sabit tutar öder" },
  { value: "excluded", label: "Kapsam dışı" },
] as const);

const shareIssues = (row: object): FieldIssue[] => {
  const rule = row as Readonly<Record<string, unknown>>;
  if (rule["share_kind"] === "percent" && typeof rule["rate"] !== "number")
    return [{ field: "rate", message: "Yüzdeyi yazın." }];
  if (rule["share_kind"] === "fixed" && typeof rule["amount"] !== "number")
    return [{ field: "amount", message: "Tutarı yazın." }];
  return [];
};

/** Katkı payı kuralı (`services.coverageRule`): what an institution pays of a service. */
const COVERAGE_RULE = defineRecord({
  id: "coverage_rule",
  module: "services",
  class: "main",
  channel: "services.coverage-rule",
  terms: { one: "coverageRule", many: "coverageRule.plural" },
  fields: {
    // What a rule is called by: whose it is, and of which service.
    name: { kind: "text", label: "Kural", readOnly: true },
    institution: { ...INSTITUTION_REF, required: true },
    service: {
      ...SERVICE_REF,
      help: "Boş bırakılırsa kurumun öteki bütün hizmetleri için geçerlidir.",
    },
    share_kind: {
      kind: "choice",
      label: "Kurum",
      required: true,
      default: "percent",
      options: COVERAGE_KINDS,
    },
    rate: {
      kind: "number",
      label: "Yüzde",
      scale: "pct2",
      min: 0,
      max: 10_000,
    },
    amount: { kind: "number", label: "Tutar", scale: "kurus", min: 0 },
  } as FieldMap,
  title: "name",
  rules: shareIssues,
  list: {
    columns: [
      { field: "institution" },
      { field: "service", sortable: false },
      { field: "share_kind" },
      { field: "rate", sortable: false, priority: 1 },
      { field: "amount", sortable: false, priority: 1 },
    ],
    // The list stands by institution; a reference is no order of its own.
    defaultSort: { field: "share_kind", direction: "asc" },
    filters: [
      {
        id: "institution",
        label: { term: "institution" },
        field: "institution",
        kind: "ref",
      },
    ],
  },
  import: false,
  export: false,
  print: false,
});

/** Kurum fiyat listesi (`services.priceList`): an institution's own prices, for a time. */
const PRICE_LIST = defineRecord({
  id: "price_list",
  module: "services",
  class: "main",
  channel: "services.price-list",
  terms: { one: "priceList", many: "priceList.plural" },
  fields: {
    name: {
      kind: "text",
      label: "Ad",
      required: true,
      maxLength: 120,
      search: true,
    },
    institution: { ...INSTITUTION_REF, required: true },
    valid_from: { kind: "date", label: "Başlangıç" },
    valid_to: { kind: "date", label: "Bitiş" },
    lines: {
      kind: "rows",
      label: "Fiyatlar (KDV dahil)",
      columns: {
        service: { ...SERVICE_REF, required: true },
        price: {
          kind: "number",
          label: "Fiyat",
          scale: "price4",
          required: true,
          min: 0,
        },
      },
    },
    line_count: { kind: "integer", label: "Hizmet", readOnly: true },
  } as FieldMap,
  title: "name",
  list: {
    columns: [
      { field: "name" },
      { field: "institution", sortable: false },
      { field: "valid_to", sortable: false, priority: 1 },
      { field: "line_count", sortable: false, priority: 2 },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [
      {
        id: "institution",
        label: { term: "institution" },
        field: "institution",
        kind: "ref",
      },
    ],
  },
  import: false,
  export: false,
  print: false,
});

export { COVERAGE_KINDS, COVERAGE_RULE, PACKAGE, PRICE_LIST, SERVICE };
