import { defineRecord } from "@handijitcom/engine-kit";
import type { FieldMap } from "@handijitcom/engine-kit";

import { CLIENT_REF, INSTITUTION_REF, STAFF_REF } from "./refs";

/** Where someone who came stands. */
const RECEPTION_STATUSES = Object.freeze([
  { value: "waiting", label: "Bekliyor" },
  { value: "in_room", label: "İçeride" },
  { value: "done", label: "Bitti" },
  { value: "left", label: "Ayrıldı" },
] as const);

/** Kabul (`reception.visit`): who came on a day, in the order of their numbers. */
const RECEPTION_VISIT = defineRecord({
  id: "reception_visit",
  module: "reception",
  class: "main",
  channel: "reception.visit",
  terms: { one: "receptionVisit", many: "receptionVisit.plural" },
  fields: {
    day: { kind: "date", label: "Gün", readOnly: true },
    queue_no: { kind: "integer", label: "Sıra no", readOnly: true },
    arrived_time: { kind: "text", label: "Geliş", readOnly: true },
    client: { ...CLIENT_REF, readOnly: true },
    staff: { ...STAFF_REF, readOnly: true },
    services: {
      kind: "text",
      label: { term: "service.plural" },
      readOnly: true,
    },
    institution: { ...INSTITUTION_REF, readOnly: true },
    client_share: {
      kind: "number",
      label: "Ödeyeceği",
      scale: "kurus",
      readOnly: true,
    },
    reception_status: {
      kind: "choice",
      label: "Durum",
      options: RECEPTION_STATUSES,
      readOnly: true,
    },
  } as FieldMap,
  title: "queue_no",
  list: {
    columns: [
      { field: "queue_no" },
      { field: "arrived_time", sortable: false },
      { field: "client", sortable: false },
      { field: "staff", sortable: false },
      { field: "services", sortable: false, priority: 1 },
      { field: "institution", sortable: false, priority: 2 },
      { field: "client_share", sortable: false, priority: 1 },
      { field: "reception_status", sortable: false },
    ],
    defaultSort: { field: "queue_no", direction: "asc" },
    filters: [
      { id: "date", label: "Gün", field: "day", kind: "date-range" },
      {
        id: "status",
        label: "Durum",
        field: "reception_status",
        kind: "choice",
      },
      { id: "staff", label: { term: "staff" }, field: "staff", kind: "ref" },
      { id: "client", label: { term: "client" }, field: "client", kind: "ref" },
    ],
  },
  import: false,
  export: {
    columns: [
      "day",
      "queue_no",
      "arrived_time",
      "client",
      "staff",
      "services",
      "institution",
      "client_share",
      "reception_status",
    ],
  },
  print: false,
});

export { RECEPTION_STATUSES, RECEPTION_VISIT };
