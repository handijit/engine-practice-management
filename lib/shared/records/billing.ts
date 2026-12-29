import { defineRecord } from "@handijitcom/engine-kit";
import type { FieldMap } from "@handijitcom/engine-kit";

import { CLIENT_REF, INSTITUTION_REF, STAFF_REF } from "./refs";

/** What a charge was written for. */
const CHARGE_SOURCES = Object.freeze([
  { value: "practice.encounter", label: "Görüşme" },
  { value: "practice.plan_item", label: "Plan kalemi" },
  { value: "practice.package_sale", label: "Paket satışı" },
  { value: "practice.appointment", label: "Randevu" },
  { value: "practice.usage", label: "Ürün" },
  { value: "practice.reception", label: "Kabul" },
  { value: "practice.sale", label: "Elle yazılan" },
] as const);

const CHARGE_STATUSES = Object.freeze([
  { value: "open", label: "Ödenmedi" },
  { value: "planned", label: "Taksitli" },
  { value: "paid", label: "Ödendi" },
  { value: "cancelled", label: "İptal" },
] as const);

/** The papers a charge is written on outside the program. */
const EXTERNAL_KINDS = Object.freeze([
  { value: "esmm", label: "e-SMM" },
  { value: "paper", label: "Kâğıt makbuz" },
] as const);

const money = (label: string) =>
  ({ kind: "number", label, scale: "kurus", readOnly: true }) as const;

/**
 * Ücret satırı (`billing.charge`): what somebody owes for, and who owes which part of it. The
 * work writes it (an encounter, a plan's item, a package); this list only shows it.
 */
const CHARGE = defineRecord({
  id: "charge",
  module: "billing",
  class: "main",
  channel: "billing.charge",
  terms: { one: "charge", many: "charge.plural" },
  fields: {
    date: { kind: "date", label: "Tarih", readOnly: true },
    client: { ...CLIENT_REF, readOnly: true },
    what: { kind: "text", label: "Ne için", readOnly: true },
    source_kind: {
      kind: "choice",
      label: "Nereden yazıldı",
      options: CHARGE_SOURCES,
      readOnly: true,
    },
    staff: { ...STAFF_REF, readOnly: true },
    institution: { ...INSTITUTION_REF, readOnly: true },
    discount: money("İskonto"),
    discount_rate: {
      kind: "number",
      label: "İskonto oranı",
      scale: "pct2",
      readOnly: true,
    },
    total: money("Tutar"),
    institution_share: money("Kurum payı"),
    client_share: money("Ödeyecek"),
    paid: money("Ödenen"),
    open: money("Kalan"),
    institution_open: money("Kurumda bekleyen"),
    due_on: { kind: "date", label: "Ödeme tarihi", readOnly: true },
    external_no: { kind: "text", label: "Belge no", readOnly: true },
    charge_status: {
      kind: "choice",
      label: "Durum",
      options: CHARGE_STATUSES,
      readOnly: true,
    },
  } as FieldMap,
  title: "what",
  list: {
    columns: [
      { field: "client", sortable: false },
      { field: "what", sortable: false },
      { field: "discount", sortable: false },
      { field: "total", sortable: false },
      { field: "paid", sortable: false },
      { field: "open", sortable: false },
      { field: "charge_status", sortable: false },
      { field: "date" },
      { field: "staff", sortable: false },
      { field: "institution", sortable: false },
      { field: "external_no", sortable: false },
    ],
    defaultSort: { field: "date", direction: "desc" },
    filters: [
      { id: "date", label: "Tarih", field: "date", kind: "date-range" },
      { id: "client", label: { term: "client" }, field: "client", kind: "ref" },
      {
        id: "institution",
        label: { term: "institution" },
        field: "institution",
        kind: "ref",
      },
      { id: "staff", label: { term: "staff" }, field: "staff", kind: "ref" },
      {
        id: "status",
        label: "Durum",
        field: "charge_status",
        kind: "choice",
      },
    ],
  },
  import: false,
  export: {
    columns: [
      "date",
      "client",
      "what",
      "staff",
      "institution",
      "total",
      "institution_share",
      "client_share",
      "open",
      "external_no",
      "charge_status",
    ],
  },
  print: false,
});

const PAY_METHOD_OPTIONS = Object.freeze([
  { value: "cash", label: "Nakit" },
  { value: "card", label: "Kart" },
  { value: "wire_transfer", label: "Havale" },
] as const);

const PAYMENT_KINDS = Object.freeze([
  { value: "collection", label: "Tahsilat" },
  { value: "down_payment", label: "Kapora" },
  { value: "refund", label: "İade" },
] as const);

const PAYMENT_STATUSES = Object.freeze([
  { value: "live", label: "Geçerli" },
  { value: "taken_back", label: "Geri alındı" },
] as const);

/** Tahsilat (`billing.payment`): money taken from a client or an institution, and given back. */
const PAYMENT = defineRecord({
  id: "payment",
  module: "billing",
  class: "main",
  channel: "billing.payment",
  terms: { one: "payment", many: "payment.plural" },
  fields: {
    date: { kind: "date", label: "Tarih", readOnly: true },
    number: { kind: "text", label: "No", readOnly: true },
    payer: { kind: "text", label: "Ödeyen", readOnly: true },
    kind: {
      kind: "choice",
      label: "Tür",
      options: PAYMENT_KINDS,
      readOnly: true,
    },
    method: {
      kind: "choice",
      label: "Ödeme şekli",
      options: PAY_METHOD_OPTIONS,
      readOnly: true,
    },
    amount: money("Tutar"),
    note: { kind: "text", label: "Açıklama", readOnly: true },
    payment_status: {
      kind: "choice",
      label: "Durum",
      options: PAYMENT_STATUSES,
      readOnly: true,
    },
  } as FieldMap,
  title: "number",
  list: {
    columns: [
      { field: "payer", sortable: false },
      { field: "amount", sortable: false },
      { field: "kind", sortable: false },
      { field: "method", sortable: false },
      { field: "payment_status", sortable: false },
      { field: "date" },
      { field: "number", sortable: false },
    ],
    defaultSort: { field: "date", direction: "desc" },
    filters: [
      { id: "date", label: "Tarih", field: "date", kind: "date-range" },
      { id: "method", label: "Ödeme şekli", field: "method", kind: "choice" },
      { id: "kind", label: "Tür", field: "kind", kind: "choice" },
    ],
  },
  import: false,
  export: {
    columns: [
      "date",
      "number",
      "payer",
      "kind",
      "method",
      "amount",
      "note",
      "payment_status",
    ],
  },
  print: false,
});

const INSTALMENT_STATUSES = Object.freeze([
  { value: "late", label: "Gecikti" },
  { value: "open", label: "Ödenecek" },
  { value: "paid", label: "Ödendi" },
] as const);

/** Taksit (`billing.instalment`): one line of a payment plan and what is left of it. */
const INSTALMENT = defineRecord({
  id: "instalment",
  module: "billing",
  class: "main",
  channel: "billing.instalment",
  terms: { one: "instalment", many: "instalment.plural" },
  fields: {
    due_on: { kind: "date", label: "Ödeme tarihi", readOnly: true },
    payer: { kind: "text", label: "Ödeyen", readOnly: true },
    phone: { kind: "phone", label: "Telefon", readOnly: true },
    line: { kind: "text", label: "Taksit", readOnly: true },
    amount: money("Tutar"),
    paid: money("Ödenen"),
    open: money("Kalan"),
    instalment_status: {
      kind: "choice",
      label: "Durum",
      options: INSTALMENT_STATUSES,
      readOnly: true,
    },
  } as FieldMap,
  title: "line",
  list: {
    columns: [
      { field: "payer", sortable: false },
      { field: "line", sortable: false },
      { field: "amount", sortable: false },
      { field: "paid", sortable: false },
      { field: "open", sortable: false },
      { field: "instalment_status", sortable: false },
      { field: "due_on" },
      { field: "phone", sortable: false },
    ],
    defaultSort: { field: "due_on", direction: "asc" },
    filters: [
      { id: "due", label: "Ödeme tarihi", field: "due_on", kind: "date-range" },
      {
        id: "status",
        label: "Durum",
        field: "instalment_status",
        kind: "choice",
      },
    ],
  },
  import: false,
  export: {
    columns: ["due_on", "payer", "line", "amount", "open", "instalment_status"],
  },
  print: false,
});

/** Masraf türü (`billing.expense-kind`): what money leaves the practice for. */
const EXPENSE_KIND = defineRecord({
  id: "expense_kind",
  module: "billing",
  class: "main",
  channel: "billing.expense-kind",
  terms: { one: "expenseKind", many: "expenseKind.plural" },
  fields: {
    name: { kind: "text", label: "Ad", required: true, maxLength: 60 },
    active: { kind: "boolean", label: "Kullanımda" },
  } as FieldMap,
  title: "name",
  list: {
    columns: [{ field: "name" }, { field: "active", sortable: false }],
    defaultSort: { field: "name", direction: "asc" },
    filters: [
      { id: "active", label: "Kullanımda", field: "active", kind: "boolean" },
    ],
  },
  import: false,
  export: { columns: ["name", "active"] },
  print: false,
});

export {
  CHARGE,
  CHARGE_SOURCES,
  CHARGE_STATUSES,
  EXPENSE_KIND,
  EXTERNAL_KINDS,
  INSTALMENT,
  INSTALMENT_STATUSES,
  PAY_METHOD_OPTIONS,
  PAYMENT,
  PAYMENT_KINDS,
  PAYMENT_STATUSES,
};
