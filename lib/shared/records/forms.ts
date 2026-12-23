import { formTemplateRecord } from "@handijitcom/domain-dynamic-form";
import type { FieldIssue } from "@handijitcom/data";
import { defineRecord } from "@handijitcom/engine-kit";
import type { FieldMap } from "@handijitcom/engine-kit";

/** What a form is for. */
const FORM_KINDS = Object.freeze([
  { value: "history", label: "Öykü ve başvuru" },
  { value: "session", label: "Görüşme" },
  { value: "scale", label: "Ölçek" },
  { value: "assessment", label: "Değerlendirme" },
] as const);

const TEMPLATE = formTemplateRecord({
  kinds: FORM_KINDS,
  ownerKind: { field: "discipline", label: { term: "branch" } },
});

/**
 * Form şablonu (`forms.template`): domain-dynamic-form's template and field editor. The branch it
 * is for is one of the practice's own (`staff.skill`), picked as on a service.
 */
const FORM_TEMPLATE = defineRecord({
  ...TEMPLATE,
  fields: {
    ...TEMPLATE.fields,
    discipline: {
      kind: "ref",
      label: { term: "branch" },
      record: "skill",
      display: "name",
      table: "employee_skill",
    },
  } as FieldMap,
});

/** Codes a formula reads: a letter first, then letters, digits and `_`. */
const MEASURE_CODE = /^\p{L}[\p{L}\p{N}_]{0,39}$/u;

const measureIssues = (row: object): FieldIssue[] => {
  const limits = row as Readonly<Record<string, unknown>>;
  const isAbove = (low: unknown, high: unknown): boolean =>
    typeof low === "number" && typeof high === "number" && low > high;
  return [
    ...(MEASURE_CODE.test(String(limits["code"]))
      ? []
      : [
          {
            field: "code",
            message: "Kod harfle başlar; harf, rakam ve alt çizgi alır.",
          },
        ]),
    ...(isAbove(limits["min_value"], limits["max_value"])
      ? [{ field: "max_value", message: "En çok, en azdan küçük olamaz." }]
      : []),
    ...(isAbove(limits["ref_low"], limits["ref_high"])
      ? [
          {
            field: "ref_high",
            message: "Üst sınır, alt sınırdan küçük olamaz.",
          },
        ]
      : []),
    // The program works a number out; what it means is said by a person.
    ...(typeof limits["formula"] === "string" &&
    limits["formula"].trim() !== "" &&
    (typeof limits["ref_low"] === "number" ||
      typeof limits["ref_high"] === "number")
      ? [
          {
            field: "ref_low",
            message: "Hesaplanan ölçüme referans aralığı yazılmaz.",
          },
        ]
      : []),
  ];
};

/** Measured at the practice, or read off a laboratory's paper with the range written on it. */
const MEASURE_KINDS = Object.freeze([
  { value: "measure", label: "Ölçüm" },
  { value: "lab", label: "Tahlil" },
] as const);

const value = (label: string) =>
  ({ kind: "number", label, scale: "qty4" }) as const;

/** Ölçüm tipi (`forms.measureType`): what is measured, in which unit, within which range. */
const MEASURE_TYPE = defineRecord({
  id: "measure_type",
  module: "forms",
  class: "main",
  channel: "forms.measure-type",
  terms: { one: "measureType", many: "measureType.plural" },
  fields: {
    name: {
      kind: "text",
      label: "Ad",
      required: true,
      maxLength: 80,
      search: true,
    },
    code: {
      kind: "text",
      label: "Kod",
      required: true,
      maxLength: 40,
      search: true,
      help: "Formüllerde bu adla geçer: kilo, boy.",
    },
    measure_kind: {
      kind: "choice",
      label: "Çeşit",
      required: true,
      default: "measure",
      options: MEASURE_KINDS,
      help: "Tahlil: laboratuvarın yazdığı referans aralığı sonucun yanında sorulur.",
    },
    unit: { kind: "text", label: "Birim", maxLength: 20 },
    min_value: value("En az"),
    max_value: value("En çok"),
    ref_low: value("Referans alt sınırı"),
    ref_high: value("Referans üst sınırı"),
    formula: {
      kind: "text",
      label: "Formül",
      maxLength: 500,
      help: "Öteki ölçümlerden hesaplanıyorsa: kilo / ((boy / 100) * (boy / 100))",
    },
    qualifiers: {
      kind: "rows",
      label: "Yer ya da yön",
      maxRows: 40,
      columns: {
        name: { kind: "text", label: "Ad", required: true, maxLength: 60 },
      },
    },
  } as FieldMap,
  title: "name",
  rules: measureIssues,
  list: {
    columns: [
      { field: "name" },
      { field: "code", priority: 1 },
      { field: "unit", sortable: false },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [
      { id: "kind", label: "Çeşit", field: "measure_kind", kind: "choice" },
    ],
  },
  import: {
    key: "code",
    headers: {
      name: ["parametre", "tahlil", "ölçüm", "test adı"],
      code: ["kod", "kısaltma"],
      unit: ["birim"],
      ref_low: ["referans alt", "alt sınır", "min"],
      ref_high: ["referans üst", "üst sınır", "max"],
    },
  },
  export: {
    columns: [
      "name",
      "code",
      "measure_kind",
      "unit",
      "ref_low",
      "ref_high",
      "formula",
    ],
  },
  print: false,
});

/** Tanı kodu (`forms.code`): a line of a code list the user brings in (ICD-10). */
const DIAGNOSIS_CODE = defineRecord({
  id: "diagnosis_code",
  module: "diagnoses",
  class: "main",
  channel: "forms.code",
  terms: { one: "diagnosisCode", many: "diagnosisCode.plural" },
  fields: {
    code: {
      kind: "text",
      label: "Kod",
      required: true,
      maxLength: 20,
      search: true,
    },
    text: {
      kind: "text",
      label: "Tanı",
      required: true,
      maxLength: 300,
      search: true,
    },
    code_system: {
      kind: "text",
      label: "Liste",
      required: true,
      default: "ICD-10",
      maxLength: 30,
    },
    chronic_group: {
      kind: "text",
      label: "Kronik grup",
      maxLength: 60,
      help: "Diyabet gibi: düzenli kontrol isteyen tanılar.",
    },
  } as FieldMap,
  title: "text",
  list: {
    columns: [
      { field: "code" },
      { field: "text" },
      { field: "code_system", priority: 1, sortable: false },
      { field: "chronic_group", priority: 2, sortable: false },
    ],
    defaultSort: { field: "code", direction: "asc" },
  },
  import: {
    key: "code",
    headers: {
      code: ["kod", "icd", "icd kodu", "tanı kodu"],
      text: ["tanı", "tanı adı", "açıklama", "ad"],
      code_system: ["liste", "sistem"],
      chronic_group: ["kronik grup", "grup"],
    },
  },
  export: { columns: ["code", "text", "code_system", "chronic_group"] },
  print: false,
});

export {
  DIAGNOSIS_CODE,
  FORM_KINDS,
  FORM_TEMPLATE,
  MEASURE_CODE,
  MEASURE_KINDS,
  MEASURE_TYPE,
};
