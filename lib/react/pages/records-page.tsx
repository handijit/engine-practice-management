import { useLoad } from "@handijitcom/app-kit/program-react";
import { ListPage, useNavigation } from "@handijitcom/app-kit/react";
import { DataTable, formatMoney } from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import type { ReactElement, ReactNode } from "react";
import { useState } from "react";

import { countText, LIST_LIMIT, useEngine } from "../kit";
import type { Named, Page, Row } from "../kit";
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

/** A tab that is a small list or the page's rules (TASARIM section 2). */
type PanelTab<Id extends string> = {
  readonly id: Id;
  readonly label: string;
  readonly panel: ReactNode;
};

type RecordsPageProps<Id extends string> = {
  /** The page's name and the records' own words. */
  readonly title: string;
  readonly one: string;
  readonly channel: string;
  /** The tab shown; default the first. */
  readonly tab: Id;
  readonly tabs: readonly (RecordsTab<Id> | PanelTab<Id>)[];
  readonly routeOf: (tab: Id) => Route;
  readonly columns: readonly DataTableColumn<NamedRow>[];
  readonly placeholder: string;
  readonly onOpen: (id: string) => void;
  /** The new record's dialog. */
  readonly dialog: (onClose: () => void) => ReactNode;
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
}: RecordsPageProps<Id>): ReactElement => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const [search, setSearch] = useState("");
  const [isAdding, setAdding] = useState(false);
  const small = one.toLocaleLowerCase("tr-TR");
  const current = tabs.find(({ id }) => id === tab);
  const listOf = (
    each: RecordsTab<Id>,
    input: object
  ): Promise<Page<NamedRow>> =>
    call<Page<NamedRow>>(`${channel}:list`, {
      ...(each.filters === undefined ? {} : { filters: each.filters }),
      ...input,
    });
  const counts = useLoad(
    async () =>
      Object.fromEntries(
        await Promise.all(
          tabs.flatMap((each) =>
            "panel" in each
              ? []
              : [
                  listOf(each, { limit: 1 }).then(
                    ({ total }) => [each.id, total] as const
                  ),
                ]
          )
        )
      ) as Partial<Record<Id, number>>,
    [channel]
  );
  const list = useLoad(
    async () =>
      current === undefined || "panel" in current
        ? null
        : {
            tab,
            page: await listOf(current, {
              limit: LIST_LIMIT,
              ...(search === "" ? {} : { search }),
            }),
          },
    [channel, tab, search]
  );
  const page = list.data?.tab === tab ? list.data.page : null;
  const isPanel = current !== undefined && "panel" in current;
  const add = {
    label: `Yeni ${small}`,
    isWrite: true,
    onClick: () => setAdding(true),
  };
  return (
    <>
      <ListPage
        title={title}
        {...(isPanel ? {} : { primaryAction: add })}
        tabs={{
          items: tabs.map((each) => ({
            id: each.id,
            label: each.label,
            ...("panel" in each
              ? {}
              : { count: counts.data?.[each.id] ?? null }),
          })),
          activeId: tab,
          onChange: (id) => {
            setSearch("");
            navigation.replace(routeOf(id as Id));
          },
        }}
        search={{ value: search, onChange: setSearch, placeholder }}
        footer={{ count: countText(page, small) }}
        isLoading={!isPanel && page === null && list.error === null}
        error={isPanel ? null : list.error}
        onRetry={list.reload}
        isEmpty={page?.rows.length === 0}
        isFiltered={search !== ""}
        onClearFilter={() => setSearch("")}
        empty={
          current !== undefined && "empty" in current
            ? { title: current.empty as string }
            : { title: `Henüz ${small} yok.`, action: add }
        }
        panel={isPanel ? current.panel : undefined}
      >
        <DataTable<NamedRow>
          label={title}
          rows={[...(page?.rows ?? [])]}
          getRowKey={(row) => row.id}
          onRowActivate={(row) => onOpen(row.id)}
          columns={[...columns]}
        />
      </ListPage>
      {isAdding && dialog(() => setAdding(false))}
    </>
  );
};

export type { NamedRow, PanelTab, RecordsTab };
export { nameColumn, priceText, RecordsPage, usedColumn, useNames };
