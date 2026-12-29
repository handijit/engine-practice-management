import {
  ListCount,
  useLoad,
  useMoreList,
} from "@handijitcom/app-kit/program-react";
import {
  ListPage,
  useNavigation,
  useTabState,
} from "@handijitcom/app-kit/react";
import { DataTable } from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import type { ComponentProps, ReactElement, ReactNode } from "react";
import { Fragment } from "react";

import { closed, RecordTable } from "./cells";
import { useEngine } from "./kit";
import type { Page, Row } from "./kit";
import type { Route } from "./routes";

type Input = Readonly<Record<string, unknown>>;
type Add = {
  readonly label: string;
  readonly onClick: () => void;
  /** Ctrl+N presses it: it makes a new record, though its label does not begin with "Yeni". */
  readonly isNew?: boolean;
};

/** A tab that lists rows, each opening what it is. */
type ListTab<Item extends { readonly id: string } = Row> = {
  readonly id: string;
  readonly label: string;
  /** A record's channels (`billing.charge`), or a channel of the engine's own, read by offset. */
  readonly source:
    string | { readonly channel: string; readonly input?: Input };
  /** The filters of a record's list. */
  readonly filters?: Input;
  /** The rows' own word ("tahsilat"): "Henüz tahsilat yok." */
  readonly noun: string;
  /** What an empty list says; by default that there is none yet, offering the primary. */
  readonly empty?: string;
  readonly placeholder: string;
  /** The page's primary on this tab. */
  readonly add?: Add;
  readonly columns: readonly DataTableColumn<Item>[];
  readonly onOpen?: (row: Item) => void | Promise<void>;
  /** What a row's own state keeps closed, though its field is open. */
  readonly canEdit?: (row: Item, key: string) => boolean;
  /** Why the cells of a list that is no record's are not edited; counted by the program. */
  readonly cells?: DataTableColumn<Item>["readOnly"];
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

/** The channel a tab lists from, and what it asks of it. */
const askOf = (tab: ListTab): readonly [string, Input] =>
  typeof tab.source === "string"
    ? [
        `${tab.source}:list`,
        tab.filters === undefined ? {} : { filters: tab.filters },
      ]
    : [tab.source.channel, tab.source.input ?? {}];

/** The tab's rows: a record's are edited where they stand, any other list is only read. */
const Rows = ({
  tab,
  label,
  rows,
  onChanged,
}: {
  readonly tab: ListTab;
  readonly label: string;
  readonly rows: readonly Row[];
  readonly onChanged: () => void;
}): ReactElement => {
  const { recordOf } = useEngine();
  const open = tab.onOpen === undefined ? {} : { onRowActivate: tab.onOpen };
  return typeof tab.source === "string" &&
    recordOf(tab.source) !== undefined ? (
    <RecordTable<Row>
      {...open}
      record={tab.source}
      label={label}
      rows={rows}
      columns={tab.columns}
      onChanged={onChanged}
      {...(tab.canEdit === undefined ? {} : { canEdit: tab.canEdit })}
    />
  ) : (
    <DataTable<Row>
      {...open}
      label={label}
      rows={[...rows]}
      getRowKey={(row) => row.id}
      columns={closed(tab.cells ?? "computed", tab.columns)}
    />
  );
};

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
  const [search, setSearch] = useTabState("search", "");
  const current = tabs.find(({ id }) => id === activeId) ?? tabs[0];
  const counts = useLoad(
    async () =>
      Object.fromEntries(
        await Promise.all(
          tabs.flatMap((tab) =>
            "panel" in tab || tab.isCounted === false
              ? []
              : [askOf(tab)].map(([channel, input]) =>
                  call<Page<Row>>(channel, { ...input, limit: 1 }).then(
                    ({ total }) => [tab.id, total] as const
                  )
                )
          )
        )
      ) as Readonly<Record<string, number>>,
    [title, revision]
  );
  const shown =
    current === undefined || "panel" in current ? undefined : current;
  const [channel, input] = shown === undefined ? [null, {}] : askOf(shown);
  const list = useMoreList<Row>(
    channel,
    { ...input, ...(search === "" ? {} : { search }) },
    [activeId, revision]
  );
  const rows = list.data?.rows ?? null;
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
              count: <ListCount list={list} />,
              ...(note === undefined ? {} : { hint: note }),
            },
          })}
      isLoading={shown !== undefined && rows === null && list.error === null}
      error={shown === undefined ? null : list.error}
      onRetry={list.reload}
      isEmpty={rows?.length === 0}
      isFiltered={search !== ""}
      onClearFilter={() => setSearch("")}
      empty={{
        title: shown?.empty ?? `Henüz ${shown?.noun ?? "kayıt"} yok.`,
        ...(add === undefined || shown?.empty !== undefined
          ? {}
          : { action: add }),
      }}
      panel={
        // Each tab's panel is its own: what was typed or open on one is not carried to the next.
        current !== undefined && "panel" in current ? (
          <Fragment key={current.id}>{current.panel}</Fragment>
        ) : undefined
      }
    >
      {shown !== undefined && (
        <Rows
          key={shown.id}
          tab={shown}
          label={`${title}, ${shown.label}`}
          rows={rows ?? []}
          onChanged={() => {
            list.reload();
            counts.reload();
          }}
        />
      )}
    </ListPage>
  );
};

export type { ListTab, PanelTab };
export { ListScreen, listTab };
