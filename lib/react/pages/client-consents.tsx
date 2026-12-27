import { formatDateTime, formatDay } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
import {
  PatternState,
  TableCard,
  useNavigation,
  WriteButton,
} from "@handijitcom/app-kit/react";
import {
  CONSENT_CHANNELS,
  CONSENT_STATES,
} from "@handijitcom/engine-practice-management";
import {
  Alert,
  Button,
  DataTable,
  StatusBadge,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { StatusTone } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { closed } from "../cells";
import {
  ConsentDialog,
  PrintTextDialog,
  WithdrawDialog,
} from "../dialogs/consent";
import type { ConsentState, Topic } from "../dialogs/consent";
import { labelOf, LIST_LIMIT, useEngine } from "../kit";
import type { Named, Page, Row } from "../kit";
import type { Route } from "../routes";

type Decision = Row & {
  readonly topic: string;
  readonly notice: string;
  readonly state: string;
  readonly given_channel: string;
  readonly given_on: string;
  readonly given_by_name: string | null;
  readonly revision: number;
};
type Act = {
  readonly kind: "print" | "record" | "withdraw";
  readonly topic: Topic;
};

const TONES: Readonly<Record<string, StatusTone>> = {
  acknowledged: "success",
  given: "success",
  refused: "neutral",
  withdrawn: "neutral",
  lapsed: "warning",
};

/** Where a topic stands with this person, in words (ux/practice-management.md section 2). */
const badgeOf = ({
  isCurrent,
  isRequired,
  isValid,
  latest,
}: Topic): { readonly label: string; readonly tone: StatusTone } => {
  if (latest === null)
    return isRequired
      ? { label: "Eksik", tone: "warning" }
      : { label: "Sorulmadı", tone: "neutral" };
  if (isValid && !isCurrent)
    return { label: "Metin yenilendi", tone: "warning" };
  return {
    label: labelOf(CONSENT_STATES, latest.decision),
    tone: TONES[latest.decision] ?? "neutral",
  };
};

/** Rıza: what was told, each consent apart, and every decision ever taken. */
const ConsentsTab = ({
  client,
  isAnimal,
  onChanged,
}: {
  readonly client: Named;
  readonly isAnimal: boolean;
  readonly onChanged: () => void;
}): ReactElement => {
  const { call, lower, print } = useEngine();
  const navigation = useNavigation<Route>();
  const [doing, setDoing] = useState<Act | null>(null);
  const load = useLoad(
    () => call<ConsentState>("consent.state", { client: client.id }),
    [client.id]
  );
  const decisions = useLoad(
    () =>
      call<Page<Decision>>("consent.record:list", {
        filters: { client: [client.id] },
        limit: LIST_LIMIT,
      }),
    [client.id]
  );
  const state = load.data;
  const kindOf = (notice: string): Topic["kind"] =>
    state?.topics.find((topic) => topic.notice === notice)?.kind ?? "consent";
  const button = (kind: Act["kind"], topic: Topic, label: string) => (
    <WriteButton
      type="button"
      isWrite={kind !== "print"}
      reads={[load]}
      variant={UIVariant.SECONDARY}
      size={UISize.XSMALL}
      onClick={() => setDoing({ kind, topic })}
    >
      {label}
    </WriteButton>
  );
  return (
    <>
      {state?.mustBeRepresented === true && (
        <Alert tone="info" title="Adına bir yakını cevap verir">
          {state.representatives.length === 0
            ? "Çocuk ya da kısıtlı; rıza verebilen yakını henüz yazılmamış. Özet sekmesinden ekleyin."
            : `Rıza verebilen: ${state.representatives.map(({ name }) => name).join(", ")}.`}
        </Alert>
      )}
      {isAnimal && (
        <Alert tone="info" variant="inline">
          Buradaki kararlar {lower("owner.gen")} kararlarıdır ve bütün{" "}
          {lower("animal.plural")} için geçerlidir.
        </Alert>
      )}
      <TableCard
        title="Metinler"
        toolbar={
          <Button
            type="button"
            variant={UIVariant.SECONDARY}
            onClick={() =>
              navigation.navigate({ view: "procedure", id: client.id })
            }
          >
            İşlem rıza formu
          </Button>
        }
        footer="Aydınlatma ile her açık rıza ayrı kâğıttır ve ayrı imzalanır."
      >
        <PatternState
          isLoading={state === null}
          error={load.error}
          onRetry={load.reload}
          skeletonRows={3}
          isEmpty={state?.topics.length === 0}
          empty={{
            title: "Yayınlanmış metin yok.",
            description:
              "KVKK › Metinler sekmesinde hazır metinleri tamamlayıp yayınlayın.",
            action: (
              <Button
                type="button"
                variant={UIVariant.SECONDARY}
                onClick={() =>
                  navigation.navigate({ view: "privacy", tab: "texts" })
                }
              >
                Metinleri aç
              </Button>
            ),
          }}
        >
          <DataTable<Topic>
            label="Metinler"
            rows={[...(state?.topics ?? [])]}
            getRowKey={(row) => row.notice}
            columns={closed("computed", [
              {
                key: "title",
                label: "Konu",
                isAlwaysVisible: true,
                render: (row) => row.title,
              },
              {
                key: "kind",
                label: "Tür",
                render: (row) =>
                  row.kind === "notice" ? "Aydınlatma" : "Açık rıza",
              },
              {
                key: "state",
                label: "Durum",
                render: (row) => {
                  const { label, tone } = badgeOf(row);
                  return <StatusBadge tone={tone}>{label}</StatusBadge>;
                },
              },
              {
                key: "on",
                label: "Tarih",
                render: (row) =>
                  row.latest === null
                    ? "–"
                    : formatDateTime(row.latest.decidedAt),
              },
              {
                key: "actions",
                srLabel: "İşlemler",
                isPrintHidden: true,
                render: (row) => (
                  <span className="hd-practice-actions">
                    {button("print", row, "Yazdır")}
                    {button(
                      "record",
                      row,
                      row.kind === "notice" ? "Bilgilendirildi" : "Kararı yaz"
                    )}
                    {row.kind === "consent" &&
                      row.isValid &&
                      button("withdraw", row, "Geri çek")}
                  </span>
                ),
              },
            ])}
          />
        </PatternState>
      </TableCard>
      <TableCard
        title="Kararlar"
        footer="Kararlar değişmez ve silinmez; imzalanan metin o günkü sürümüyle yeniden basılır."
      >
        <DataTable<Decision>
          label="Kararlar"
          rows={[...(decisions.data?.rows ?? [])]}
          getRowKey={(row) => row.id}
          isLoading={decisions.isLoading}
          error={decisions.error}
          emptyMessage="Henüz karar yok."
          columns={closed("log", [
            {
              key: "on",
              label: "Tarih",
              isAlwaysVisible: true,
              render: (row) => formatDay(row.given_on),
            },
            { key: "topic", label: "Konu", render: (row) => row.topic },
            {
              key: "state",
              label: "Karar",
              render: (row) => (
                <StatusBadge tone={TONES[row.state] ?? "neutral"}>
                  {labelOf(CONSENT_STATES, row.state)}
                </StatusBadge>
              ),
            },
            {
              key: "how",
              label: "Nasıl",
              render: (row) => labelOf(CONSENT_CHANNELS, row.given_channel),
            },
            {
              key: "by",
              label: "Veren",
              render: (row) => row.given_by_name ?? "Kendisi",
            },
            {
              key: "revision",
              label: "Sürüm",
              isNumeric: true,
              render: (row) => row.revision,
            },
            {
              key: "print",
              srLabel: "Yazdır",
              isPrintHidden: true,
              render: (row) =>
                ["withdrawn", "lapsed"].includes(row.state) ? null : (
                  <WriteButton
                    isWrite={false}
                    type="button"
                    variant={UIVariant.SECONDARY}
                    size={UISize.XSMALL}
                    onClick={() =>
                      print({
                        output: kindOf(row.notice),
                        record: client.id,
                        params: { record: row.id },
                      })
                    }
                  >
                    Yazdır
                  </WriteButton>
                ),
            },
          ])}
        />
      </TableCard>
      {doing === null || state === null ? null : doing.kind === "print" ? (
        <PrintTextDialog
          client={client}
          topic={doing.topic}
          state={state}
          onClose={() => setDoing(null)}
        />
      ) : doing.kind === "withdraw" ? (
        <WithdrawDialog
          client={client}
          topic={doing.topic}
          state={state}
          onClose={() => setDoing(null)}
          onSaved={onChanged}
        />
      ) : (
        <ConsentDialog
          client={client}
          topic={doing.topic}
          state={state}
          onClose={() => setDoing(null)}
          onSaved={onChanged}
        />
      )}
    </>
  );
};

export { ConsentsTab };
