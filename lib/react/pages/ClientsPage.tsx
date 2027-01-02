import { formatDay, formatMoney } from "@handijitcom/app-kit";
import {
  ListCount,
  useMoreList,
  ProgramRecordDialog,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  DebtorsTable,
  formatBalance,
  ListPage,
  Reference,
  useNavigation,
  useTabState,
} from "@handijitcom/app-kit/react";
import type { DebtorRow } from "@handijitcom/app-kit/react";
import type { Kurus } from "@handijitcom/decimal";
import {
  ANIMAL_SPECIES,
  GROUP_KINDS,
} from "@handijitcom/engine-practice-management";
import { formatPhone, StatusBadge } from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { RecordTable } from "../cells";
import { textOf } from "../columns";
import { capital, labelOf, statusBadge, useEngine, useOpen } from "../kit";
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
  const [search, setSearch] = useTabState("search", "");
  const [group, setGroup] = useState<GroupRow | "new" | null>(null);
  const [round, setRound] = useState(0);
  const isAnimals = profile.clients === "animals";
  const subject = subjectOf(profile);
  const files = `party.${subject}`;
  const read = <T,>(channel: string, input: object): Promise<Page<T>> =>
    call<Page<T>>(channel, input);
  const countOf = (state: ClientsTab) =>
    read(`${files}:list`, {
      limit: 1,
      ...(STATES[state] === undefined
        ? {}
        : { filters: { status: STATES[state] } }),
    });
  const counts = useLoad(async () => {
    const [active, prospect, passive, all, debtors, extra] = await Promise.all([
      countOf("active"),
      countOf("prospect"),
      countOf("passive"),
      countOf("all"),
      call<Page<unknown> & { amount: Kurus }>("party.account.debtors", {
        institutions: false,
        limit: 1,
      }),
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
      owed: debtors.amount,
      extra: extra.total,
    };
  }, [round]);
  const states = STATES[tab] ?? [];
  const list = useMoreList<unknown>(
    tab === "debtors"
      ? "party.account.debtors"
      : tab === "owners"
        ? "party.owner:list"
        : tab === "groups"
          ? "party.group:list"
          : `${files}:list`,
    {
      ...(states.length === 0 ? {} : { filters: { status: states } }),
      ...(search === "" ? {} : { search }),
      ...(tab === "debtors" ? { institutions: false } : {}),
    },
    [round]
  );
  const page = list.data;
  // What a cell changes can move a file to another tab.
  const changed = (): void => setRound((value) => value + 1);
  const rows = <T,>(): readonly T[] => (page?.rows ?? []) as readonly T[];
  const newFile = {
    label: `Yeni ${lower(subject)}`,
    onClick: () => navigation.navigate({ view: "new-client" }),
  };
  const newGroup = {
    label: `Yeni ${lower("group")}`,
    onClick: () => setGroup("new"),
  };
  const columns: DataTableColumn<ClientRow>[] = [
    {
      key: "name",
      isWrapped: true,
      label: "Ad",
      isAlwaysVisible: true,
      render: (row) => row.name,
    },
    ...(isAnimals
      ? [
          {
            key: "owner",
            isWrapped: true,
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
    {
      key: "phone",
      label: "Telefon",
      // The owner's number is on the owner's card.
      ...(isAnimals ? { readOnly: "page" as const } : {}),
      render: (row) =>
        phoneText(
          isAnimals ? row.owner_phone : (row.phone ?? row.relative_phone)
        ),
    },
    {
      key: "balance",
      label: "Hesap",
      isNumeric: true,
      ...(isAnimals ? { readOnly: "page" as const } : {}),
      render: (row) => formatBalance(row.balance ?? 0),
    },
    {
      key: "last_visit",
      label: "Son geliş",
      render: (row) =>
        row.last_visit === null ? "–" : formatDay(row.last_visit),
    },
    {
      key: "client_status",
      label: "Durum",
      render: (row) => {
        const { label, tone } = statusBadge(row.client_status);
        return <StatusBadge tone={tone}>{label}</StatusBadge>;
      },
    },
    ...(isAnimals
      ? [
          {
            key: "species",
            label: "Tür",
            render: (row: ClientRow) =>
              labelOf(ANIMAL_SPECIES, row["species"]) || "–",
          },
          {
            key: "breed",
            label: "Irk",
            render: (row: ClientRow) => String(row["breed"] ?? "–"),
          },
        ]
      : []),
    {
      key: "primary_staff",
      isWrapped: true,
      label: term("staff"),
      render: (row) => (
        <Reference
          text={textOf(row, "primary_staff_name")}
          onOpen={open("employee", textOf(row, "primary_staff"))}
        />
      ),
    },
    { key: "file_no", label: "Dosya no", render: (row) => row.file_no },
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
        footer={{
          count: <ListCount list={list} />,
          ...(tab === "debtors" && search === "" && counts.data !== null
            ? { hint: `Toplam alacak ${formatMoney(counts.data.owed)}` }
            : {}),
        }}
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
                description: `Borcu olanlar burada listelenir. Kurumların borcu ${term("institution.plural")} sayfasındadır.`,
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
          <RecordTable<OwnerRow>
            record="party.owner"
            onChanged={changed}
            label={term("owner.plural")}
            rows={[...rows<OwnerRow>()]}
            onRowActivate={(row) =>
              navigation.navigate({ view: "owner", id: row.id })
            }
            columns={[
              {
                key: "name",
                isWrapped: true,
                label: "Ad",
                isAlwaysVisible: true,
                render: (row) => row.name,
              },
              {
                key: "animals",
                label: term("animal.plural"),
                isNumeric: true,
                render: (row) => row.animals,
              },
              {
                key: "phone",
                label: "Telefon",
                render: (row) => phoneText(row.phone),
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
          <RecordTable<GroupRow>
            record="party.group"
            onChanged={changed}
            label={term("group.plural")}
            rows={[...rows<GroupRow>()]}
            onRowActivate={(row) => setGroup(row)}
            columns={[
              {
                key: "name",
                isWrapped: true,
                label: "Ad",
                isAlwaysVisible: true,
                render: (row) => row.name,
              },
              {
                key: "group_kind",
                label: "Tür",
                render: (row) => labelOf(GROUP_KINDS, row.group_kind),
              },
              {
                key: "member_count",
                label: "Üye",
                isNumeric: true,
                render: (row) => row.member_count,
              },
            ]}
          />
        ) : (
          <RecordTable<ClientRow>
            record={files}
            onChanged={changed}
            label={term(`${subject}.plural`)}
            rows={[...rows<ClientRow>()]}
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
            changed();
          }}
        />
      )}
    </>
  );
};

export { ClientsPage, phoneText };
