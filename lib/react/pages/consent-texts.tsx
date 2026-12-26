import { formatDay } from "@handijitcom/app-kit";
import {
  ProgramRecordDialog,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  PatternState,
  ShellBar,
  TableCard,
  WriteButton,
} from "@handijitcom/app-kit/react";
import type { ConsentDraft } from "@handijitcom/engine-practice-management";
import { DataTable, UISize, UIVariant } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { closed } from "../cells";
import { act, LIST_LIMIT, useEngine } from "../kit";
import type { Page, Row } from "../kit";

type TextRow = Row & {
  readonly title: string;
  readonly notice_kind: string;
  readonly revision: number;
  readonly effective_on: string;
};

/** KVKK › Metinler: the wordings in force and the ready ones not yet published. */
const ConsentTexts = (): ReactElement => {
  const { call } = useEngine();
  const [dialog, setDialog] = useState<TextRow | ConsentDraft | "new" | null>(
    null
  );
  const load = useLoad(async () => {
    const [texts, { drafts }] = await Promise.all([
      call<Page<TextRow>>("consent.notice:list", { limit: LIST_LIMIT }),
      call<{ drafts: readonly ConsentDraft[] }>("consent.draft.list"),
    ]);
    return { texts: texts.rows, drafts };
  }, []);
  const open = (row: TextRow): Promise<void> =>
    act(async () =>
      setDialog(await call<TextRow>("consent.notice:get", row.id))
    );
  const close = (): void => setDialog(null);
  const { drafts = [], texts = [] } = load.data ?? {};
  const isPublished = (each: TextRow | ConsentDraft): each is TextRow =>
    "version" in each;
  return (
    <div className="hd-practice-stack">
      <ShellBar
        actions={
          <WriteButton
            type="button"
            isNew
            variant={UIVariant.PRIMARY}
            onClick={() => setDialog("new")}
          >
            Yeni metin
          </WriteButton>
        }
      />
      <PatternState
        isLoading={load.data === null}
        error={load.error}
        onRetry={load.reload}
        skeletonRows={3}
      >
        <div className="hd-practice-stack">
          {drafts.length > 0 && (
            <TableCard
              title="Hazır metinler"
              footer="Metni kendi işleyişinize göre tamamlayıp hukuk danışmanınıza gösterin; yayınlamadan kimseye verilmez."
            >
              <DataTable<ConsentDraft>
                label="Hazır metinler"
                rows={[...drafts]}
                getRowKey={(row) => row.code}
                onRowActivate={(row) => setDialog(row)}
                columns={closed("page", [
                  {
                    key: "title",
                    label: "Konu",
                    isAlwaysVisible: true,
                    render: (row) => row.title,
                  },
                  {
                    key: "actions",
                    srLabel: "İşlemler",
                    isPrintHidden: true,
                    render: (row) => (
                      <WriteButton
                        type="button"
                        variant={UIVariant.SECONDARY}
                        size={UISize.XSMALL}
                        onClick={(event) => {
                          event.stopPropagation();
                          setDialog(row);
                        }}
                      >
                        Tamamla ve yayınla
                      </WriteButton>
                    ),
                  },
                ])}
              />
            </TableCard>
          )}
          <TableCard
            title="Yayınlanan metinler"
            footer="Değişen metin yeni sürüm olur; eski sürümü alanlardan yeniden istenir."
          >
            <DataTable<TextRow>
              label="Yayınlanan metinler"
              rows={[...texts]}
              getRowKey={(row) => row.id}
              onRowActivate={open}
              emptyMessage="Yayınlanmış metin yok."
              columns={closed("page", [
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
                    row.notice_kind === "notice" ? "Aydınlatma" : "Açık rıza",
                },
                {
                  key: "revision",
                  label: "Sürüm",
                  isNumeric: true,
                  render: (row) => String(row.revision),
                },
                {
                  key: "since",
                  label: "Yürürlük",
                  render: (row) => formatDay(row.effective_on),
                },
              ])}
            />
          </TableCard>
        </div>
      </PatternState>
      {dialog !== null && (
        <ProgramRecordDialog
          record="consent_notice"
          row={dialog !== "new" && isPublished(dialog) ? dialog : null}
          fields={
            dialog !== "new" && isPublished(dialog)
              ? ["title", "text"]
              : ["title", "notice_kind", "text"]
          }
          {...(dialog !== "new" && !isPublished(dialog)
            ? {
                initial: {
                  code: dialog.code,
                  title: dialog.title,
                  notice_kind: dialog.kind,
                  text: dialog.text,
                },
              }
            : {})}
          title={dialog === "new" ? "Yeni metin" : dialog.title}
          description="{kurum}, {adres} ve {telefon} yazdırırken kendi bilgilerinizle dolar."
          submitLabel="Yayınla"
          onClose={close}
          onSaved={() => {
            close();
            load.reload();
          }}
        />
      )}
    </div>
  );
};

export { ConsentTexts };
