import { defineRecord } from "@handijitcom/engine-kit";
import type { FieldMap } from "@handijitcom/engine-kit";

import { CLIENT_REF, SERVICE_REF, STAFF_REF } from "./refs";

/** The places and things an appointment takes beside the staff. */
const RESOURCE_KINDS = Object.freeze([
  { value: "room", label: { term: "room" } },
  { value: "unit", label: { term: "unit" } },
  { value: "device", label: "Cihaz" },
  { value: "cage", label: "Kafes" },
  { value: "vehicle", label: "Araç" },
] as const);

const APPOINTMENT_KINDS = Object.freeze([
  { value: "normal", label: "Burada" },
  { value: "home_visit", label: "Ev ziyareti" },
  { value: "overnight", label: "Gece kalış" },
] as const);

/** Where an appointment stands, whichever of the calendar's records keeps its time. */
const APPOINTMENT_STATUSES = Object.freeze([
  { value: "planned", label: "Onay bekliyor" },
  { value: "confirmed", label: "Onaylandı" },
  { value: "arrived", label: "Geldi" },
  { value: "done", label: "Yapıldı" },
  { value: "no_show", label: "Gelmedi" },
  { value: "cancelled", label: "İptal" },
] as const);

const WAITLIST_STATUSES = Object.freeze([
  { value: "open", label: "Bekliyor" },
  { value: "offered", label: "Saat önerildi" },
  { value: "booked", label: "Randevu verildi" },
  { value: "closed", label: "Kapandı" },
] as const);

const WEEKDAYS = Object.freeze([
  { value: "1", label: "Pazartesi" },
  { value: "2", label: "Salı" },
  { value: "3", label: "Çarşamba" },
  { value: "4", label: "Perşembe" },
  { value: "5", label: "Cuma" },
  { value: "6", label: "Cumartesi" },
  { value: "7", label: "Pazar" },
] as const);

/** Kaynak (`calendar.resource`): a room, a unit, a device, a cage or a vehicle. */
const RESOURCE = defineRecord({
  id: "resource",
  module: "calendar",
  class: "main",
  channel: "calendar.resource",
  terms: { one: "resource", many: "resource.plural" },
  fields: {
    name: {
      kind: "text",
      label: "Adı",
      required: true,
      maxLength: 80,
      search: true,
    },
    resource_kind: {
      kind: "choice",
      label: "Tür",
      required: true,
      default: "room",
      options: RESOURCE_KINDS,
    },
    capacity: {
      kind: "integer",
      label: "Aynı anda kaç kayıt",
      required: true,
      default: 1,
      min: 1,
      max: 99,
    },
    all_day: {
      kind: "boolean",
      label: "Gece gündüz açık",
      default: false,
      help: "Açılış saatlerinin dışında da dolu olabilir (gece kalışı).",
    },
    in_service: { kind: "boolean", label: "Kullanımda", default: true },
  } as FieldMap,
  title: "name",
  list: {
    columns: [
      { field: "name" },
      { field: "resource_kind", sortable: false },
      { field: "capacity", sortable: false, priority: 1 },
      { field: "in_service", sortable: false, priority: 2 },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [
      { id: "kind", label: "Tür", field: "resource_kind", kind: "choice" },
    ],
  },
  import: false,
  export: false,
  print: false,
});

/** Randevu (`calendar.appointment`): read as a list; the operations write it. */
const APPOINTMENT = defineRecord({
  id: "appointment",
  module: "calendar",
  class: "main",
  channel: "calendar.appointment",
  terms: { one: "appointment", many: "appointment.plural" },
  fields: {
    date: { kind: "date", label: "Tarih", readOnly: true },
    time: { kind: "text", label: "Saat", readOnly: true },
    who: { kind: "text", label: { term: "client" }, readOnly: true },
    phone: { kind: "phone", label: "Telefon", readOnly: true },
    client: { ...CLIENT_REF, readOnly: true },
    staff: { ...STAFF_REF, readOnly: true },
    service: { ...SERVICE_REF, readOnly: true },
    appointment_kind: {
      kind: "choice",
      label: "Tür",
      options: APPOINTMENT_KINDS,
      readOnly: true,
    },
    appointment_status: {
      kind: "choice",
      label: "Durum",
      options: APPOINTMENT_STATUSES,
      readOnly: true,
    },
  } as FieldMap,
  title: "who",
  list: {
    columns: [
      { field: "who", sortable: false },
      { field: "service", sortable: false },
      { field: "appointment_status", sortable: false },
      { field: "date" },
      { field: "time", sortable: false },
      { field: "staff", sortable: false },
      { field: "phone", sortable: false },
    ],
    defaultSort: { field: "date", direction: "desc" },
    filters: [
      { id: "date", label: "Tarih", field: "date", kind: "date-range" },
      { id: "client", label: { term: "client" }, field: "client", kind: "ref" },
      { id: "staff", label: { term: "staff" }, field: "staff", kind: "ref" },
      {
        id: "status",
        label: "Durum",
        field: "appointment_status",
        kind: "choice",
      },
    ],
  },
  import: false,
  export: false,
  print: false,
});

/** Bekleme isteği (`calendar.waitlist`): who wants an hour that is not free yet. */
const WAITLIST = defineRecord({
  id: "waitlist",
  module: "calendar",
  class: "main",
  channel: "calendar.waitlist",
  terms: { one: "waitlist", many: "waitlist.plural" },
  fields: {
    client: { ...CLIENT_REF, required: true },
    phone: { kind: "phone", label: "Telefon", readOnly: true },
    service: { ...SERVICE_REF, required: true },
    staff: STAFF_REF,
    wanted_from: { kind: "date", label: "Bu günden sonra" },
    wanted_to: { kind: "date", label: "Bu güne kadar" },
    weekdays: {
      kind: "rows",
      label: "Uygun günler",
      maxRows: 7,
      columns: {
        day: {
          kind: "choice",
          label: "Gün",
          required: true,
          options: WEEKDAYS,
        },
      },
      help: "Yazılmazsa her gün uygundur.",
    },
    after: { kind: "time-of-day", label: "Saatten sonra" },
    before: { kind: "time-of-day", label: "Saatten önce" },
    note: { kind: "text", label: "Not", multiline: true, maxLength: 300 },
    waitlist_status: {
      kind: "choice",
      label: "Durum",
      options: WAITLIST_STATUSES,
      readOnly: true,
    },
  } as FieldMap,
  title: "client",
  list: {
    columns: [
      { field: "client", sortable: false },
      { field: "service", sortable: false },
      { field: "waitlist_status", sortable: false },
      { field: "wanted_from" },
      { field: "staff", sortable: false },
      { field: "phone", sortable: false },
    ],
    defaultSort: { field: "wanted_from", direction: "asc" },
    filters: [
      {
        id: "status",
        label: "Durum",
        field: "waitlist_status",
        kind: "choice",
      },
      { id: "client", label: { term: "client" }, field: "client", kind: "ref" },
      { id: "staff", label: { term: "staff" }, field: "staff", kind: "ref" },
    ],
  },
  import: false,
  export: false,
  print: false,
});

export {
  APPOINTMENT,
  APPOINTMENT_KINDS,
  APPOINTMENT_STATUSES,
  RESOURCE,
  RESOURCE_KINDS,
  WAITLIST,
  WAITLIST_STATUSES,
};
