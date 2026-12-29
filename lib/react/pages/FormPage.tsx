import { formatDateTime } from "@handijitcom/app-kit";
import { ReasonDialog, useLoad } from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  RecordPage,
  useNavigation,
  WriteButton,
  LeaveQuestion,
  useTabTitle,
} from "@handijitcom/app-kit/react";
import type { ResponseDetail } from "@handijitcom/domain-dynamic-form";
import {
  AnswerComparison,
  FormAnswers,
  FormFill,
  useFormFill,
} from "@handijitcom/domain-dynamic-form/react";
import type { PastResponse } from "@handijitcom/domain-dynamic-form/react";
import {
  Alert,
  ConfirmDialog,
  toast,
  TotalsList,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { ANSWER_PORTS, fillPorts } from "../form-ports";
import { act, useEngine, useSave } from "../kit";
import type { Named, Row } from "../kit";
import type { Route } from "../routes";
import { scoreText } from "../score";
import type { Score } from "../score";

type Opened = {
  readonly response: ResponseDetail;
  readonly scores: readonly Score[];
};
/** How many earlier ones are read beside it. */
const COMPARED = 3;

/** The fields being filled: a half-filled form is kept as it is, a completed one is whole. */
const Filling = ({
  client,
  response,
  previous,
  onSaved,
}: {
  readonly client: Named;
  readonly response: ResponseDetail;
  readonly previous: PastResponse | null;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const form = useFormFill({
    fields: response.revision.fields,
    answers: response.answers,
    previous,
  });
  const save = useSave();
  const [doing, setDoing] = useState<"complete" | "draft">("draft");
  const keep = async (isComplete: boolean): Promise<void> => {
    const values = form.check({ isComplete });
    if (values === null) return;
    setDoing(isComplete ? "complete" : "draft");
    const isDone = await save.run(async () => {
      const { version } = await call<{ version: number }>(
        "forms.response.answer",
        { id: response.id, version: response.version, values }
      );
      if (isComplete)
        await call("forms.response.complete", { id: response.id, version });
    });
    if (!isDone) return;
    toast.success(isComplete ? "Form tamamlandı." : "Form yarım kaydedildi.");
    onSaved();
  };
  return (
    <ContentCard testId="form-fill">
      <LeaveQuestion isDirty={form.isDirty} />
      <FormFill
        form={form}
        ports={fillPorts(client.id, client.name)}
        isDisabled={save.isSaving}
      />
      {save.error !== null && <Alert tone="danger">{save.error}</Alert>}
      <span className="hd-practice-actions hd-practice-actions--end">
        <WriteButton
          type="button"
          variant={UIVariant.SECONDARY}
          isLoading={save.isSaving && doing === "draft"}
          onClick={() => keep(false)}
        >
          Yarım kaydet
        </WriteButton>
        <WriteButton
          type="button"
          isLoading={save.isSaving && doing === "complete"}
          onClick={() => keep(true)}
        >
          Tamamla
        </WriteButton>
      </span>
    </ContentCard>
  );
};

/** Form: filled in on its own page, then read, scored and put beside the earlier ones. */
const FormPage = ({
  id,
  tab = "answers",
}: {
  readonly id: string;
  readonly tab?: string;
}): ReactElement => {
  const { call, print } = useEngine();
  const navigation = useNavigation<Route>();
  const [dialog, setDialog] = useState<"remove" | "reopen" | null>(null);
  const load = useLoad(async () => {
    const opened = await call<Opened>("forms.response.get", { id });
    const { templateId, target } = opened.response;
    const file = target?.id ?? "";
    const [client, past] = await Promise.all([
      call<Row & Named>("party.dossier:get", file),
      call<readonly PastResponse[]>("forms.response.previous", {
        template: templateId,
        target: file,
        limit: COMPARED + 1,
      }),
    ]);
    return {
      ...opened,
      client: { id: client.id, name: client.name },
      past: past.filter((each) => each.id !== id).slice(0, COMPARED),
    };
  }, [id]);
  const data = load.data;
  const response = data?.response ?? null;
  const isCompleted = response !== null && response.completedAt !== null;
  const above: Route =
    data === null
      ? { view: "clients" }
      : { view: "client", id: data.client.id, tab: "forms" };
  const back = (): void => navigation.navigate(above);
  useTabTitle(
    data === null ? null : `${data.client.name} · ${data.response.templateName}`
  );
  return (
    <>
      <RecordPage
        title={response?.templateName ?? "Form"}
        {...(data === null || response === null
          ? {}
          : {
              status: isCompleted
                ? ({ label: "Tamamlandı", tone: "success" } as const)
                : ({ label: "Yarım", tone: "warning" } as const),
              meta: `${data.client.name} · ${formatDateTime(response.filledAt)} · Sürüm ${String(response.revisionNo)}`,
            })}
        back={{ label: data?.client.name ?? "Dosya", onClick: back }}
        actions={[
          {
            id: "print",
            label: "Yazdır",
            onSelect: () => print({ output: "form", record: id }),
          },
          isCompleted
            ? {
                id: "reopen",
                label: "Yeniden aç",
                isWrite: true,
                onSelect: () => setDialog("reopen"),
              }
            : {
                id: "remove",
                label: "Formu sil",
                isDanger: true,
                onSelect: () => setDialog("remove"),
              },
        ]}
        isLoading={load.isLoading && data === null}
        error={load.error}
        onRetry={load.reload}
        activeTabId={tab}
        onTabChange={(to) => navigation.replace({ view: "form", id, tab: to })}
        testId="form"
        tabs={[
          {
            id: "answers",
            label: "Yanıtlar",
            frame: "cards",
            content:
              data === null || response === null ? null : (
                <>
                  {!isCompleted ? (
                    <Filling
                      key={response.version}
                      client={data.client}
                      response={response}
                      previous={data.past[0] ?? null}
                      onSaved={load.reload}
                    />
                  ) : (
                    <ContentCard>
                      <FormAnswers
                        fields={response.revision.fields}
                        answers={response.answers}
                        ports={ANSWER_PORTS}
                      />
                    </ContentCard>
                  )}
                  {data.scores.length > 0 && (
                    <ContentCard title="Puanlar">
                      <TotalsList
                        items={data.scores.map((score) => ({
                          term: score.name,
                          description: scoreText(score),
                        }))}
                      />
                    </ContentCard>
                  )}
                </>
              ),
          },
          {
            id: "compare",
            label: "Öncekilerle karşılaştır",
            frame: "cards",
            content:
              data === null || response === null ? null : (
                <ContentCard>
                  {data.past.length === 0 ? (
                    <p>Bu formun daha önce doldurulmuşu yok.</p>
                  ) : (
                    <AnswerComparison
                      responses={[
                        {
                          id: response.id,
                          filledAt: response.filledAt,
                          fields: response.revision.fields,
                          answers: response.answers,
                        },
                        ...data.past,
                      ]}
                      ports={ANSWER_PORTS}
                    />
                  )}
                </ContentCard>
              ),
          },
        ]}
      />
      {response === null || dialog === null ? null : dialog === "reopen" ? (
        <ReasonDialog
          title="Formu yeniden aç"
          description="Yanıtlar düzeltilir; önceki hâli ve nedeni geçmişte kalır."
          submitLabel="Yeniden aç"
          onClose={() => setDialog(null)}
          onSubmit={async (reason) => {
            await call("forms.response.reopen", {
              id,
              version: response.version,
              reason,
            });
            setDialog(null);
            load.reload();
          }}
        />
      ) : (
        <ConfirmDialog
          isOpen
          variant="destructive"
          title={`${response.templateName} silinsin mi?`}
          description="Yarım kalan yanıtlar da silinir."
          confirmLabel="Sil"
          onClose={() => setDialog(null)}
          onConfirm={() =>
            act(async () => {
              await call("forms.response.remove", {
                id,
                version: response.version,
              });
              toast.success("Form silindi.");
              navigation.replace(above);
            })
          }
        />
      )}
    </>
  );
};

export { FormPage };
