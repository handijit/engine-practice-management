import { formatDay } from "@handijitcom/app-kit";
import {
  ProgramRecordDialog,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  DebtorsTable,
  formatBalance,
  ListPage,
  Reference,
  useNavigation,
} from "@handijitcom/app-kit/react";
import type { DebtorRow } from "@handijitcom/app-kit/react";
import { GROUP_KINDS } from "@handijitcom/engine-practice-management";
import { DataTable, formatPhone, StatusBadge } from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import {
  capital,
  countText,
  labelOf,
  LIST_LIMIT,
  statusBadge,
  useEngine,
  useOpen,
} from "../kit";
import type { ClientRow, Page, Row } from "../kit";
import { searchTextOf, subjectOf } from "../menu";
import type { ClientsTab, Route } from "../routes";

type Debtor = Omit<DebtorRow, "account"> & {
  readonly accountId: string;
  readonly client: string | null;
  readonly contactId: string;
  readonly isInstitution: boolean;
};
type OwnerRow = Row & {
  readonly name: string;
  readonly phone: string | null;
  readonly animals: number;
  readonly balance: number | null;
};
type GroupRow = Row & {
  readonly name: string;
  readonly group_kind: string;
  readonly member_count: number;
};

/** The states each tab lists; no state for all of them. */
const STATES: Readonly<Partial<Record<ClientsTab, readonly string[]>>> = {
  active: ["active"],
  prospect: ["prospect"],
  passive: ["passive", "deceased"],
  all: [],
};

const phoneText = (phone: string | null | undefined): string =>
  phone == null || phone === "" ? "–" : formatPhone(phone);

/** Danışanlar: the files by their state, those who owe, and the owners or the groups. */
const ClientsPage = ({
  tab = "active",
}: {
  readonly tab?: ClientsTab;
}): ReactElement => {
  const { call, lower, profile, term } = useEngine();
  const navigation = useNavigation<Route>();
  const open = useOpen();
  const [search, setSearch] = useState("");
  const [group, setGroup] = useState<GroupRow | "new" | null>(null);
  const [round, setRound] = useState(0);
  const isAnimals = profile.clients === "animals";
  const subject = subjectOf(profile);
  const files = `party.${subject}`;
  const read = <T,>(channel: string, input: object): Promise<Page<T>> =>
    call<Page<T>>(channel, input);
  const filesOf = (state: ClientsTab, limit: number, text = "") => {
    const states = STATES[state] ?? [];
    return read<ClientRow>(`${files}:list`, {
      limit,
      ...(states.length === 0 ? {} : { filters: { status: states } }),
      ...(text === "" ? {} : { search: text }),
    });
  };
  const counts = useLoad(async () => {
    const [active, prospect, passive, all, debtors, extra] = await Promise.all([
      filesOf("active", 1),
      filesOf("prospect", 1),
      filesOf("passive", 1),
      filesOf("all", 1),
      read("party.account.debtors", { limit: 1 }),
      isAnimals
        ? read("party.owner:list", { limit: 1 })
        : profile.hasGroups
          ? read("party.group:list", { limit: 1 })
          : Promise.resolve({ rows: [], total: 0 }),
    ]);
    return {
      active: active.total,
      prospect: prospect.total,
      passive: passive.total,
      all: all.total,
      debtors: debtors.total,
      extra: extra.total,
    };
  }, [round]);
  const list = useLoad(async (): Promise<{
    readonly tab: ClientsTab;
    readonly page: Page<unknown>;
  }> => {
    const query = {
      limit: LIST_LIMIT,
      ...(search === "" ? {} : { search }),
    };
    return {
      tab,
      page: await (tab === "debtors"
        ? read("party.account.debtors", query)
        : tab === "owners"
          ? read("party.owner:list", query)
          : tab === "groups"
            ? read("party.group:list", query)
            : filesOf(tab, LIST_LIMIT, search)),
    };
  }, [tab, search, round]);
  // The rows of the tab before are not drawn with this one's columns while it is read.
  const page = list.data?.tab === tab ? list.data.page : null;
  const rows = <T,>(): readonly T[] => (page?.rows ?? []) as readonly T[];
  const newFile = {
    label: `Yeni ${lower(subject)}`,
    onClick: () => navigation.navigate({ view: "new-client" }),
  };
  const newGroup = {
    label: `Yeni ${lower("group")}`,
    onClick: () => setGroup("new"),
  };
  const noun =
    tab === "owners"
      ? lower("owner")
      : tab === "groups"
        ? lower("group")
        : tab === "debtors"
          ? "borçlu"
          : lower(subject);
  const columns: DataTableColumn<ClientRow>[] = [
    {
      key: "name",
      label: "Ad",
      isAlwaysVisible: true,
      render: (row) => row.name,
    },
    ...(isAnimals
      ? [
          {
            key: "owner",
            label: term("owner"),
            render: (row: ClientRow) => (
              <Reference
                text={String(row["owner_name"] ?? "")}
                onOpen={open("owner", row.owner)}
              />
            ),
          },
        ]
      : []),
    { key: "file", label: "Dosya no", render: (row) => row.file_no },
    {
      key: "phone",
      label: "Telefon",
      render: (row) =>
        phoneText(
          isAnimals ? row.owner_phone : (row.phone ?? row.relative_phone)
        ),
    },
    {
      key: "last",
      label: "Son geliş",
      render: (row) =>
        row.last_visit === null ? "–" : formatDay(row.last_visit),
    },
    {
      key: "status",
      label: "Durum",
      render: (row) => {
        const { label, tone } = statusBadge(row.client_status);
        return <StatusBadge tone={tone}>{label}</StatusBadge>;
      },
    },
    ...(isAnimals
      ? []
      : [
          {
            key: "balance",
            label: "Hesap",
            isNumeric: true,
            render: (row: ClientRow) => formatBalance(row.balance ?? 0),
          },
        ]),
  ];
  return (
    <>
      <ListPage
        title={term(`${subject}.plural`)}
        primaryAction={tab === "groups" ? newGroup : newFile}
        tabs={{
          items: [
            {
              id: "active",
              label: "Aktif",
              count: counts.data?.active ?? null,
            },
            {
              id: "prospect",
              label: "Ön kayıt",
              count: counts.data?.prospect ?? null,
            },
            {
              id: "passive",
              label: "Pasif",
              count: counts.data?.passive ?? null,
            },
            {
              id: "debtors",
              label: "Borçlular",
              count: counts.data?.debtors ?? null,
            },
            ...(isAnimals
              ? [
                  {
                    id: "owners",
                    label: term("owner.plural"),
                    count: counts.data?.extra ?? null,
                  },
                ]
              : profile.hasGroups
                ? [
                    {
                      id: "groups",
                      label: term("group.plural"),
                      count: counts.data?.extra ?? null,
                    },
                  ]
                : []),
            { id: "all", label: "Tümü", count: counts.data?.all ?? null },
          ],
          activeId: tab,
          onChange: (id) => {
            setSearch("");
            navigation.replace({ view: "clients", tab: id as ClientsTab });
          },
        }}
        search={{
          value: search,
          onChange: setSearch,
          placeholder:
            tab === "groups"
              ? "Ad"
              : tab === "owners" || tab === "debtors"
                ? "Ad ya da telefon"
                : searchTextOf(profile),
        }}
        footer={{ count: countText(page, noun) }}
        isLoading={page === null && list.error === null}
        error={list.error}
        onRetry={list.reload}
        isEmpty={page?.rows.length === 0}
        isFiltered={search !== ""}
        onClearFilter={() => setSearch("")}
        empty={
          tab === "debtors"
            ? {
                title: "Borçlu yok.",
                description: "Ödenmemiş hesaplar burada listelenir.",
              }
            : tab === "owners"
              ? {
                  title: `Henüz ${lower("owner")} yok.`,
                  description: `Yeni ${lower("animal")} eklerken ${lower("owner.acc")} de yazarsınız.`,
                  action: newFile,
                }
              : tab === "groups"
                ? {
                    title: `Henüz ${lower("group")} yok.`,
                    description:
                      "Aynı seansa birlikte gelenleri bir araya getirin.",
                    action: newGroup,
                  }
                : tab === "active" || tab === "all"
                  ? {
                      title: `Henüz ${lower(subject)} yok.`,
                      description:
                        "Tek tek ekleyin ya da Ayarlar › İçe ve dışa aktarma'dan Excel listenizi alın.",
                      action: newFile,
                    }
                  : { title: `Bu durumda ${lower(subject)} yok.` }
        }
        testId="clients"
      >
        {tab === "debtors" ? (
          <DebtorsTable
            rows={rows<Debtor>().map((row) => ({
              ...row,
              account: `${row.isInstitution ? "institution" : row.client === null ? "owner" : "client"}:${row.isInstitution ? row.accountId : (row.client ?? row.contactId)}`,
            }))}
            onOpen={(key) => {
              const [view, id] = key.split(":") as [
                "client" | "institution" | "owner",
                string,
              ];
              navigation.navigate({ view, id, tab: "account" });
            }}
          />
        ) : tab === "owners" ? (
          <DataTable<OwnerRow>
            label={term("owner.plural")}
            rows={[...rows<OwnerRow>()]}
            getRowKey={(row) => row.id}
            onRowActivate={(row) =>
              navigation.navigate({ view: "owner", id: row.id })
            }
            columns={[
              {
                key: "name",
                label: "Ad",
                isAlwaysVisible: true,
                render: (row) => row.name,
              },
              {
                key: "phone",
                label: "Telefon",
                render: (row) => phoneText(row.phone),
              },
              {
                key: "animals",
                label: term("animal.plural"),
                isNumeric: true,
                render: (row) => row.animals,
              },
              {
                key: "balance",
                label: "Hesap",
                isNumeric: true,
                render: (row) => formatBalance(row.balance ?? 0),
              },
            ]}
          />
        ) : tab === "groups" ? (
          <DataTable<GroupRow>
            label={term("group.plural")}
            rows={[...rows<GroupRow>()]}
            getRowKey={(row) => row.id}
            onRowActivate={(row) => setGroup(row)}
            columns={[
              {
                key: "name",
                label: "Ad",
                isAlwaysVisible: true,
                render: (row) => row.name,
              },
              {
                key: "kind",
                label: "Tür",
                render: (row) => labelOf(GROUP_KINDS, row.group_kind),
              },
              {
                key: "members",
                label: "Üye",
                isNumeric: true,
                render: (row) => row.member_count,
              },
            ]}
          />
        ) : (
          <DataTable<ClientRow>
            label={term(`${subject}.plural`)}
            rows={[...rows<ClientRow>()]}
            getRowKey={(row) => row.id}
            onRowActivate={(row) =>
              navigation.navigate({ view: "client", id: row.id })
            }
            columns={columns}
          />
        )}
      </ListPage>
      {group !== null && (
        <ProgramRecordDialog
          record="client_group"
          row={group === "new" ? null : group}
          title={group === "new" ? newGroup.label : capital(group.name)}
          onClose={() => setGroup(null)}
          onSaved={() => {
            setGroup(null);
            setRound((value) => value + 1);
          }}
        />
      )}
    </>
  );
};

export { ClientsPage, phoneText };
