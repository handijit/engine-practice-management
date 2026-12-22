import { useLoad } from "@handijitcom/app-kit/program-react";
import { formatMoney } from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import type { ComponentProps, ReactElement, ReactNode } from "react";
import { useState } from "react";

import { LIST_LIMIT, useEngine } from "../kit";
import type { Named, Page, Row } from "../kit";
import { ListScreen, listTab } from "../list";
import type { PanelTab } from "../list";
import type { Route } from "../routes";

type NamedRow = Row & Named;

const nameColumn: DataTableColumn<NamedRow> = {
  key: "name",
  label: "Ad",
  isAlwaysVisible: true,
  render: (row) => row.name,
};
const usedColumn: DataTableColumn<NamedRow> = {
  key: "active",
  label: "Kullanımda",
  render: (row) => (row["active"] === false ? "Hayır" : "Evet"),
};
/** A price of the service list (price4) as money. */
const priceText = (price4: unknown): string =>
  typeof price4 === "number" ? formatMoney(Math.round(price4 / 100)) : "–";

/** The names of a record's rows by their ids, for the lists that only keep the id. */
const useNames = (channel: string): ((id: unknown) => string) => {
  const { call } = useEngine();
  const list = useLoad(
    () => call<Page<NamedRow>>(`${channel}:list`, { limit: LIST_LIMIT }),
    [channel]
  );
  return (id) => list.data?.rows.find((row) => row.id === id)?.name ?? "";
};

/** A tab that lists the page's records, each opening its own page. */
type RecordsTab<Id extends string> = {
  readonly id: Id;
  readonly label: string;
  readonly filters?: Readonly<Record<string, unknown>>;
  /** What an empty list says; the page's own sentence when it lists every record. */
  readonly empty?: string;
};

type RecordsPageProps<Id extends string> = {
  /** The page's name and the records' own words. */
  readonly title: string;
  readonly one: string;
  readonly channel: string;
  readonly tab: Id;
  readonly tabs: readonly (RecordsTab<Id> | PanelTab)[];
  readonly routeOf: (tab: Id) => Route;
  readonly columns: readonly DataTableColumn<NamedRow>[];
  readonly placeholder: string;
  readonly onOpen: (id: string) => void;
  /** The new record's dialog. */
  readonly dialog: (onClose: () => void) => ReactNode;
  readonly moreActions?: ComponentProps<typeof ListScreen>["moreActions"];
};

/**
 * A menu page of the practice's own records (staff, services, institutions, forms): the records by
 * their state, then the small lists and the rules about them.
 */
const RecordsPage = <Id extends string>({
  title,
  one,
  channel,
  tab,
  tabs,
  routeOf,
  columns,
  placeholder,
  onOpen,
  dialog,
  moreActions,
}: RecordsPageProps<Id>): ReactElement => {
  const [isAdding, setAdding] = useState(false);
  const noun = one.toLocaleLowerCase("tr-TR");
  const add = { label: `Yeni ${noun}`, onClick: () => setAdding(true) };
  return (
    <>
      <ListScreen
        title={title}
        activeId={tab}
        {...(moreActions === undefined ? {} : { moreActions })}
        routeOf={(id) => routeOf(id as Id)}
        tabs={tabs.map((each) =>
          "panel" in each
            ? each
            : listTab<NamedRow>({
                ...each,
                source: channel,
                noun,
                placeholder,
                add,
                columns,
                onOpen: (row) => onOpen(row.id),
              })
        )}
      />
      {isAdding && dialog(() => setAdding(false))}
    </>
  );
};

export type { NamedRow, RecordsTab };
export { nameColumn, priceText, RecordsPage, usedColumn, useNames };
