import { formatDateTime, formatDay } from "@handijitcom/app-kit";
import {
  RecordListSettings,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  PatternState,
  TableCard,
  useNavigation,
  WriteButton,
} from "@handijitcom/app-kit/react";
import {
  DISPOSAL_METHODS,
  DISPOSAL_SUBJECTS,
  RETENTION_UNITS,
} from "@handijitcom/engine-practice-management";
import {
  Alert,
  Checkbox,
  ConfirmDialog,
  DataTable,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { act, labelOf, useEngine } from "../kit";
import type { Row } from "../kit";
import type { Route } from "../routes";
import { codeOf } from "./DisposalPage";

type Status = {
  readonly lastRunAt: string | null;
  readonly nextDueBy: string | null;
  readonly overdue: boolean;
  readonly dueCount: number;
  readonly unfinished: number;
  readonly hasRule: boolean;
};
/** A record whose period is over (`retention.due.list`). */
type Due = {
  readonly subject: string;
  readonly id: string;
  readonly name?: string;
  readonly file_no?: string | null;
  readonly client?: string | null;
  readonly dueOn: string;
};
type RunRow = {
  readonly id: string;
  readonly reason: "request" | "retention";
  readonly startedAt: string;
  readonly finishedAt: string | null;
  readonly counts: Readonly<Record<string, number>>;
};

/** Saklama ve imha: the practice's own periods, whose is over, and the destructions done. */
const RetentionSettings = (): ReactElement => {
  const { call, profile, term } = useEngine();
  const navigation = useNavigation<Route>();
  const [chosen, setChosen] = useState<readonly string[]>([]);
  const [isAsking, setAsking] = useState(false);
  const load = useLoad(async () => {
    const [status, due, runs] = await Promise.all([
      call<Status>("retention.status"),
      call<{ rows: readonly Due[]; hasMore: boolean }>("retention.due.list", {
        limit: 200,
      }),
      call<{ rows: readonly RunRow[] }>("retention.runs", { limit: 50 }),
    ]);
    return { status, due, runs: runs.rows };
  }, []);
  const due = load.data?.due.rows ?? [];
  const picked = due.filter(({ id }) => chosen.includes(id));
  const subjectOf = (subject: unknown): string =>
    profile.text(
      DISPOSAL_SUBJECTS.find(({ value }) => value === subject)?.label ?? ""
    );
  const unfinished = load.data?.status.unfinished ?? 0;
  return (
    <div className="hd-practice-stack">
      <Alert tone="info" variant="inline">
        Program hazır bir saklama süresi vermez. Süreyi ve dayanağını hukuk
        danışmanınıza sorup kendiniz yazın.
      </Alert>
      <ContentCard title={term("retentionRule.plural")}>
        <RecordListSettings<Row>
          record="retention_rule"
          label={term("retentionRule.plural")}
          addLabel={`${term("retentionRule")} ekle`}
          emptyMessage="Saklama kuralı yok; süresi dolan kayıt listelenmez."
          onChanged={load.reload}
          columns={[
            {
              key: "subject",
              label: "Kayıt",
              isAlwaysVisible: true,
              render: (row) => subjectOf(row["subject"]),
            },
            {
              key: "period",
              label: "Süre",
              render: (row) =>
                `${String(row["period"])} ${labelOf(RETENTION_UNITS, row["unit"]).toLocaleLowerCase("tr-TR")}`,
            },
            {
              key: "method",
              label: "Süre dolunca",
              render: (row) =>
                labelOf(DISPOSAL_METHODS, row["disposal_method"]),
            },
            {
              key: "basis",
              label: "Dayanağı",
              render: (row) => String(row["legal_basis"]),
            },
          ]}
        />
      </ContentCard>
      <PatternState
        isLoading={load.data === null}
        error={load.error}
        onRetry={load.reload}
        skeletonRows={3}
      >
        <div className="hd-practice-stack">
          {unfinished > 0 && (
            <Alert tone="warning" title="Yarım kalan imha var">
              <WriteButton
                type="button"
                variant={UIVariant.SECONDARY}
                onClick={() =>
                  void act(async () => {
                    await call("retention.resume");
                    load.reload();
                  })
                }
              >
                Kaldığı yerden sürdür
              </WriteButton>
            </Alert>
          )}
          <TableCard
            title="Süresi dolanlar"
            toolbar={
              <WriteButton
                type="button"
                variant={UIVariant.SECONDARY}
                disabled={picked.length === 0}
                onClick={() => setAsking(true)}
              >
                Seçilenleri imha et
              </WriteButton>
            }
            footer={
              load.data?.status.nextDueBy == null
                ? "Süre son gelişten, hiç gelmediyse dosyanın açıldığı günden işler."
                : `Sıradaki dönemsel imha en geç ${formatDay(load.data.status.nextDueBy)} günü yapılır.`
            }
          >
            <DataTable<Due>
              label="Süresi dolanlar"
              rows={[...due]}
              getRowKey={(row) => row.id}
              emptyMessage="Süresi dolan kayıt yok."
              columns={[
                {
                  key: "name",
                  label: "Ad",
                  isAlwaysVisible: true,
                  render: (row) => (
                    <Checkbox
                      label={row.name ?? codeOf(row.id)}
                      checked={chosen.includes(row.id)}
                      onChange={(event) =>
                        setChosen(
                          event.target.checked
                            ? [...chosen, row.id]
                            : chosen.filter((each) => each !== row.id)
                        )
                      }
                    />
                  ),
                },
                {
                  key: "subject",
                  label: "Kayıt",
                  render: (row) => subjectOf(row.subject),
                },
                {
                  key: "due",
                  label: "Süresi doldu",
                  render: (row) => formatDay(row.dueOn),
                },
              ]}
            />
          </TableCard>
          <TableCard title="İmha tutanakları">
            <DataTable<RunRow>
              label="İmha tutanakları"
              rows={[...(load.data?.runs ?? [])]}
              getRowKey={(row) => row.id}
              emptyMessage="Henüz imha yapılmadı."
              onRowActivate={(row) =>
                navigation.navigate({ view: "disposal", id: row.id })
              }
              columns={[
                {
                  key: "code",
                  label: "Tutanak",
                  isAlwaysVisible: true,
                  render: (row) => codeOf(row.id),
                },
                {
                  key: "at",
                  label: "Tarih",
                  render: (row) => formatDateTime(row.startedAt),
                },
                {
                  key: "reason",
                  label: "Neden",
                  render: (row) =>
                    row.reason === "request" ? "Kişinin isteği" : "Süre doldu",
                },
                {
                  key: "count",
                  label: "İmha edilen",
                  isNumeric: true,
                  render: (row) => String(row.counts["done"] ?? 0),
                },
              ]}
            />
          </TableCard>
        </div>
      </PatternState>
      {isAsking && (
        <ConfirmDialog
          isOpen
          variant="destructive"
          title={`${String(picked.length)} kayıt imha edilsin mi?`}
          description="Geri alınmaz. Borç ya da ödemesi olan kayıt silinmez; adı ve kişisel bilgileri kaldırılır, rakamlar kalır."
          confirmLabel="İmha et"
          onClose={() => setAsking(false)}
          onConfirm={() =>
            act(async () => {
              const { run } = await call<{ run: string }>("retention.dispose", {
                items: picked.map(({ subject, id }) => ({ subject, id })),
                reason: "retention",
              });
              navigation.navigate({ view: "disposal", id: run });
            })
          }
        />
      )}
    </div>
  );
};

export { RetentionSettings };
