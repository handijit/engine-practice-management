import type { FieldIssue } from "@handijitcom/data";
import { COMMISSION_RULE_FIELDS } from "@handijitcom/domain-commission";
import { defineRecord } from "@handijitcom/engine-kit";

import { SERVICE_REF, STAFF_REF } from "./refs";

/** What a share is taken of, and when it is earned. */
const COMMISSION_BASES = Object.freeze([
  { value: "charged", label: "Yapılan işin tutarı" },
  { value: "collected", label: "Tahsil edilen tutar" },
  { value: "invoiced", label: "Belgesi kesilen tutar" },
  { value: "less_cost", label: "Laboratuvar maliyeti düşülmüş tutar" },
] as const);

/** Hakediş kuralı (`commission.rule`): domain-commission's rule with the clinic's own scope. */
const COMMISSION_RULE = defineRecord({
  id: "commission_rule",
  module: "commission",
  class: "main",
  channel: "commission.rule",
  terms: { one: "commissionRule", many: "commissionRule.plural" },
  fields: {
    name: COMMISSION_RULE_FIELDS.name,
    employee: { ...STAFF_REF, help: "Boş bırakılırsa herkes." },
    services: {
      ...SERVICE_REF,
      kind: "ref-list",
      label: { term: "service.plural" },
      help: "Boş bırakılırsa hepsi.",
    },
    method: {
      ...COMMISSION_RULE_FIELDS.method,
      label: "Nasıl",
      options: [
        { value: "percent", label: "Yüzde" },
        { value: "per_session", label: "Yapılan iş başına" },
      ],
    },
    rate: {
      ...COMMISSION_RULE_FIELDS.rate,
      label: "Oran (%)",
      max: 10_000,
      required: true,
      visibleWhen: { field: "method", is: "percent" },
    },
    amount: {
      ...COMMISSION_RULE_FIELDS.amount,
      required: true,
      visibleWhen: { field: "method", is: "per_session" },
    },
    basis: {
      kind: "choice",
      label: "Hangi tutardan",
      required: true,
      default: "charged",
      options: COMMISSION_BASES,
    },
    valid_from: COMMISSION_RULE_FIELDS.valid_from,
    valid_until: COMMISSION_RULE_FIELDS.valid_until,
    active: { ...COMMISSION_RULE_FIELDS.active, label: "Kullanımda" },
    note: COMMISSION_RULE_FIELDS.note,
  },
  title: "name",
  rules: (row): FieldIssue[] => [
    ...(row.method === "percent" && !row.rate
      ? [{ field: "rate", message: "Oranı yazın." }]
      : []),
    ...(row.method === "per_session" && !row.amount
      ? [{ field: "amount", message: "Tutarı yazın." }]
      : []),
    ...(row.method === "per_session" && row.basis === "less_cost"
      ? [
          {
            field: "basis",
            message: "Maliyet yalnız yüzdeyle hesaplanan hakedişten düşülür.",
          },
        ]
      : []),
  ],
  list: {
    columns: [
      { field: "name" },
      { field: "employee", sortable: false },
      { field: "method", sortable: false, priority: 2 },
      { field: "rate", sortable: false },
      { field: "amount", sortable: false },
      { field: "basis", sortable: false, priority: 1 },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [
      { id: "active", label: "Kullanımda", field: "active", kind: "boolean" },
      {
        id: "employee",
        label: { term: "staff" },
        field: "employee",
        kind: "ref",
      },
    ],
  },
  import: false,
  export: {
    columns: ["name", "employee", "method", "rate", "amount", "basis"],
  },
  print: false,
});

export { COMMISSION_BASES, COMMISSION_RULE };
