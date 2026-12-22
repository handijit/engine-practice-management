import { useLoad } from "@handijitcom/app-kit/program-react";
import { ListPage, useNavigation } from "@handijitcom/app-kit/react";
import { DataTable } from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import type { ComponentProps, ReactElement, ReactNode } from "react";
import { useState } from "react";

import { countText, LIST_LIMIT, useEngine } from "./kit";
import type { Page, Row } from "./kit";
import type { Route } from "./routes";

type Ask = { readonly search?: string; readonly limit: number };
type Add = { readonly label: string; readonly onClick: () => void };

/** A tab that lists rows, each opening what it is. */
type ListTab<Item extends { readonly id: string } = Row> = {
  readonly id: string;
  readonly label: string;
  /** A record's channels (`billing.charge`), or the program's own reading. */
  readonly source: string | ((ask: Ask) => Promise<Page<Item>>);
  readonly filters?: Readonly<Record<string, unknown>>;
  /** The rows' own word ("tahsilat"), in the count under the list. */
  readonly noun: string;
  /** What an empty list says; by default that there is none yet, offering the primary. */
  readonly empty?: string;
  readonly placeholder: string;
  /** The page's primary on this tab. */
  readonly add?: Add;
  readonly columns: readonly DataTableColumn<Item>[];
  readonly onOpen?: (row: Item) => void;
  /** False leaves the tab's count out: it is nothing that waits. */
  readonly isCounted?: boolean;
  /** False when the reading cannot be searched. */
  readonly hasSearch?: boolean;
};

/** A tab that is a small list or the page's rules (TASARIM section 2). */
type PanelTab = {
  readonly id: string;
  readonly label: string;
  readonly panel: ReactNode;
  readonly add?: Add;
};

/** A list tab over rows of its own kind; the screen itself only knows that they have an id. */
const listTab = <Item extends { readonly id: string }>(
  tab: ListTab<Item>
): ListTab => tab as unknown as ListTab;

/** A menu page: its lists by tab, then the small lists and the rules about them. */
const ListScreen = ({
  title,
  tabs,
  activeId,
  routeOf,
  revision = 0,
  note,
  ...page
}: {
  readonly title: string;
  readonly tabs: readonly (ListTab | PanelTab)[];
  readonly activeId: string;
  readonly routeOf: (tab: string) => Route;
  /** Grows after an act, so that the lists are read again. */
  readonly revision?: number;
  /** Said beside the count under the list ("Kasa 1.250,00 TL"). */
  readonly note?: string;
} & Pick<
  ComponentProps<typeof ListPage>,
  "actions" | "moreActions" | "testId"
>): ReactElement => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const [search, setSearch] = useState("");
  const current = tabs.find(({ id }) => id === activeId) ?? tabs[0];
  const read = (tab: ListTab, ask: Ask): Promise<Page<Row>> =>
    typeof tab.source === "string"
      ? call<Page<Row>>(`${tab.source}:list`, {
          ...(tab.filters === undefined ? {} : { filters: tab.filters }),
          ...ask,
        })
      : tab.source(ask);
  const counts = useLoad(
    async () =>
      Object.fromEntries(
        await Promise.all(
          tabs.flatMap((tab) =>
            "panel" in tab || tab.isCounted === false
              ? []
              : [
                  read(tab, { limit: 1 }).then(
                    ({ total }) => [tab.id, total] as const
                  ),
                ]
          )
        )
      ) as Readonly<Record<string, number>>,
    [title, revision]
  );
  const shown =
    current === undefined || "panel" in current ? undefined : current;
  const list = useLoad(
    async () =>
      shown === undefined
        ? null
        : {
            tab: shown.id,
            page: await read(shown, {
              limit: LIST_LIMIT,
              ...(search === "" ? {} : { search }),
            }),
          },
    [activeId, search, revision]
  );
  // The answer of the tab before is not this one's.
  const rows = list.data?.tab === shown?.id ? (list.data?.page ?? null) : null;
  const add =
    current?.add === undefined ? undefined : { ...current.add, isWrite: true };
  return (
    <ListPage
      {...page}
      title={title}
      {...(add === undefined ? {} : { primaryAction: add })}
      {...(tabs.length === 1
        ? {}
        : {
            tabs: {
              items: tabs.map((tab) => ({
                id: tab.id,
                label: tab.label,
                ...("panel" in tab || tab.isCounted === false
                  ? {}
                  : { count: counts.data?.[tab.id] ?? null }),
              })),
              activeId,
              onChange: (id) => {
                setSearch("");
                navigation.replace(routeOf(id));
              },
            },
          })}
      {...(shown?.hasSearch === false
        ? {}
        : {
            search: {
              value: search,
              onChange: setSearch,
              placeholder: shown?.placeholder ?? "",
            },
          })}
      {...(shown === undefined
        ? {}
        : {
            footer: {
              count: countText(rows, shown.noun),
              ...(note === undefined ? {} : { hint: note }),
            },
          })}
      isLoading={shown !== undefined && rows === null && list.error === null}
      error={shown === undefined ? null : list.error}
      onRetry={list.reload}
      isEmpty={rows?.rows.length === 0}
      isFiltered={search !== ""}
      onClearFilter={() => setSearch("")}
      empty={{
        title: shown?.empty ?? `Henüz ${shown?.noun ?? "kayıt"} yok.`,
        ...(add === undefined || shown?.empty !== undefined
          ? {}
          : { action: add }),
      }}
      panel={
        current !== undefined && "panel" in current ? current.panel : undefined
      }
    >
      {shown !== undefined && (
        <DataTable<Row>
          label={`${title}, ${shown.label}`}
          rows={[...(rows?.rows ?? [])]}
          getRowKey={(row) => row.id}
          {...(shown.onOpen === undefined
            ? {}
            : { onRowActivate: shown.onOpen })}
          columns={[...shown.columns]}
        />
      )}
    </ListPage>
  );
};

export type { ListTab, PanelTab };
export { ListScreen, listTab };
