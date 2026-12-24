import { formatDateTime } from "@handijitcom/app-kit";
import { sayError, useLoad } from "@handijitcom/app-kit/program-react";
import {
  RecordPage,
  TableCard,
  useNavigation,
} from "@handijitcom/app-kit/react";
import {
  DISPOSAL_METHODS,
  DISPOSAL_SUBJECTS,
} from "@handijitcom/engine-practice-management";
import { Alert, DataTable, StatusBadge, toast } from "@handijitcom/ui";
import type { StatusTone } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useEffect, useRef } from "react";

import { closed } from "../cells";
import { useDocuments } from "../documents";
import { labelOf, useEngine } from "../kit";
import type { Route } from "../routes";

type Item = {
  readonly subject: string;
  readonly id: string;
  readonly method: string;
  readonly outcome: string | null;
};
type Run = {
  readonly id: string;
  readonly reason: "request" | "retention";
  readonly startedAt: string;
  readonly finishedAt: string | null;
  readonly items: readonly Item[];
};

const OUTCOMES: Readonly<
  Record<string, { readonly label: string; readonly tone: StatusTone }>
> = {
  done: { label: "İmha edildi", tone: "neutral" },
  blocked: { label: "Engellendi", tone: "danger" },
  already: { label: "Önceden imha edilmiş", tone: "neutral" },
  missing: { label: "Bulunamadı", tone: "neutral" },
};
/** The code of a run and of a destroyed record: the last of its id, never a name. */
const codeOf = (id: string): string => id.slice(-12).toUpperCase();
/** How often an unfinished run is read again. */
const WATCH_MS = 700;

/** İmha tutanağı: the run while it goes on, then its record; the files go when it is finished. */
const DisposalPage = ({ id }: { readonly id: string }): ReactElement => {
  const { call, print, profile } = useEngine();
  const documents = useDocuments();
  const navigation = useNavigation<Route>();
  const load = useLoad(() => call<Run>("retention.run.get", { id }), [id]);
  const run = load.data;
  const { reload } = load;
  const isFinished = run?.finishedAt != null;
  const purged = useRef(false);
  useEffect(() => {
    if (run === null || isFinished) return;
    const timer = setInterval(reload, WATCH_MS);
    return () => clearInterval(timer);
  }, [run, isFinished, reload]);
  // The rows are gone; the files they named are deleted now, not at the next start.
  useEffect(() => {
    if (!isFinished || purged.current) return;
    purged.current = true;
    documents.purge().catch((cause: unknown) => {
      toast.error(sayError(cause));
    });
  }, [isFinished, documents]);
  return (
    <RecordPage
      title={`İmha tutanağı ${codeOf(id)}`}
      {...(run === null
        ? {}
        : {
            status: isFinished
              ? ({ label: "Tamamlandı", tone: "success" } as const)
              : ({ label: "Sürüyor", tone: "info" } as const),
            meta: [
              run.reason === "request"
                ? "Kişinin isteği üzerine"
                : "Saklama süresi dolduğu için",
              formatDateTime(run.startedAt),
            ].join(" · "),
          })}
      back={{
        label: "KVKK",
        onClick: () =>
          navigation.navigate({ view: "privacy", tab: "disposals" }),
      }}
      actions={[
        {
          id: "print",
          label: "Yazdır",
          onSelect: () => void print({ output: "disposal-report", record: id }),
        },
      ]}
      isLoading={load.isLoading && run === null}
      error={load.error}
      onRetry={reload}
      testId="disposal"
      tabs={[
        {
          id: "items",
          label: "Kayıtlar",
          frame: "cards",
          content: (
            <>
              <Alert tone="info" variant="inline">
                Tutanakta ad yazmaz; kayıtlar koduyla anılır. Bu tarihten önce
                alınmış yedeklerde kopya durabilir; böyle bir yedek geri
                yüklenirse imha yinelenir.
              </Alert>
              <TableCard title="Kayıtlar">
                <DataTable<Item>
                  label="Kayıtlar"
                  rows={[...(run?.items ?? [])]}
                  getRowKey={(row) => row.id}
                  columns={closed("log", [
                    {
                      key: "code",
                      label: "Kayıt kodu",
                      isAlwaysVisible: true,
                      render: (row) => row.id.slice(-12),
                    },
                    {
                      key: "subject",
                      label: "Kayıt",
                      render: (row) =>
                        profile.text(
                          DISPOSAL_SUBJECTS.find(
                            ({ value }) => value === row.subject
                          )?.label ?? ""
                        ),
                    },
                    {
                      key: "method",
                      label: "Yöntem",
                      render: (row) => labelOf(DISPOSAL_METHODS, row.method),
                    },
                    {
                      key: "outcome",
                      label: "Sonuç",
                      render: (row) => {
                        const { label, tone } = OUTCOMES[row.outcome ?? ""] ?? {
                          label: "Bekliyor",
                          tone: "warning",
                        };
                        return <StatusBadge tone={tone}>{label}</StatusBadge>;
                      },
                    },
                  ])}
                />
              </TableCard>
            </>
          ),
        },
      ]}
    />
  );
};

export { codeOf, DisposalPage };
