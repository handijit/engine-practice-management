import { formatDay } from "@handijitcom/app-kit";
import {
  ProgramRecordDialog,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  RecordPage,
  TableCard,
  useNavigation,
  WriteButton,
  WriteFormDialog,
} from "@handijitcom/app-kit/react";
import type { Field as Question } from "@handijitcom/domain-dynamic-form";
import { FORM_KINDS } from "@handijitcom/engine-practice-management";
import {
  Alert,
  Checkbox,
  ConfirmDialog,
  DataTable,
  Field,
  FormGrid,
  FormGridItem,
  Input,
  Select,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { codeOf, QUESTION_KINDS, QuestionDialog } from "../dialogs/question";
import { act, labelOf, useEngine, unfilled, useSave } from "../kit";
import type { Named, Row } from "../kit";
import type { Route } from "../routes";

type TemplateRow = Row &
  Named & {
    readonly kind: string;
    readonly revision_no: number | null;
    readonly effective_from: string | null;
  };
type Score = { readonly name: string; readonly formula: string };
type Profile = {
  readonly version: number | null;
  readonly requiredAtClose: boolean;
  readonly scores: readonly Score[];
};
type Draft = {
  readonly version: number;
  readonly fields: readonly Question[];
};
type Dialog =
  | { readonly kind: "publish" | "remove" | "rename" }
  | { readonly kind: "question"; readonly question: Question | null }
  | { readonly kind: "drop"; readonly question: Question }
  | { readonly kind: "score"; readonly index: number | null };

/** The questions a formula can read: those with one plain answer. */
const COUNTED = ["choice", "measurement", "number", "scale", "yes_no"];

/** Form şablonu: its questions as a draft, published as a version, and what is counted of it. */
const TemplatePage = ({ id }: { readonly id: string }): ReactElement => {
  const { call, print } = useEngine();
  const navigation = useNavigation<Route>();
  const [tab, setTab] = useState("questions");
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const load = useLoad(async () => {
    const [template, draft, profile] = await Promise.all([
      call<TemplateRow>("forms.template:get", id),
      call<Draft>("forms.template.fields.get", { id }),
      call<Profile>("forms.profile.get", { template: id }),
    ]);
    return { template, draft, profile };
  }, [id]);
  const data = load.data;
  const template = data?.template ?? null;
  const questions = data?.draft.fields ?? [];
  const close = (): void => setDialog(null);
  const changed = (): void => {
    close();
    load.reload();
  };
  const saveQuestions = (
    fields: readonly Readonly<Record<string, unknown>>[]
  ): Promise<unknown> =>
    call("forms.template.fields.save", {
      id,
      version: data?.draft.version,
      fields,
    });
  const saveProfile = (patch: Partial<Profile>): Promise<unknown> =>
    call("forms.profile.save", {
      template: id,
      version: data?.profile.version ?? null,
      requiredAtClose: data?.profile.requiredAtClose ?? false,
      scores: data?.profile.scores ?? [],
      ...patch,
    });
  const move = (index: number, by: -1 | 1): void =>
    void act(async () => {
      const next = [...questions];
      const [moved] = next.splice(index, 1) as [Question];
      next.splice(index + by, 0, moved);
      await saveQuestions(next);
      changed();
    });
  const small = (label: string, onClick: () => void, isDisabled = false) => (
    <WriteButton
      variant={UIVariant.SECONDARY}
      size={UISize.XSMALL}
      disabled={isDisabled}
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
    >
      {label}
    </WriteButton>
  );
  return (
    <>
      <RecordPage
        title={template?.name ?? "Form şablonu"}
        {...(template === null
          ? {}
          : {
              status:
                template.revision_no === null
                  ? ({ label: "Taslak", tone: "warning" } as const)
                  : ({
                      label: `Sürüm ${String(template.revision_no)}`,
                      tone: "success",
                    } as const),
              meta: [
                labelOf(FORM_KINDS, template.kind),
                template.effective_from === null
                  ? null
                  : `${formatDay(template.effective_from)} tarihinden beri`,
              ]
                .filter(Boolean)
                .join(" · "),
            })}
        back={{
          label: "Formlar ve ölçümler",
          onClick: () =>
            navigation.navigate({ view: "settings", section: "forms" }),
        }}
        nextStep={{
          label: "Yayınla",
          isWrite: true,
          onClick: () => setDialog({ kind: "publish" }),
        }}
        actions={[
          ...(template?.revision_no == null
            ? []
            : [
                {
                  id: "print",
                  label: "Boş formu yazdır",
                  onSelect: () => void print({ output: "form", record: id }),
                },
              ]),
          {
            id: "rename",
            label: "Adını ve türünü düzenle",
            isWrite: true,
            onSelect: () => setDialog({ kind: "rename" }),
          },
          {
            id: "remove",
            label: "Şablonu sil",
            isDanger: true,
            onSelect: () => setDialog({ kind: "remove" }),
          },
        ]}
        isLoading={load.isLoading && data === null}
        error={load.error}
        onRetry={load.reload}
        activeTabId={tab}
        onTabChange={setTab}
        testId="form-template"
        tabs={[
          {
            id: "questions",
            label: "Sorular",
            count: questions.length,
            frame: "cards",
            content: (
              <TableCard
                toolbar={
                  <WriteButton
                    variant={UIVariant.SECONDARY}
                    onClick={() =>
                      setDialog({ kind: "question", question: null })
                    }
                  >
                    Soru ekle
                  </WriteButton>
                }
                footer="Değişiklik yayınlayınca geçerli olur; önceden doldurulan formlar kendi sürümünde kalır."
              >
                <DataTable<Question>
                  label="Sorular"
                  rows={[...questions]}
                  getRowKey={(row) => row.code}
                  onRowActivate={(row) =>
                    setDialog({ kind: "question", question: row })
                  }
                  columns={[
                    {
                      key: "label",
                      label: "Soru",
                      isAlwaysVisible: true,
                      render: (row) =>
                        row.required ? `${row.label} (zorunlu)` : row.label,
                    },
                    {
                      key: "kind",
                      label: "Yanıt türü",
                      render: (row) => labelOf(QUESTION_KINDS, row.kind),
                    },
                    {
                      key: "section",
                      label: "Bölüm",
                      render: (row) => row.section || "–",
                    },
                    {
                      key: "actions",
                      srLabel: "İşlemler",
                      isPrintHidden: true,
                      render: (row, index) => (
                        <span className="hd-practice-actions">
                          {small("Yukarı", () => move(index, -1), index === 0)}
                          {small(
                            "Aşağı",
                            () => move(index, 1),
                            index === questions.length - 1
                          )}
                          {small(
                            "Çıkar",
                            () => setDialog({ kind: "drop", question: row }),
                            questions.length === 1
                          )}
                        </span>
                      ),
                    },
                  ]}
                />
              </TableCard>
            ),
          },
          {
            id: "scores",
            label: "Puanlar",
            frame: "cards",
            content: (
              <>
                <ContentCard>
                  <Checkbox
                    label="Görüşme bu form doldurulmadan kapanmasın"
                    checked={data?.profile.requiredAtClose ?? false}
                    onChange={(event) => {
                      const requiredAtClose = event.target.checked;
                      void act(async () => {
                        await saveProfile({ requiredAtClose });
                        load.reload();
                      });
                    }}
                  />
                </ContentCard>
                <TableCard
                  title="Puanlar"
                  toolbar={
                    <WriteButton
                      variant={UIVariant.SECONDARY}
                      onClick={() => setDialog({ kind: "score", index: null })}
                    >
                      Puan ekle
                    </WriteButton>
                  }
                  footer="Program puanın yorumunu yazmaz; değerlendirme uzmanındır."
                >
                  <DataTable<Score>
                    label="Puanlar"
                    rows={[...(data?.profile.scores ?? [])]}
                    getRowKey={(row) => row.name}
                    emptyMessage="Bu formda hesaplanan puan yok."
                    onRowActivate={(row) =>
                      setDialog({
                        kind: "score",
                        index: data?.profile.scores.indexOf(row) ?? null,
                      })
                    }
                    columns={[
                      {
                        key: "name",
                        label: "Ad",
                        isAlwaysVisible: true,
                        render: (row) => row.name,
                      },
                      {
                        key: "formula",
                        label: "Formül",
                        render: (row) => row.formula,
                      },
                      {
                        key: "actions",
                        srLabel: "İşlemler",
                        isPrintHidden: true,
                        render: (row) =>
                          small(
                            "Çıkar",
                            () =>
                              void act(async () => {
                                await saveProfile({
                                  scores: data?.profile.scores.filter(
                                    (each) => each !== row
                                  ) as Score[],
                                });
                                load.reload();
                              })
                          ),
                      },
                    ]}
                  />
                </TableCard>
              </>
            ),
          },
        ]}
      />
      {data === null || dialog === null ? null : dialog.kind === "question" ? (
        <QuestionDialog
          question={dialog.question}
          taken={questions.map(({ code }) => code)}
          onClose={close}
          onSave={async (question) => {
            await saveQuestions(
              dialog.question === null
                ? [...questions, question]
                : questions.map((each) =>
                    each.code === dialog.question?.code ? question : each
                  )
            );
            changed();
          }}
        />
      ) : dialog.kind === "score" ? (
        <ScoreDialog
          score={
            dialog.index === null
              ? null
              : (data.profile.scores[dialog.index] ?? null)
          }
          questions={questions.filter(({ kind }) => COUNTED.includes(kind))}
          onClose={close}
          onSave={async (score) => {
            await saveProfile({
              scores:
                dialog.index === null
                  ? [...data.profile.scores, score]
                  : data.profile.scores.map((each, index) =>
                      index === dialog.index ? score : each
                    ),
            });
            changed();
          }}
        />
      ) : dialog.kind === "rename" ? (
        <ProgramRecordDialog
          record="form_template"
          row={data.template}
          fields={["name", "kind", "discipline"]}
          title={data.template.name}
          onClose={close}
          onSaved={changed}
        />
      ) : dialog.kind === "publish" ? (
        <ConfirmDialog
          isOpen
          variant="neutral"
          title={`${data.template.name} yayınlansın mı?`}
          description="Bundan sonra doldurulan formlar bu sorularla açılır; eskiler olduğu gibi kalır."
          confirmLabel="Yayınla"
          onClose={close}
          onConfirm={() =>
            act(async () => {
              await call("forms.template.publish", {
                id,
                version: data.draft.version,
              });
              toast.success("Form yayınlandı.");
              changed();
            })
          }
        />
      ) : dialog.kind === "drop" ? (
        <ConfirmDialog
          isOpen
          variant="destructive"
          title={`“${dialog.question.label}” çıkarılsın mı?`}
          description="Önceden doldurulan formlarda yanıtı kalır."
          confirmLabel="Çıkar"
          onClose={close}
          onConfirm={() =>
            act(async () => {
              await saveQuestions(
                questions.filter(({ code }) => code !== dialog.question.code)
              );
              changed();
            })
          }
        />
      ) : (
        <ConfirmDialog
          isOpen
          variant="destructive"
          title={`${data.template.name} silinsin mi?`}
          description="Doldurulmuş formlar dosyalarda kalır; yenisi doldurulamaz."
          confirmLabel="Sil"
          onClose={close}
          onConfirm={() =>
            act(async () => {
              await call("forms.template:remove", {
                id,
                version: data.template.version,
              });
              toast.success(`${data.template.name} silindi.`);
              navigation.navigate({ view: "settings", section: "forms" });
            })
          }
        />
      )}
    </>
  );
};

/** Puan: its name and the formula over the questions' codes, which stand under the box. */
const ScoreDialog = ({
  score,
  questions,
  onSave,
  onClose,
}: {
  readonly score: Score | null;
  readonly questions: readonly Question[];
  readonly onSave: (score: Score) => Promise<void>;
  readonly onClose: () => void;
}): ReactElement => {
  const [name, setName] = useState(score?.name ?? "");
  const [formula, setFormula] = useState(score?.formula ?? "");
  const save = useSave(["name", "formula"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={score?.name ?? "Puan ekle"}
      submitLabel="Kaydet"
      isSubmitting={save.isSaving}
      isDirty={
        name !== (score?.name ?? "") || formula !== (score?.formula ?? "")
      }
      error={save.error}
      onSubmit={async () => {
        await save.run(
          () => onSave({ name: name.trim(), formula: formula.trim() }),
          [...unfilled("name", name), ...unfilled("formula", formula)]
        );
      }}
      size="standard"
      testId="score-dialog"
    >
      <FormGrid>
        <FormGridItem span={6}>
          <Field label="Puanın adı" isRequired error={save.fieldError("name")}>
            {(props) => (
              <Input
                {...props}
                maxLength={80}
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={12}>
          <Field
            label="Formül"
            isRequired
            error={save.fieldError("formula")}
            hint="Soruları kodlarıyla yazın: uyku + istah. “Evet” 1, “Hayır” 0 sayılır."
          >
            {(props) => (
              <Input
                {...props}
                maxLength={2000}
                value={formula}
                onChange={(event) => setFormula(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={12}>
          <Alert tone="info" title="Soruların kodları" variant="inline">
            {questions.length === 0
              ? "Bu formda sayılabilen soru yok."
              : questions
                  .map(({ code, label }) => `${label}: ${code}`)
                  .join(" · ")}
          </Alert>
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Yeni şablon: its name, what it is for and its first question; the rest is added on its page. */
const NewTemplateDialog = ({
  onClose,
}: {
  readonly onClose: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<string>(FORM_KINDS[0].value);
  const [first, setFirst] = useState("");
  const save = useSave(["name", "code", "first"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Form şablonu ekle"
      submitLabel="Şablonu aç"
      isSubmitting={save.isSaving}
      isDirty={name !== "" || first !== ""}
      error={save.error}
      onSubmit={async () => {
        await save.run(async () => {
          const { id } = await call<{ id: string }>(
            "forms.template.fields.save",
            {
              code: codeOf(name, []),
              name: name.trim(),
              kind,
              fields: [
                {
                  kind: "text",
                  code: codeOf(first, []),
                  label: first.trim(),
                  multiline: true,
                },
              ],
            }
          );
          navigation.navigate({ view: "form-template", id });
        }, [...unfilled("name", name), ...unfilled("first", first)]);
      }}
      size="compact"
      testId="new-template-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <Field
            label="Formun adı"
            isRequired
            error={save.fieldError("name") ?? save.fieldError("code")}
          >
            {(props) => (
              <Input
                {...props}
                maxLength={200}
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={12}>
          <Field label="Türü" isRequired>
            {({ id, ...aria }) => (
              <Select<string>
                {...aria}
                id={id}
                label="Türü"
                options={FORM_KINDS.map((option) => ({ ...option }))}
                value={kind}
                onChange={setKind}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={12}>
          <Field
            label="İlk soru"
            isRequired
            error={save.fieldError("first")}
            hint="Yazıyla yanıtlanır; başka türde sorular sonra eklenir."
          >
            {(props) => (
              <Input
                {...props}
                maxLength={200}
                value={first}
                onChange={(event) => setFirst(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

export { NewTemplateDialog, TemplatePage };
