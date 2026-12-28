import { EXEMPTION_FIELD } from "@handijitcom/domain-commercial-document";
import { PRODUCT_FIELDS } from "@handijitcom/domain-product";
import { defineRecord } from "@handijitcom/engine-kit";
import type { FieldMap } from "@handijitcom/engine-kit";

import { CLIENT_REF, STAFF_REF } from "./refs";

/** The kinds a new file begins with; the practice changes them in Stok › Türler. */
const PRODUCT_GROUPS = Object.freeze([
  "Sarf malzemesi",
  "İlaç",
  "Aşı",
  "Mama",
  "Aksesuar",
]);

/** What a lot's last day says. */
const LOT_STATUSES = Object.freeze([
  { value: "expired", label: "Tarihi geçti" },
  { value: "soon", label: "30 gün içinde" },
  { value: "later", label: "90 gün içinde" },
  { value: "ok", label: "Uygun" },
] as const);

const PRODUCT_REF = {
  kind: "ref",
  label: { term: "product" },
  record: "product",
  display: "name",
  table: "product_product",
} as const;
const quantity = (label: string) =>
  ({ kind: "number", label, scale: "qty4", readOnly: true }) as const;

/** Ürün (`catalog.product`): what is used in the work or sold, and how much of it there is. */
const PRODUCT = defineRecord({
  id: "product",
  module: "stock",
  class: "main",
  channel: "catalog.product",
  terms: { one: "product", many: "product.plural" },
  fields: {
    name: PRODUCT_FIELDS.name,
    code: { ...PRODUCT_FIELDS.code, label: "Kod" },
    group: { ...PRODUCT_FIELDS.group, label: "Tür", required: true },
    unit: PRODUCT_FIELDS.unit,
    sale_price: {
      ...PRODUCT_FIELDS.sale_price,
      label: "Satış fiyatı (KDV dahil)",
    },
    purchase_price: {
      ...PRODUCT_FIELDS.purchase_price,
      label: "Alış fiyatı (KDV dahil)",
    },
    vat_rate: PRODUCT_FIELDS.vat_rate,
    exemption: EXEMPTION_FIELD,
    barcode: PRODUCT_FIELDS.barcode,
    track_lots: {
      kind: "boolean",
      label: "Lot ve son kullanma tarihi tutulur",
      default: false,
    },
    critical: {
      kind: "number",
      label: "Kritik seviye",
      scale: "qty4",
      min: 0,
      help: "Stok bunun altına inince Bugün'de görünür.",
    },
    on_hand: quantity("Stok"),
    is_critical: {
      kind: "boolean",
      label: "Kritik seviyenin altında",
      readOnly: true,
    },
    next_expiry: { kind: "date", label: "En yakın SKT", readOnly: true },
    active: { ...PRODUCT_FIELDS.active, label: "Kullanımda" },
  } as FieldMap,
  title: "name",
  list: {
    columns: [
      { field: "name" },
      { field: "on_hand", sortable: false },
      { field: "sale_price" },
      { field: "critical", sortable: false },
      { field: "next_expiry", sortable: false },
      { field: "group", sortable: false },
      { field: "code" },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [
      { id: "group", label: "Tür", field: "group", kind: "ref" },
      {
        id: "critical",
        label: "Kritik seviyenin altında",
        field: "is_critical",
        kind: "boolean",
      },
      { id: "active", label: "Kullanımda", field: "active", kind: "boolean" },
    ],
  },
  import: {
    key: "name",
    headers: {
      name: ["ürün", "ürün adı", "malzeme"],
      code: ["kod", "stok kodu"],
      group: ["tür", "grup"],
      unit: ["birim"],
      sale_price: ["satış fiyatı", "fiyat"],
      purchase_price: ["alış fiyatı"],
      vat_rate: ["kdv"],
      barcode: ["barkod"],
    },
  },
  export: {
    columns: [
      "code",
      "name",
      "group",
      "unit",
      "on_hand",
      "critical",
      "next_expiry",
      "sale_price",
      "vat_rate",
      "barcode",
    ],
  },
  print: false,
});

/** Ürün türü (`catalog.group`): the practice's own list of what it keeps. */
const PRODUCT_GROUP = defineRecord({
  id: "product_group",
  module: "stock",
  class: "main",
  channel: "catalog.group",
  terms: { one: "productGroup", many: "productGroup.plural" },
  fields: {
    name: {
      kind: "text",
      label: "Ad",
      required: true,
      maxLength: 80,
      search: true,
    },
    products: {
      kind: "integer",
      label: { term: "product.plural" },
      readOnly: true,
    },
  } as FieldMap,
  title: "name",
  list: {
    columns: [{ field: "name" }, { field: "products", sortable: false }],
    defaultSort: { field: "name", direction: "asc" },
    filters: [],
  },
  import: false,
  export: false,
  print: false,
});

/** Lot (`stock.lot`): what is on hand of each lot, and until when it may be used. */
const LOT = defineRecord({
  id: "lot",
  module: "stock",
  class: "main",
  channel: "stock.lot",
  terms: { one: "lot", many: "lot.plural" },
  fields: {
    product: { ...PRODUCT_REF, readOnly: true },
    lot_no: { kind: "text", label: "Lot no", readOnly: true },
    expires_on: {
      kind: "date",
      label: "Son kullanma tarihi",
      readOnly: true,
    },
    on_hand: quantity("Stok"),
    lot_status: {
      kind: "choice",
      label: "Durum",
      options: LOT_STATUSES,
      readOnly: true,
    },
  } as FieldMap,
  title: "lot_no",
  list: {
    columns: [
      { field: "product", sortable: false },
      { field: "lot_no", sortable: false },
      { field: "expires_on" },
      { field: "on_hand", sortable: false },
      { field: "lot_status", sortable: false },
    ],
    defaultSort: { field: "expires_on", direction: "asc" },
    filters: [
      {
        id: "status",
        label: "Durum",
        field: "lot_status",
        kind: "choice",
      },
      {
        id: "product",
        label: { term: "product" },
        field: "product",
        kind: "ref",
      },
    ],
  },
  import: false,
  export: {
    columns: ["product", "lot_no", "expires_on", "on_hand", "lot_status"],
  },
  print: false,
});

/** Mal kabul (`stock.receipt`): what came in one delivery; written by `stock.receive`. */
const GOODS_RECEIPT = defineRecord({
  id: "goods_receipt",
  module: "stock",
  class: "main",
  channel: "stock.receipt",
  terms: { one: "goodsReceipt", many: "goodsReceipt.plural" },
  fields: {
    received_on: { kind: "date", label: "Tarih", readOnly: true },
    supplier: { kind: "text", label: "Tedarikçi", readOnly: true },
    document_no: { kind: "text", label: "Belge no", readOnly: true },
    products: {
      kind: "text",
      label: { term: "product.plural" },
      readOnly: true,
    },
    total: { kind: "number", label: "Tutar", scale: "kurus", readOnly: true },
    receipt_status: {
      kind: "choice",
      label: "Durum",
      options: [
        { value: "live", label: "Girdi" },
        { value: "reversed", label: "Geri alındı" },
      ],
      readOnly: true,
    },
  } as FieldMap,
  title: "received_on",
  list: {
    columns: [
      { field: "supplier", sortable: false },
      { field: "products", sortable: false },
      { field: "total", sortable: false },
      { field: "receipt_status", sortable: false },
      { field: "received_on" },
      { field: "document_no", sortable: false },
    ],
    defaultSort: { field: "received_on", direction: "desc" },
    filters: [
      { id: "date", label: "Tarih", field: "received_on", kind: "date-range" },
    ],
  },
  import: false,
  export: {
    columns: [
      "received_on",
      "supplier",
      "document_no",
      "products",
      "total",
      "receipt_status",
    ],
  },
  print: false,
});

/** Kullanım (`stock.usage`): which lot of what went to whom; a recall is answered from here. */
const USAGE = defineRecord({
  id: "usage",
  module: "stock",
  class: "main",
  channel: "stock.usage",
  terms: { one: "usage", many: "usage.plural" },
  fields: {
    used_on: { kind: "date", label: "Tarih", readOnly: true },
    client: { ...CLIENT_REF, readOnly: true },
    product: { ...PRODUCT_REF, readOnly: true },
    quantity: quantity("Miktar"),
    total: { kind: "number", label: "Tutar", scale: "kurus", readOnly: true },
    lots: { kind: "text", label: "Lot", readOnly: true },
    staff: { ...STAFF_REF, readOnly: true },
    usage_status: {
      kind: "choice",
      label: "Durum",
      options: [
        { value: "live", label: "Kullanıldı" },
        { value: "reversed", label: "Geri alındı" },
      ],
      readOnly: true,
    },
  } as FieldMap,
  title: "used_on",
  list: {
    columns: [
      { field: "client", sortable: false },
      { field: "product", sortable: false },
      { field: "quantity", sortable: false },
      { field: "total", sortable: false },
      { field: "used_on" },
      { field: "staff", sortable: false },
      { field: "lots", sortable: false },
    ],
    defaultSort: { field: "used_on", direction: "desc" },
    filters: [
      { id: "date", label: "Tarih", field: "used_on", kind: "date-range" },
      { id: "client", label: { term: "client" }, field: "client", kind: "ref" },
      {
        id: "product",
        label: { term: "product" },
        field: "product",
        kind: "ref",
      },
    ],
  },
  import: false,
  export: {
    columns: ["used_on", "client", "product", "quantity", "lots", "staff"],
  },
  print: false,
});

export {
  GOODS_RECEIPT,
  LOT,
  LOT_STATUSES,
  PRODUCT,
  PRODUCT_GROUP,
  PRODUCT_GROUPS,
  PRODUCT_REF,
  USAGE,
};
