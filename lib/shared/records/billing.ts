import { defineRecord } from "@handijitcom/engine-kit";
import type { FieldMap } from "@handijitcom/engine-kit";

import { CLIENT_REF, INSTITUTION_REF, STAFF_REF } from "./refs";

/** What a charge was written for. */
const CHARGE_SOURCES = Object.freeze([
  { value: "practice.encounter", label: "Görüşme" },
  { value: "practice.plan_item", label: "Plan kalemi" },
  { value: "practice.package_sale", label: "Paket satışı" },
  { value: "practice.appointment", label: "Randevu iptali" },
  { value: "practice.sale", label: "Elle yazılan" },
] as const);

const CHARGE_STATUSES = Object.freeze([
  { value: "open", label: "Ödenmedi" },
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
      label: "Kaynak",
      options: CHARGE_SOURCES,
      readOnly: true,
    },
    staff: { ...STAFF_REF, readOnly: true },
    institution: { ...INSTITUTION_REF, readOnly: true },
    total: money("Tutar"),
    institution_share: money("Kurum payı"),
    client_share: money("Ödeyecek"),
    open: money("Kalan"),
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
      { field: "date" },
      { field: "client", sortable: false },
      { field: "what", sortable: false },
      { field: "institution", sortable: false, priority: 3 },
      { field: "total", sortable: false, priority: 1 },
      { field: "open", sortable: false },
      { field: "external_no", sortable: false, priority: 2 },
      { field: "charge_status", sortable: false },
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

export { CHARGE, CHARGE_SOURCES, CHARGE_STATUSES, EXTERNAL_KINDS };
