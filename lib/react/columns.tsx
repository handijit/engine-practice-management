import { formatDay } from "@handijitcom/app-kit";
import { Reference } from "@handijitcom/app-kit/react";
import { formatMoney, formatPhone, StatusBadge } from "@handijitcom/ui";
import type { DataTableColumn, StatusTone } from "@handijitcom/ui";

import { labelOf, useOpen } from "./kit";
import type { Row } from "./kit";

type Column = DataTableColumn<Row>;

const textOf = (row: Row, key: string): string | null =>
  typeof row[key] === "string" && row[key] !== "" ? row[key] : null;

const text = (key: string, label: string): Column => ({
  key,
  label,
  render: (row) => textOf(row, key) ?? "–",
});
/** Words without an end take a second line: the amounts after them stay in sight at 1280 pixels. */
const words = (key: string, label: string): Column => ({
  ...text(key, label),
  isWrapped: true,
});
/** What a row is told by; it is never hidden on a narrow window. */
const name = (label = "Ad", key = "name"): Column => ({
  ...words(key, label),
  isAlwaysVisible: true,
});
const day = (key: string, label: string): Column => ({
  key,
  label,
  render: (row) => {
    const value = textOf(row, key);
    return value === null ? "–" : formatDay(value.slice(0, 10));
  },
});
const money = (key: string, label: string): Column => ({
  key,
  label,
  isMoney: true,
  // Where there is no amount none is said: "0,00 TL" is a price.
  render: (row) => (typeof row[key] === "number" ? formatMoney(row[key]) : "–"),
});
/**
 * What the person still owes. What waits at an institution is said apart, on its own line: nobody
 * asks the person for it.
 */
const owed: Column = {
  key: "open",
  label: "Kalan",
  isMoney: true,
  render: ({ institution_open: awaited, open }) =>
    typeof open !== "number" ? (
      "–"
    ) : (
      <>
        {formatMoney(open)}
        {typeof awaited === "number" && awaited > 0 && (
          <small className="hd-practice-sub">
            <span>{`Kurumda ${formatMoney(awaited)}`}</span>
          </small>
        )}
      </>
    ),
};
const phone = (key = "phone", label = "Telefon"): Column => ({
  key,
  label,
  render: (row) => formatPhone(textOf(row, key) ?? "") || "–",
});
const count = (key: string, label: string): Column => ({
  key,
  label,
  isNumeric: true,
  render: (row) => String(row[key] ?? 0),
});
const inUse: Column = {
  key: "active",
  label: "Kullanımda",
  render: (row) => (row["active"] === false ? "Hayır" : "Evet"),
};
/** A choice's word. */
const choice = (
  key: string,
  label: string,
  options: Parameters<typeof labelOf>[0]
): Column => ({
  key,
  label,
  render: (row) => labelOf(options, row[key]) || "–",
});
/** A state in its colour (ux/practice-management.md section 2). */
const state = (
  key: string,
  options: Parameters<typeof labelOf>[0],
  tones: Readonly<Record<string, StatusTone>>
): Column => ({
  key,
  label: "Durum",
  render: (row) => (
    <StatusBadge tone={tones[row[key] as string] ?? "neutral"}>
      {labelOf(options, row[key])}
    </StatusBadge>
  ),
});

type RefView = Parameters<ReturnType<typeof useOpen>>[0];

/**
 * A column that names another record and opens its page: the row keeps the id (`client`) and,
 * beside it, the name (`client_name`).
 */
const useRefColumn = (): ((
  key: string,
  label: string,
  view: RefView
) => Column) => {
  const open = useOpen();
  return (key, label, view) => ({
    key,
    label,
    isWrapped: true,
    render: (row) => (
      <Reference
        text={textOf(row, `${key}_name`)}
        onOpen={open(view, textOf(row, key))}
      />
    ),
  });
};

export type { Column };
/** The options of a record's choice field. */
const optionsOf = (
  record: { readonly fields: Readonly<Record<string, unknown>> },
  field: string
): readonly { readonly value: string; readonly label: string }[] =>
  (
    record.fields[field] as {
      options: readonly { readonly value: string; readonly label: string }[];
    }
  ).options;

export {
  optionsOf,
  choice,
  count,
  day,
  inUse,
  money,
  name,
  owed,
  phone,
  state,
  text,
  textOf,
  words,
  useRefColumn,
};
