import type { StatusTone } from "@handijitcom/ui";

import type { Column } from "./columns";

/** Ten thousandths of a unit, as the stock keeps a quantity. */
const QTY = 10_000;

const quantityText = (value: unknown): string =>
  typeof value === "number"
    ? (value / QTY).toLocaleString("tr-TR", { maximumFractionDigits: 4 })
    : "–";
const quantityColumn = (key: string, label: string): Column => ({
  key,
  label,
  isNumeric: true,
  render: (row) => quantityText(row[key]),
});

const LOT_TONES: Readonly<Record<string, StatusTone>> = {
  expired: "danger",
  soon: "warning",
  later: "info",
  ok: "success",
};
const PAPER_TONES: Readonly<Record<string, StatusTone>> = {
  live: "success",
  reversed: "neutral",
};

/** The product's own fields; what is on hand and its lots are written elsewhere. */
const PRODUCT_CARD = [
  "name",
  "code",
  "group",
  "unit",
  "sale_price",
  "purchase_price",
  "vat_rate",
  "exemption",
  "barcode",
  "track_lots",
] as const;

export {
  LOT_TONES,
  PAPER_TONES,
  PRODUCT_CARD,
  QTY,
  quantityColumn,
  quantityText,
};
