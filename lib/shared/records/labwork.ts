import { defineRecord } from "@handijitcom/engine-kit";
import type { FieldMap } from "@handijitcom/engine-kit";

import { CLIENT_REF, INSTITUTION_REF } from "./refs";

/** Where a laboratory's work stands. */
const LAB_STATUSES = Object.freeze([
  { value: "sent", label: "Laboratuvarda" },
  { value: "rework", label: "Düzeltmede" },
  { value: "returned", label: "Döndü" },
  { value: "cancelled", label: "İptal" },
] as const);

/** Laboratuvar işi (`labwork.order`): what a laboratory makes for a client, and until when. */
const LAB_ORDER = defineRecord({
  id: "lab_order",
  module: "labwork",
  class: "main",
  channel: "labwork.order",
  terms: { one: "labOrder", many: "labOrder.plural" },
  fields: {
    client: { ...CLIENT_REF, readOnly: true },
    work_type: { kind: "text", label: "İş", readOnly: true },
    shade: { kind: "text", label: "Renk", readOnly: true },
    laboratory: { ...INSTITUTION_REF, label: "Laboratuvar", readOnly: true },
    plan_item: { kind: "text", label: { term: "planItem" }, readOnly: true },
    sent_on: { kind: "date", label: "Gönderim", readOnly: true },
    expected_on: { kind: "date", label: "Beklenen", readOnly: true },
    returned_on: { kind: "date", label: "Dönüş", readOnly: true },
    late_days: { kind: "integer", label: "Gecikme (gün)", readOnly: true },
    is_late: { kind: "boolean", label: "Geciken", readOnly: true },
    cost: { kind: "number", label: "Maliyet", scale: "kurus", readOnly: true },
    lab_status: {
      kind: "choice",
      label: "Durum",
      options: LAB_STATUSES,
      readOnly: true,
    },
  } as FieldMap,
  title: "work_type",
  list: {
    columns: [
      { field: "client", sortable: false },
      { field: "work_type", sortable: false },
      { field: "laboratory", sortable: false, priority: 1 },
      { field: "sent_on", priority: 2 },
      { field: "expected_on" },
      { field: "late_days", sortable: false },
      { field: "cost", sortable: false, priority: 1 },
      { field: "lab_status", sortable: false },
    ],
    defaultSort: { field: "expected_on", direction: "asc" },
    filters: [
      { id: "status", label: "Durum", field: "lab_status", kind: "choice" },
      { id: "late", label: "Geciken", field: "is_late", kind: "boolean" },
      {
        id: "laboratory",
        label: "Laboratuvar",
        field: "laboratory",
        kind: "ref",
      },
      { id: "client", label: { term: "client" }, field: "client", kind: "ref" },
    ],
  },
  import: false,
  export: {
    columns: [
      "client",
      "work_type",
      "shade",
      "laboratory",
      "plan_item",
      "sent_on",
      "expected_on",
      "returned_on",
      "cost",
      "lab_status",
    ],
  },
  print: false,
});

export { LAB_ORDER, LAB_STATUSES };
