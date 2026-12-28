import { defineRecord } from "@handijitcom/engine-kit";
import type { FieldMap } from "@handijitcom/engine-kit";

import { CLIENT_REF, SERVICE_REF, STAFF_REF } from "./refs";

const PLAN_KINDS = Object.freeze([
  { value: "treatment", label: "Tedavi planı" },
  { value: "protocol", label: "Protokol" },
  { value: "iep", label: "Eğitim planı (BEP)" },
  { value: "diet", label: "Beslenme planı" },
  { value: "therapy", label: "Terapi planı" },
] as const);

const PLAN_STATUSES = Object.freeze([
  { value: "draft", label: "Hazırlanıyor" },
  { value: "presented", label: "Sunuldu" },
  { value: "partially_accepted", label: "Kısmen kabul" },
  { value: "accepted", label: "Kabul edildi" },
  { value: "in_progress", label: "Sürüyor" },
  { value: "completed", label: "Tamamlandı" },
  { value: "declined", label: "Vazgeçildi" },
  { value: "superseded", label: "Önceki hâli" },
] as const);

const PLAN_ITEM_STATUSES = Object.freeze([
  { value: "planned", label: "Planlandı" },
  { value: "accepted", label: "Kabul edildi" },
  { value: "declined", label: "Vazgeçildi" },
  { value: "postponed", label: "Bekletiliyor" },
  { value: "in_progress", label: "Sürüyor" },
  { value: "done", label: "Yapıldı" },
  { value: "cancelled", label: "İptal" },
] as const);

const GOAL_LEVELS = Object.freeze([
  { value: "long", label: "Uzun dönemli amaç" },
  { value: "short", label: "Kısa dönemli amaç" },
  { value: "target", label: "Hedef" },
] as const);

const GOAL_STATUSES = Object.freeze([
  { value: "open", label: "Sürüyor" },
  { value: "achieved", label: "Ulaşıldı" },
  { value: "dropped", label: "Bırakıldı" },
] as const);

const PLAN_REF = {
  kind: "ref",
  label: { term: "plan" },
  record: "plan",
  display: "title",
  table: "practice_plan",
} as const;

const money = (label: string) =>
  ({ kind: "number", label, scale: "kurus", readOnly: true }) as const;

/** Plan (`plans.plan`): what is going to be done for a file, in versions. */
const PLAN = defineRecord({
  id: "plan",
  module: "plans",
  class: "main",
  channel: "plans.plan",
  terms: { one: "plan", many: "plan.plural" },
  fields: {
    client: { ...CLIENT_REF, required: true },
    title: {
      kind: "text",
      label: "Başlık",
      required: true,
      maxLength: 120,
      search: true,
    },
    plan_kind: {
      kind: "choice",
      label: "Tür",
      required: true,
      default: "treatment",
      options: PLAN_KINDS,
    },
    staff: STAFF_REF,
    valid_to: { kind: "date", label: "Geçerlilik" },
    presented_on: { kind: "date", label: "Sunulduğu gün", readOnly: true },
    revision: { kind: "integer", label: "Sürüm", readOnly: true },
    plan_status: {
      kind: "choice",
      label: "Durum",
      options: PLAN_STATUSES,
      readOnly: true,
    },
    revision_reason: {
      kind: "text",
      label: "Sürüm gerekçesi",
      readOnly: true,
    },
    decline_reason: {
      kind: "text",
      label: "Vazgeçme nedeni",
      readOnly: true,
    },
    discount: money("İskonto"),
    discount_rate: {
      kind: "number",
      label: "İskonto oranı",
      scale: "pct2",
      readOnly: true,
    },
    total: money("Toplam"),
    accepted_total: money("Kabul edilen"),
    open_total: money("Kalan iş"),
  } as FieldMap,
  title: "title",
  list: {
    columns: [
      { field: "client", sortable: false },
      { field: "title" },
      { field: "discount", sortable: false },
      { field: "total", sortable: false },
      { field: "accepted_total", sortable: false },
      { field: "open_total", sortable: false },
      { field: "plan_status", sortable: false },
      { field: "staff", sortable: false },
      { field: "presented_on", sortable: false },
    ],
    defaultSort: { field: "title", direction: "asc" },
    filters: [
      {
        id: "client",
        label: { term: "client" },
        field: "client",
        kind: "ref",
      },
      { id: "status", label: "Durum", field: "plan_status", kind: "choice" },
      { id: "staff", label: { term: "staff" }, field: "staff", kind: "ref" },
      { id: "kind", label: "Tür", field: "plan_kind", kind: "choice" },
    ],
  },
  import: false,
  export: false,
  print: false,
});

/** Plan kalemi (`plans.item`): a service of the plan, with its phase, its stages and its price. */
const PLAN_ITEM = defineRecord({
  id: "plan_item",
  module: "plans",
  class: "main",
  channel: "plans.item",
  terms: { one: "planItem", many: "planItem.plural" },
  fields: {
    plan: { ...PLAN_REF, required: true },
    client: { ...CLIENT_REF, readOnly: true },
    service: { ...SERVICE_REF, required: true },
    phase: { kind: "text", label: "Grup", maxLength: 60 },
    // What a sector says of a place: a tooth and its surface, a region of the body.
    area: { kind: "text", label: { term: "planArea" }, maxLength: 40 },
    detail: { kind: "text", label: { term: "planDetail" }, maxLength: 80 },
    quantity: {
      kind: "integer",
      label: "Adet",
      required: true,
      default: 1,
      min: 1,
      max: 999,
    },
    unit_price: {
      kind: "number",
      label: "Birim fiyat (KDV dahil)",
      scale: "kurus",
      min: 0,
      help: "Boş bırakılırsa hizmetin fiyatı yazılır.",
    },
    discount: {
      kind: "number",
      label: "İskonto",
      scale: "kurus",
      min: 0,
      default: 0,
    },
    stages: {
      kind: "rows",
      label: "Aşamalar",
      help: "Boş bırakılırsa hizmetin aşamaları yazılır.",
      maxRows: 12,
      columns: {
        title: { kind: "text", label: "Aşama", required: true, maxLength: 60 },
      },
    },
    stage: { kind: "text", label: "Sıradaki aşama", readOnly: true },
    total: money("Tutar"),
    item_status: {
      kind: "choice",
      label: "Durum",
      options: PLAN_ITEM_STATUSES,
      readOnly: true,
    },
    reason: { kind: "text", label: "Neden", readOnly: true },
    remind_on: { kind: "date", label: "Hatırlatma", readOnly: true },
  } as FieldMap,
  title: "service",
  list: {
    columns: [
      { field: "service", sortable: false },
      { field: "phase" },
      { field: "quantity", sortable: false },
      { field: "total", sortable: false },
      { field: "item_status", sortable: false },
    ],
    defaultSort: { field: "phase", direction: "asc" },
    filters: [
      { id: "plan", label: { term: "plan" }, field: "plan", kind: "ref" },
      {
        id: "client",
        label: { term: "client" },
        field: "client",
        kind: "ref",
      },
      { id: "status", label: "Durum", field: "item_status", kind: "choice" },
    ],
  },
  import: false,
  export: false,
  print: false,
});

/** Hedef (`plans.goal`): a tree of at most three levels under a plan. */
const GOAL = defineRecord({
  id: "goal",
  module: "plans",
  class: "main",
  channel: "plans.goal",
  terms: { one: "goal", many: "goal.plural" },
  fields: {
    plan: { ...PLAN_REF, required: true },
    text: {
      kind: "text",
      label: "Hedef",
      required: true,
      multiline: true,
      maxLength: 500,
    },
    level: {
      kind: "choice",
      label: "Düzey",
      required: true,
      default: "long",
      options: GOAL_LEVELS,
    },
    parent: {
      kind: "ref",
      label: "Üst hedef",
      record: "goal",
      display: "text",
      table: "practice_goal",
    },
    criterion: { kind: "text", label: "Ölçüt", maxLength: 300 },
    goal_status: {
      kind: "choice",
      label: "Durum",
      required: true,
      default: "open",
      options: GOAL_STATUSES,
    },
    progress: {
      kind: "integer",
      label: "İlerleme (%)",
      required: true,
      default: 0,
      min: 0,
      max: 100,
    },
  } as FieldMap,
  title: "text",
  list: {
    columns: [
      { field: "text" },
      { field: "level", sortable: false },
      { field: "goal_status", sortable: false },
      { field: "progress", sortable: false },
    ],
    defaultSort: { field: "text", direction: "asc" },
    filters: [
      { id: "plan", label: { term: "plan" }, field: "plan", kind: "ref" },
    ],
  },
  import: false,
  export: false,
  print: false,
});

export {
  PLAN_REF,
  GOAL,
  GOAL_LEVELS,
  GOAL_STATUSES,
  PLAN,
  PLAN_ITEM,
  PLAN_ITEM_STATUSES,
  PLAN_KINDS,
  PLAN_STATUSES,
};
