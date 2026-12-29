import { useProgramRecordCells } from "@handijitcom/app-kit/program-react";
import { DataTable, RecordLink } from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import type { ComponentProps, ReactElement } from "react";

import { useEngine } from "./kit";

type Listed = Readonly<Record<string, unknown>> & { readonly id: string };
type Reason = NonNullable<DataTableColumn<Listed>["readOnly"]>;

/**
 * Columns nobody types in: counted by the program (`computed`), written once (`final`, `log`) or
 * edited on their own page (`page`). A column that says it by itself keeps its word.
 */
const closed = <Item,>(
  reason: Reason,
  columns: readonly DataTableColumn<Item>[]
): DataTableColumn<Item>[] =>
  columns.map((column) =>
    column.edit === undefined &&
    column.readOnly === undefined &&
    column.srLabel === undefined
      ? { ...column, readOnly: reason }
      : column
  );

/**
 * The column of a row's own buttons. What the row is there for is never scrolled out of sight: the
 * buttons keep their place at the end while the rest of the table moves under them.
 */
const rowActions = Object.freeze({
  key: "actions",
  srLabel: "İşlemler",
  isAlwaysVisible: true,
  isPrintHidden: true,
  sticky: "end",
} as const);

type RecordTableProps<Item extends Listed> = Omit<
  ComponentProps<typeof DataTable<Item>>,
  "columns" | "getRowKey" | "rows"
> & {
  /** The record: its definition's id or its channels' base (`plans.item`). */
  readonly record: string;
  readonly rows: readonly Item[];
  readonly columns: readonly DataTableColumn<Item>[];
  /** After a cell is written: the rows are read again. */
  readonly onChanged: () => void;
  /** What a row's own state keeps closed, though its field is open (a plan already shown). */
  readonly canEdit?: (row: Item, key: string) => boolean;
};

/**
 * The name of the record a row points at: the one just chosen, the one the row carries
 * (`staff_name`), else what the column itself says (a product's kind, named from its list).
 * Nothing only when nothing is chosen.
 */
const nameOf =
  <Item extends Listed>({ key, render }: DataTableColumn<Item>) =>
  (row: Item): string => {
    const { [`${key}__display`]: chosen, [`${key}_name`]: carried } = row;
    const name = chosen === undefined ? (carried ?? render?.(row, 0)) : chosen;
    return typeof name === "string" && name !== "–" ? name : "";
  };

/**
 * A table of the engine's records, edited where it stands (TASARIM section 6): a column whose key
 * is a field of the record takes its cell from the definition, any other is counted. The record's
 * name opens it. A cell is checked and saved as the record's form is.
 */
const RecordTable = <Item extends Listed>({
  record,
  rows,
  columns,
  onChanged,
  canEdit,
  ...table
}: RecordTableProps<Item>): ReactElement => {
  const { recordOf } = useEngine();
  const cells = useProgramRecordCells<Item>(record, { onChanged });
  const definition = recordOf(record);
  const references = Object.entries(definition?.fields ?? {}).flatMap(
    ([key, { kind }]) => (kind === "ref" ? [key] : [])
  );
  const { onRowActivate } = table;
  const cellOf = (column: DataTableColumn<Item>): DataTableColumn<Item> => {
    const { key, render } = column;
    if (
      column.edit !== undefined ||
      column.readOnly !== undefined ||
      column.srLabel !== undefined
    )
      return column;
    if (key === definition?.title && onRowActivate !== undefined)
      return {
        ...column,
        readOnly: "page",
        render: (row, index) => {
          const name = render?.(row, index);
          return typeof name === "string" && name !== "" && name !== "–" ? (
            <RecordLink
              // eslint-disable-next-line handijit/no-dropped-press -- it only goes to a page and writes nothing: a second press goes to the same one
              onOpen={() => void onRowActivate(row, index)}
            >
              {name}
            </RecordLink>
          ) : (
            name
          );
        },
      };
    const { edit, readOnly = "computed" } = cells(key);
    if (edit === undefined) return { ...column, readOnly };
    const isReference = references.includes(key);
    return {
      ...column,
      edit: {
        draw: (slot) =>
          canEdit?.(slot.row, key) === false
            ? slot.render(slot.row)
            : edit.draw(
                // A cell that opens is a button: the name in it is no link of its own.
                isReference ? { ...slot, render: nameOf(column) } : slot
              ),
      },
    };
  };
  return (
    <DataTable<Item>
      {...table}
      // A reference's cell says the name the row already carries (`staff_name`).
      rows={rows.map((row) => ({
        ...row,
        ...Object.fromEntries(
          references.flatMap((key) =>
            typeof row[`${key}_name`] === "string"
              ? [[`${key}__display`, row[`${key}_name`]]]
              : []
          )
        ),
      }))}
      getRowKey={(row) => row.id}
      columns={columns.map(cellOf)}
    />
  );
};

export { closed, RecordTable, rowActions };
