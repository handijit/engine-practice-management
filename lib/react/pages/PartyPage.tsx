import {
  ProgramRecordDialog,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  RecordPage,
  TableCard,
  useNavigation,
  useShellNavigate,
  WriteButton,
} from "@handijitcom/app-kit/react";
import { formatDay } from "@handijitcom/app-kit";
import { ANIMAL_SPECIES } from "@handijitcom/engine-practice-management";
import {
  ConfirmDialog,
  formatPhone,
  FormGrid,
  FormGridItem,
  ReadOnlyValue,
  StatusBadge,
  toast,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { AccountTab } from "../account";
import { RecordTable } from "../cells";
import { DebtDialog } from "../dialogs/debt";
import { act, labelOf, LIST_LIMIT, statusBadge, useEngine } from "../kit";
import type { ClientRow, Named, Page, Row } from "../kit";
import type { Route } from "../routes";

type PartyRow = Row & {
  readonly name: string;
  readonly phone: string | null;
  readonly email: string | null;
  readonly tax_number: string | null;
  readonly tax_office: string | null;
  readonly address: string | null;
  readonly district: string | null;
  readonly city: string | null;
};
/** Whose card it is, and what hangs on it. */
type PartyKind = {
  readonly record: "institution" | "owner";
  readonly back: Route;
  readonly fields: readonly string[];
  /** The account its work is written to: an institution's record is its account. */
  readonly accountOf: (row: PartyRow) => string | null;
};

const CONTACT_FIELDS = [
  "phone",
  "email",
  "address",
  "district",
  "city",
] as const;
const KINDS: Readonly<Record<PartyKind["record"], PartyKind>> = {
  owner: {
    record: "owner",
    back: { view: "clients", tab: "owners" },
    fields: [
      "name",
      ...CONTACT_FIELDS,
      "tax_number",
      "tax_office",
      "e_invoice",
      "opening_balance",
    ],
    accountOf: (row) => row["account"] as string | null,
  },
  institution: {
    record: "institution",
    back: { view: "institutions" },
    fields: [
      "name",
      "kind",
      ...CONTACT_FIELDS,
      "tax_number",
      "tax_office",
      "e_invoice",
      "opening_balance",
    ],
    accountOf: (row) => row.id,
  },
};

/** The animals of an owner, each opening its file. */
const Animals = ({ owner }: { readonly owner: Named }): ReactElement => {
  const { call, lower, term } = useEngine();
  const navigation = useNavigation<Route>();
  const load = useLoad(
    () =>
      call<Page<ClientRow>>("party.animal:list", {
        filters: { owner: [owner.id] },
        limit: LIST_LIMIT,
      }),
    [owner.id]
  );
  return (
    <TableCard
      title={term("animal.plural")}
      toolbar={
        <WriteButton
          type="button"
          isNew
          variant={UIVariant.SECONDARY}
          onClick={() => navigation.navigate({ view: "new-client", owner })}
        >
          {`${term("animal")} ekle`}
        </WriteButton>
      }
    >
      <RecordTable<ClientRow>
        record="party.animal"
        onChanged={load.reload}
        label={term("animal.plural")}
        rows={[...(load.data?.rows ?? [])]}
        isLoading={load.data === null && load.error === null}
        emptyMessage={load.error ?? `Henüz ${lower("animal")} yok.`}
        onRowActivate={(row) =>
          navigation.navigate({ view: "client", id: row.id })
        }
        columns={[
          {
            key: "name",
            label: "Ad",
            isAlwaysVisible: true,
            render: (row) => row.name,
          },
          {
            key: "species",
            label: "Tür",
            render: (row) => labelOf(ANIMAL_SPECIES, row["species"]) || "–",
          },
          {
            key: "breed",
            label: "Irk",
            render: (row) => String(row["breed"] ?? "–"),
          },
          {
            key: "last_visit",
            label: "Son geliş",
            render: (row) =>
              row.last_visit === null ? "–" : formatDay(row.last_visit),
          },
          { key: "file_no", label: "Dosya no", render: (row) => row.file_no },
          {
            key: "client_status",
            label: "Durum",
            render: (row) => {
              const { label, tone } = statusBadge(row.client_status);
              return <StatusBadge tone={tone}>{label}</StatusBadge>;
            },
          },
        ]}
      />
    </TableCard>
  );
};

/** Sahip or kurum: a card with its phone and tax details, and its account. */
const PartyPage = ({
  kind,
  id,
  tab = "info",
}: {
  readonly kind: PartyKind["record"];
  readonly id: string;
  readonly tab?: string;
}): ReactElement => {
  const { call, term } = useEngine();
  const navigation = useNavigation<Route>();
  /** From a message: the page it is about may be closed by then, or behind another. */
  const openTab = useShellNavigate<Route>();
  const { accountOf, back, fields, record } = KINDS[kind];
  const [dialog, setDialog] = useState<"card" | "debt" | "remove" | null>(null);
  // What the account reads again after an act.
  const [round, setRound] = useState(0);
  const load = useLoad(
    () => call<PartyRow>(`party.${record}:get`, id),
    [record, id]
  );
  const row = load.data;
  const account = row === null ? null : accountOf(row);
  const close = (): void => setDialog(null);
  const shown = (label: string, value: string | null, span: 4 | 6 | 12 = 4) => (
    <FormGridItem span={span}>
      <ReadOnlyValue label={label} value={value === "" ? null : value} />
    </FormGridItem>
  );
  return (
    <>
      <RecordPage
        title={row?.name ?? term(record)}
        meta={
          row === null || row.phone === null || row.phone === ""
            ? term(record)
            : `${term(record)} · ${formatPhone(row.phone)}`
        }
        back={{
          label: term(`${record}.plural`),
          onClick: () => navigation.navigate(back),
        }}
        actions={[
          {
            id: "card",
            label: "Bilgileri düzenle",
            isWrite: true,
            onSelect: () => setDialog("card"),
          },
          // Whom the practice pays owes it nothing: a supplier has no such debt.
          ...(kind === "owner" ||
          !["laboratory", "supplier"].includes(String(row?.["kind"]))
            ? [
                {
                  id: "debt",
                  label: "Borç yaz",
                  isWrite: true,
                  onSelect: () => setDialog("debt"),
                },
              ]
            : []),
          {
            id: "remove",
            label: "Kaydı sil",
            isDanger: true,
            onSelect: () => setDialog("remove"),
          },
        ]}
        activeTabId={tab}
        onTabChange={(next) =>
          navigation.replace({ view: record, id, tab: next })
        }
        isLoading={load.isLoading && row === null}
        error={load.error}
        onRetry={load.reload}
        testId={record}
        tabs={[
          {
            id: "info",
            label: "Bilgiler",
            frame: "cards",
            content:
              row === null ? null : (
                <>
                  <ContentCard title="Bilgiler">
                    <FormGrid>
                      {shown(
                        "Telefon",
                        row.phone === null || row.phone === ""
                          ? null
                          : formatPhone(row.phone)
                      )}
                      {shown("E-posta", row.email)}
                      {shown("TCKN ya da vergi no", row.tax_number)}
                      {shown(
                        "Adres",
                        [row.address, row.district, row.city]
                          .filter(Boolean)
                          .join(", "),
                        12
                      )}
                    </FormGrid>
                  </ContentCard>
                  {kind === "owner" && (
                    <Animals owner={{ id, name: row.name }} />
                  )}
                </>
              ),
          },
          {
            id: "account",
            label: "Hesap",
            frame: "cards",
            content:
              account === null ? null : (
                <AccountTab key={round} account={account} />
              ),
          },
        ]}
      />
      {row === null || dialog === null ? null : dialog === "remove" ? (
        <ConfirmDialog
          isOpen
          variant="destructive"
          title={`${row.name} silinsin mi?`}
          description="Dosyası, bir dosyada ödeyen kaydı, borcu ya da ödemesi olan kayıt silinmez."
          confirmLabel="Kaydı sil"
          onClose={close}
          onConfirm={() =>
            act(async () => {
              const gone = await call<{ version: number }>(
                `party.${record}:remove`,
                { id, version: row.version }
              );
              navigation.replace(back);
              toast.success(`${row.name} silindi.`, {
                action: {
                  label: "Geri al",
                  onClick: () =>
                    void act(async () => {
                      await call(`party.${record}:restore`, {
                        id,
                        version: gone.version,
                      });
                      openTab({ view: record, id });
                    }),
                },
              });
            })
          }
        />
      ) : dialog === "debt" && account !== null ? (
        <DebtDialog
          account={account}
          name={row.name}
          onClose={close}
          onDone={() => {
            close();
            setRound((value) => value + 1);
          }}
        />
      ) : (
        <ProgramRecordDialog
          record={record}
          row={row}
          fields={fields}
          title={row.name}
          onClose={close}
          onSaved={() => {
            close();
            load.reload();
          }}
        />
      )}
    </>
  );
};

export { PartyPage };
