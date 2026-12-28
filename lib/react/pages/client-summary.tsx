import { formatDateTime, formatDay } from "@handijitcom/app-kit";
import {
  ProgramRecordDialog,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  AccountState,
  ContentCard,
  PatternState,
  Reference,
  TableCard,
  WriteButton,
} from "@handijitcom/app-kit/react";
import { CustomFieldDetails } from "@handijitcom/domain-custom-field/react";
import {
  ANIMAL_SEXES,
  ANIMAL_SPECIES,
  NEUTERED,
  CONSENT_STATES,
  RELATION_KINDS,
  SEXES,
} from "@handijitcom/engine-practice-management";
import {
  Alert,
  Button,
  ConfirmDialog,
  FormGrid,
  FormGridItem,
  formatPhone,
  ReadOnlyValue,
  StatusBadge,
  Timeline,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement, ReactNode } from "react";
import { useState } from "react";

import { balanceOf } from "../account";
import type { Custom } from "../dialogs/client";
import { RecordTable } from "../cells";
import { act, labelOf, useEngine, useOpen } from "../kit";
import type { AccountNow, ClientRow, Row } from "../kit";
import { whenText } from "../visit";
import type { VisitLine } from "../visit";

type RelationRow = Row & {
  readonly name: string;
  readonly phone: string | null;
  readonly relation_kind: string;
  readonly can_be_informed: boolean;
  readonly can_consent: boolean;
  readonly is_payer: boolean;
};
type CoverageRow = Row & {
  readonly institution: string;
  readonly institution_name: string;
  readonly policy_no: string | null;
  readonly valid_to: string | null;
  readonly is_valid: boolean;
};
/** `party.open`: the file with whom and what it is tied to. */
type Opened = {
  readonly client: ClientRow;
  readonly kind: "animal" | "person";
  readonly contact: {
    readonly id: string;
    readonly name: string;
    readonly phone: string | null;
  };
  readonly payer: { readonly account: string; readonly name: string } | null;
  readonly accountId: string;
  readonly account: AccountNow;
  readonly primaryStaff: string | null;
  readonly relations: readonly RelationRow[];
  readonly coverages: readonly CoverageRow[];
  readonly groups: readonly { readonly id: string; readonly name: string }[];
  readonly custom: Custom;
  readonly consentMissing: readonly string[];
  readonly hasNoticeText: boolean;
  readonly openEncounters?: readonly { readonly id: string }[];
  readonly nextControlOn?: string | null;
  readonly appointments?: readonly VisitLine[];
  readonly noShows?: number;
  /** Nothing hangs on the file yet: one opened by mistake may go. */
  readonly isEmpty: boolean;
  readonly followups?: readonly {
    readonly id: string;
    readonly kindLabel: string;
    readonly detail: string;
  }[];
};
type TimelineRow = {
  readonly kind: string;
  readonly id: string;
  readonly at: string;
  readonly title: string;
  readonly detail: string;
};

/** What a line of the history says besides its title. */
const detailText = ({ kind, detail }: TimelineRow): string | null =>
  kind === "consent"
    ? labelOf(CONSENT_STATES, detail)
    : kind === "form"
      ? detail === "open"
        ? "Yarım"
        : null
      : detail || null;

/** Geçmiş: everything that happened to the file, the newest first. */
const History = ({ client }: { readonly client: string }): ReactElement => {
  const { call } = useEngine();
  const [limit, setLimit] = useState(10);
  const load = useLoad(
    () =>
      call<{
        kinds: readonly { readonly kind: string; readonly label: string }[];
        rows: readonly TimelineRow[];
        hasMore: boolean;
      }>("party.timeline", { client, limit }),
    [client, limit]
  );
  const { kinds = [], rows = [], hasMore = false } = load.data ?? {};
  return (
    <ContentCard title="Geçmiş">
      <PatternState
        isLoading={load.data === null}
        error={load.error}
        onRetry={load.reload}
        skeletonRows={3}
      >
        {rows.length === 0 ? (
          <p>Henüz kayıt yok.</p>
        ) : (
          <Timeline
            label="Geçmiş"
            events={rows.map((row) => ({
              id: `${row.kind}:${row.id}`,
              title: `${kinds.find(({ kind }) => kind === row.kind)?.label ?? ""}: ${row.title}`,
              time: formatDateTime(row.at),
              description: detailText(row),
              status: "done",
            }))}
          />
        )}
        {hasMore && (
          <Button
            type="button"
            variant={UIVariant.SECONDARY}
            onClick={() => setLimit((now) => now + (now < 200 ? 40 : 200))}
          >
            Daha eskileri göster
          </Button>
        )}
      </PatternState>
    </ContentCard>
  );
};

type Editing = {
  readonly record: "coverage" | "relation";
  readonly row: Row | null;
} | null;

/** Özet: what must be known, who pays, the card, the relatives and the policies. */
const SummaryTab = ({
  opened,
  onEdit,
  onVisit,
  onCustom,
  onConsents,
  onChanged,
}: {
  readonly opened: Opened;
  readonly onEdit: () => void;
  readonly onVisit: (appointment: string) => void;
  readonly onCustom: () => void;
  readonly onConsents: () => void;
  readonly onChanged: () => void;
}): ReactElement => {
  const { call, lower, profile, term } = useEngine();
  const open = useOpen();
  const [editing, setEditing] = useState<Editing>(null);
  const [removing, setRemoving] = useState<{
    readonly channel: string;
    readonly row: Row;
    readonly name: string;
  } | null>(null);
  const { client, contact, payer, relations, coverages, custom } = opened;
  const isAnimal = opened.kind === "animal";
  const next = opened.appointments?.[0];
  const value = (label: string, content: ReactNode, span: 4 | 6 | 12 = 4) => (
    <FormGridItem span={span}>
      <ReadOnlyValue label={label} value={content} />
    </FormGridItem>
  );
  const addButton = (record: "coverage" | "relation", label: string) => (
    <WriteButton
      type="button"
      variant={UIVariant.SECONDARY}
      onClick={() => setEditing({ record, row: null })}
    >
      {label}
    </WriteButton>
  );
  const removeButton = (channel: string, row: Row, name: string) => (
    <WriteButton
      type="button"
      variant={UIVariant.SECONDARY}
      size={UISize.XSMALL}
      onClick={(event) => {
        event.stopPropagation();
        setRemoving({ channel, row, name });
      }}
    >
      Sil
    </WriteButton>
  );
  return (
    <>
      {opened.consentMissing.length > 0 && (
        <Alert
          tone="warning"
          title={`Eksik: ${opened.consentMissing.join(", ")}`}
          action={
            <Button
              type="button"
              variant={UIVariant.SECONDARY}
              size={UISize.XSMALL}
              onClick={onConsents}
            >
              Rıza sekmesini aç
            </Button>
          }
        >
          {opened.hasNoticeText
            ? "Henüz bilgilendirilmedi ya da metin sonradan yenilendi."
            : "Kurumunuzun metni henüz yayınlanmamış."}
        </Alert>
      )}
      <ContentCard title="Güncel borç" testId="client-balance">
        <AccountState balance={balanceOf(opened.account)} />
        {payer !== null && (
          <ReadOnlyValue label="Borcu ödeyen" value={payer.name} />
        )}
      </ContentCard>
      <ContentCard
        title="Bilgiler"
        actions={
          <WriteButton
            type="button"
            variant={UIVariant.SECONDARY}
            onClick={onEdit}
          >
            Düzenle
          </WriteButton>
        }
      >
        <FormGrid>
          {isAnimal &&
            value(
              term("owner"),
              <Reference
                text={contact.name}
                onOpen={open("owner", contact.id)}
              />
            )}
          {value(
            "Telefon",
            contact.phone === null ? null : formatPhone(contact.phone)
          )}
          {!isAnimal && value("E-posta", client.email)}
          {!isAnimal && value("TC kimlik no", client.tax_number)}
          {value(
            "Doğum tarihi",
            client.birth_date === null ? null : formatDay(client.birth_date)
          )}
          {value(
            "Cinsiyet",
            labelOf(isAnimal ? ANIMAL_SEXES : SEXES, client.sex)
          )}
          {isAnimal && (
            <>
              {value("Tür", labelOf(ANIMAL_SPECIES, client.species ?? ""))}
              {value("Irk", client.breed)}
              {value("Kısırlık", labelOf(NEUTERED, client.neutered ?? ""))}
              {value("Renk", client.color)}
              {value("Mikroçip no", client.microchip)}
              {value("Pasaport no", client.passport_no)}
            </>
          )}
          {value(
            term("staff"),
            opened.primaryStaff === null ? null : (
              <Reference
                text={opened.primaryStaff}
                onOpen={open("employee", client.primary_staff)}
              />
            )
          )}
          {value(
            "Sıradaki randevu",
            next === undefined ? null : (
              <Reference
                text={`${whenText(next.startsAt)} · ${next.serviceName}`}
                onOpen={() => onVisit(next.id)}
              />
            )
          )}
          {value(
            term("control.next"),
            opened.nextControlOn == null
              ? null
              : formatDay(opened.nextControlOn)
          )}
          {(opened.noShows ?? 0) > 0 &&
            value("Gelmediği randevu", String(opened.noShows))}
          {value("Nereden geldi", client.source_channel)}
          {value(
            "Son geliş",
            client.last_visit === null ? null : formatDay(client.last_visit)
          )}
          {profile.hasGroups &&
            value(
              term("group.plural"),
              opened.groups.map(({ name }) => name).join(", ") || null
            )}
          {!isAnimal &&
            value(
              "Adres",
              [client.address, client.district, client.city]
                .filter(Boolean)
                .join(", ") || null,
              12
            )}
        </FormGrid>
      </ContentCard>
      {custom.fields.length > 0 && (
        <ContentCard
          title="Ek bilgiler"
          actions={
            <WriteButton
              type="button"
              variant={UIVariant.SECONDARY}
              onClick={onCustom}
            >
              Düzenle
            </WriteButton>
          }
        >
          <CustomFieldDetails
            fields={custom.fields}
            values={custom.values}
            isEmptyShown
          />
        </ContentCard>
      )}
      {!isAnimal && (
        <TableCard
          title={term("relation.plural")}
          toolbar={addButton("relation", `${term("relation")} ekle`)}
        >
          <RecordTable<RelationRow>
            record="party.relation"
            onChanged={onChanged}
            label={term("relation.plural")}
            rows={[...relations]}
            emptyMessage={`Henüz ${lower("relation")} yok.`}
            onRowActivate={(row) => setEditing({ record: "relation", row })}
            columns={[
              {
                key: "name",
                label: "Ad",
                isAlwaysVisible: true,
                render: (row) => row.name,
              },
              {
                key: "relation_kind",
                label: "Yakınlığı",
                render: (row) => labelOf(RELATION_KINDS, row.relation_kind),
              },
              {
                key: "phone",
                label: "Telefon",
                render: (row) =>
                  row.phone === null ? "–" : formatPhone(row.phone),
              },
              {
                key: "may",
                label: "Yetkisi",
                readOnly: "page",
                render: (row) =>
                  [
                    row.can_be_informed ? "Bilgi alır" : null,
                    row.can_consent ? "Rıza verir" : null,
                    row.is_payer ? "Öder" : null,
                  ]
                    .filter(Boolean)
                    .join(", ") || "–",
              },
              {
                key: "actions",
                srLabel: "İşlemler",
                isPrintHidden: true,
                render: (row) => removeButton("party.relation", row, row.name),
              },
            ]}
          />
        </TableCard>
      )}
      <TableCard
        title={term("coverage.plural")}
        toolbar={addButton("coverage", `${term("coverage")} ekle`)}
      >
        <RecordTable<CoverageRow>
          record="party.coverage"
          onChanged={onChanged}
          label={term("coverage.plural")}
          rows={[...coverages]}
          emptyMessage={`Henüz ${lower("coverage")} yok.`}
          onRowActivate={(row) => setEditing({ record: "coverage", row })}
          columns={[
            {
              key: "institution",
              label: term("institution"),
              isAlwaysVisible: true,
              render: (row) => (
                <Reference
                  text={row.institution_name}
                  onOpen={open("institution", row.institution)}
                />
              ),
            },
            {
              key: "policy_no",
              label: term("coverage.no"),
              render: (row) => row.policy_no ?? "–",
            },
            {
              key: "valid_to",
              label: "Bitiş",
              render: (row) =>
                row.valid_to === null ? "–" : formatDay(row.valid_to),
            },
            {
              key: "state",
              label: "Durum",
              render: (row) =>
                row.is_valid ? (
                  <StatusBadge tone="success">Geçerli</StatusBadge>
                ) : (
                  <StatusBadge tone="neutral">Geçerli değil</StatusBadge>
                ),
            },
            {
              key: "actions",
              srLabel: "İşlemler",
              isPrintHidden: true,
              render: (row) =>
                removeButton("party.coverage", row, row.institution_name),
            },
          ]}
        />
      </TableCard>
      <History client={client.id} />
      {editing !== null && (
        <ProgramRecordDialog
          record={editing.record}
          row={editing.row}
          {...(editing.row === null ? { initial: { client: client.id } } : {})}
          fields={
            editing.record === "relation"
              ? [
                  "name",
                  "phone",
                  "relation_kind",
                  "can_be_informed",
                  "can_consent",
                  "is_payer",
                  "is_primary",
                ]
              : ["institution", "policy_no", "valid_from", "valid_to", "note"]
          }
          title={`${term(editing.record)}${editing.row === null ? " ekle" : ""} · ${client.name}`}
          onClose={() => setEditing(null)}
          onSaved={onChanged}
        />
      )}
      {removing !== null && (
        <ConfirmDialog
          isOpen
          variant="destructive"
          title={`${removing.name} kaldırılsın mı?`}
          description="Yalnız bu dosyadan kalkar."
          confirmLabel="Kaldır"
          onClose={() => setRemoving(null)}
          onConfirm={() =>
            act(async () => {
              await call(`${removing.channel}:remove`, {
                id: removing.row.id,
                version: removing.row.version,
              });
              toast.success(`${removing.name} kaldırıldı.`);
              onChanged();
            })
          }
        />
      )}
    </>
  );
};

export type { Opened };
export { SummaryTab };
