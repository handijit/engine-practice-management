import { defineRecord } from "@handijitcom/engine-kit";
import type { FieldMap } from "@handijitcom/engine-kit";

import { CLIENT_REF, STAFF_REF } from "./refs";

const ENCOUNTER_STATUSES = Object.freeze([
  { value: "open", label: "Açık" },
  { value: "closed", label: "Kapandı" },
  { value: "cancelled", label: "İptal" },
] as const);

/**
 * Görüşme (`encounters.encounter`): read as a list; the operations write it. The private note is
 * not among its fields: no list, search, export or report can show it (engine document 3.4/6).
 */
const ENCOUNTER = defineRecord({
  id: "encounter",
  module: "encounters",
  class: "main",
  channel: "encounters.encounter",
  terms: { one: "encounter", many: "encounter.plural" },
  fields: {
    date: { kind: "date", label: "Tarih", readOnly: true },
    started_at: { kind: "text", label: "Başladı", readOnly: true },
    services: {
      kind: "text",
      label: { term: "service.plural" },
      readOnly: true,
    },
    client: { ...CLIENT_REF, readOnly: true },
    staff: { ...STAFF_REF, readOnly: true },
    encounter_kind: { kind: "text", label: "Tür", readOnly: true },
    total: { kind: "number", label: "Tutar", scale: "kurus", readOnly: true },
    open: { kind: "number", label: "Kalan", scale: "kurus", readOnly: true },
    institution_open: {
      kind: "number",
      label: "Kurumda bekleyen",
      scale: "kurus",
      readOnly: true,
    },
    diagnoses: {
      kind: "text",
      label: { term: "diagnosisCode" },
      readOnly: true,
    },
    summary: { kind: "text", label: "Paylaşılacak özet", readOnly: true },
    next_control_on: {
      kind: "date",
      label: { term: "control.next" },
      readOnly: true,
    },
    encounter_status: {
      kind: "choice",
      label: "Durum",
      options: ENCOUNTER_STATUSES,
      readOnly: true,
    },
  } as FieldMap,
  title: "client",
  list: {
    columns: [
      { field: "client", sortable: false },
      { field: "encounter_kind", sortable: false },
      { field: "total", sortable: false },
      { field: "open", sortable: false },
      { field: "encounter_status", sortable: false },
      { field: "date" },
      { field: "staff", sortable: false },
      { field: "diagnoses", sortable: false },
    ],
    defaultSort: { field: "date", direction: "desc" },
    filters: [
      { id: "date", label: "Tarih", field: "date", kind: "date-range" },
      { id: "client", label: { term: "client" }, field: "client", kind: "ref" },
      { id: "staff", label: { term: "staff" }, field: "staff", kind: "ref" },
      {
        id: "status",
        label: "Durum",
        field: "encounter_status",
        kind: "choice",
      },
    ],
  },
  import: false,
  export: {
    columns: [
      "date",
      "client",
      "staff",
      "encounter_kind",
      "diagnoses",
      "summary",
      "next_control_on",
      "encounter_status",
    ],
  },
  print: false,
});

export { ENCOUNTER, ENCOUNTER_STATUSES };
