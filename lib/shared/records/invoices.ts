import { documentFields } from "@handijitcom/domain-commercial-document";
import { defineRecord } from "@handijitcom/engine-kit";
import type { FieldMap } from "@handijitcom/engine-kit";

import { omit } from "../omit";
import { PLAN_REF } from "./plans";
import { CLIENT_REF } from "./refs";

/** Fatura (`billing.invoice`): the paper of charges that are already owed, and its return. */
const INVOICE = defineRecord({
  id: "invoice",
  module: "billing",
  class: "main",
  channel: "billing.invoice",
  terms: { one: "invoice", many: "invoice.plural" },
  fields: {
    ...omit(documentFields(), "account"),
    party_name: { ...documentFields()["party_name"], label: "Alıcı" },
    lacks_e_document: {
      kind: "boolean",
      label: "e-Belgesi girilmemiş",
      readOnly: true,
    },
  } as FieldMap,
  title: "number",
  list: {
    columns: [
      { field: "number" },
      { field: "date" },
      { field: "party_name" },
      { field: "status", sortable: false, priority: 1 },
      { field: "payable" },
      { field: "e_document_number", sortable: false, priority: 2 },
    ],
    defaultSort: { field: "date", direction: "desc" },
    filters: [
      { id: "date", label: "Tarih", field: "date", kind: "date-range" },
      { id: "status", label: "Durum", field: "status", kind: "choice" },
      { id: "type", label: "Tür", field: "document_type", kind: "choice" },
      {
        id: "no-e-document",
        label: "e-Belgesi girilmemiş",
        field: "lacks_e_document",
        kind: "boolean",
      },
    ],
  },
  import: false,
  export: {
    columns: [
      "number",
      "date",
      "party_name",
      "status",
      "subtotal",
      "vat_total",
      "payable",
      "e_document_number",
    ],
  },
  print: false,
});

/** Where a quote stands: what the client said, or the day it stopped standing. */
const QUOTE_DECISIONS = Object.freeze([
  { value: "waiting", label: "Bekliyor" },
  { value: "accepted", label: "Kabul edildi" },
  { value: "rejected", label: "Vazgeçildi" },
  { value: "replaced", label: "Yenisi verildi" },
  { value: "expired", label: "Süresi geçti" },
] as const);

/** Teklif (`quotes.quote`): a plan's items with their prices, on paper until a day. */
const QUOTE = defineRecord({
  id: "quote",
  module: "quotes",
  class: "main",
  channel: "quotes.quote",
  terms: { one: "quote", many: "quote.plural" },
  fields: {
    ...omit(documentFields(), "account", "status"),
    client: { ...CLIENT_REF, readOnly: true },
    plan: { ...PLAN_REF, readOnly: true },
    decision: {
      kind: "choice",
      label: "Karar",
      options: QUOTE_DECISIONS,
      readOnly: true,
    },
    revision: { kind: "integer", label: "Sürüm", readOnly: true },
  } as FieldMap,
  title: "number",
  list: {
    columns: [
      { field: "number" },
      { field: "date" },
      { field: "party_name" },
      { field: "revision", sortable: false, priority: 2 },
      { field: "payable" },
      { field: "decision", sortable: false },
    ],
    defaultSort: { field: "date", direction: "desc" },
    filters: [
      { id: "plan", label: { term: "plan" }, field: "plan", kind: "ref" },
      { id: "date", label: "Tarih", field: "date", kind: "date-range" },
      { id: "decision", label: "Karar", field: "decision", kind: "choice" },
    ],
  },
  import: false,
  export: {
    columns: [
      "number",
      "date",
      "party_name",
      "revision",
      "payable",
      "decision",
    ],
  },
  print: false,
});

export { INVOICE, QUOTE, QUOTE_DECISIONS };
