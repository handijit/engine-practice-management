import { WriteFormDialog } from "@handijitcom/app-kit/react";
import type { Field as Question } from "@handijitcom/domain-dynamic-form";
import {
  Checkbox,
  Field,
  FormGrid,
  FormGridItem,
  Input,
  QuantityInput,
  ReadOnlyValue,
  Select,
  Textarea,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { unfilled, useSave } from "../kit";
import type { FieldProblem } from "../kit";

/** The kinds of question a form asks, in the user's words. */
const QUESTION_KINDS = Object.freeze([
  { value: "text", label: "Yazı" },
  { value: "yes_no", label: "Evet / hayır" },
  { value: "choice", label: "Seçenekler" },
  { value: "number", label: "Sayı" },
  { value: "measurement", label: "Ölçüm (olağan aralığıyla)" },
  { value: "scale", label: "Puan ölçeği" },
  { value: "table", label: "Tablo" },
  { value: "photo", label: "Fotoğraf" },
  { value: "signature", label: "İmza" },
] as const);

type Kind = Question["kind"];
/** What the dialog holds of a question, whatever its kind; each kind saves its own part. */
type Draft = {
  readonly label: string;
  readonly kind: Kind;
  readonly section: string;
  readonly help: string;
  readonly required: boolean;
  /** One option or column a line. */
  readonly lines: string;
  readonly multiple: boolean;
  readonly unit: string;
  readonly lower: number | null;
  readonly upper: number | null;
  readonly from: number | null;
  readonly to: number | null;
  readonly fromLabel: string;
  readonly toLabel: string;
};

const LONG_TEXT = 2000;
const QTY = 10_000;

/** A code out of a label: a formula names a question by it. */
const codeOf = (label: string, taken: readonly string[]): string => {
  const plain = label
    .toLocaleLowerCase("tr-TR")
    .replaceAll("ı", "i")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
  const base = /^[a-z]/.test(plain) ? plain : `s_${plain || "soru"}`;
  if (!taken.includes(base)) return base;
  let at = 2;
  while (taken.includes(`${base}_${String(at)}`)) at += 1;
  return `${base}_${String(at)}`;
};

const draftOf = (question: Question | null): Draft => {
  const bounds = question as unknown as Readonly<Record<string, unknown>>;
  const isScale = question?.kind === "scale";
  return {
    label: question?.label ?? "",
    kind: question?.kind ?? "text",
    section: question?.section ?? "",
    help: question?.help ?? "",
    required: question?.required ?? false,
    lines:
      question?.kind === "choice"
        ? question.options.map(({ label }) => label).join("\n")
        : question?.kind === "table"
          ? question.columns.map(({ label }) => label).join("\n")
          : "",
    multiple: question?.kind === "choice" && question.multiple,
    unit:
      question?.kind === "number" || question?.kind === "measurement"
        ? question.unit
        : "",
    lower: question?.kind === "measurement" ? question.lower : null,
    upper: question?.kind === "measurement" ? question.upper : null,
    from: isScale ? (bounds["min"] as number) * QTY : 0,
    to: isScale ? (bounds["max"] as number) * QTY : 10 * QTY,
    fromLabel: isScale ? question.minLabel : "",
    toLabel: isScale ? question.maxLabel : "",
  };
};

const linesOf = (text: string): string[] =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");

/** The names, each with the code it had, or one of its own. */
const coded = (
  names: readonly string[],
  before: readonly { readonly code: string; readonly label: string }[]
): { code: string; label: string }[] => {
  const taken: string[] = [];
  return names.map((label) => {
    const kept = before.find(
      (each) => each.label === label && !taken.includes(each.code)
    )?.code;
    const code =
      kept ?? codeOf(label, [...before.map((b) => b.code), ...taken]);
    taken.push(code);
    return { code, label };
  });
};

/** The question as the template keeps it; what its kind does not have is left out. */
const questionOf = (
  draft: Draft,
  before: Question | null,
  taken: readonly string[]
): Readonly<Record<string, unknown>> => {
  const same = before?.kind === draft.kind ? before : null;
  const own = (): object => {
    switch (draft.kind) {
      case "choice":
        return {
          multiple: draft.multiple,
          options: coded(
            linesOf(draft.lines),
            same?.kind === "choice" ? same.options : []
          ).map((option) => ({
            ...option,
            normal:
              (same?.kind === "choice" &&
                same.options.find(({ code }) => code === option.code)
                  ?.normal) ??
              false,
          })),
        };
      case "table": {
        const columns = same?.kind === "table" ? same.columns : [];
        return {
          columns: coded(linesOf(draft.lines), columns).map(
            (column) =>
              columns.find(({ code }) => code === column.code) ?? {
                ...column,
                kind: "text",
              }
          ),
        };
      }
      case "number":
        return { unit: draft.unit.trim() };
      case "measurement":
        return {
          unit: draft.unit.trim(),
          lower: draft.lower,
          upper: draft.upper,
        };
      case "scale":
        return {
          min: Math.round((draft.from ?? 0) / QTY),
          max: Math.round((draft.to ?? 0) / QTY),
          minLabel: draft.fromLabel.trim(),
          maxLabel: draft.toLabel.trim(),
        };
      case "text":
        return { multiline: true, maxLength: LONG_TEXT };
      default:
        return {};
    }
  };
  return {
    ...same,
    kind: draft.kind,
    // The code stays when the words change: the scores and the old answers name it.
    code: before?.code ?? codeOf(draft.label, taken),
    label: draft.label.trim(),
    section: draft.section.trim(),
    help: draft.help.trim(),
    required: draft.required,
    ...own(),
  };
};

/** What is missing in the draft, on its fields; empty when it can be saved. */
const problemsOf = ({
  kind,
  label,
  lines,
  lower,
  upper,
  from,
  to,
}: Draft): readonly FieldProblem[] => [
  ...unfilled("label", label, "Soruyu yazın."),
  ...((kind === "choice" || kind === "table") && linesOf(lines).length === 0
    ? [
        {
          field: "lines",
          message:
            kind === "choice"
              ? "En az bir seçenek yazın."
              : "En az bir sütun yazın.",
        },
      ]
    : []),
  ...(kind === "measurement" && lower === null && upper === null
    ? [{ field: "lower", message: "Olağan aralığın en az bir ucunu yazın." }]
    : []),
  ...(kind === "scale" && (from ?? 0) >= (to ?? 0)
    ? [{ field: "to", message: "Ölçeğin sonu başından büyük olmalı." }]
    : []),
];

/** Soru: one question of a form with what its kind needs, and nothing else. */
const QuestionDialog = ({
  question,
  taken,
  onSave,
  onClose,
}: {
  readonly question: Question | null;
  /** The codes of the form's other questions. */
  readonly taken: readonly string[];
  /** Saves the form with it and closes the dialog; a refusal stays on it. */
  readonly onSave: (
    question: Readonly<Record<string, unknown>>
  ) => Promise<void>;
  readonly onClose: () => void;
}): ReactElement => {
  const [start] = useState(() => draftOf(question));
  const [draft, setDraft] = useState(start);
  const save = useSave(["label", "lines", "lower", "to"]);
  const set = (patch: Partial<Draft>): void =>
    setDraft((now) => ({ ...now, ...patch }));
  const { kind } = draft;
  const quantity = (
    key: "from" | "lower" | "to" | "upper",
    label: string,
    unitDigits: number
  ) => (
    <FormGridItem span={6}>
      <Field label={label} error={save.fieldError(key)}>
        {(props) => (
          <QuantityInput
            {...props}
            unitDigits={unitDigits}
            value={draft[key]}
            onChange={(value) => set({ [key]: value })}
          />
        )}
      </Field>
    </FormGridItem>
  );
  const text = (
    key: "fromLabel" | "help" | "section" | "toLabel" | "unit",
    label: string,
    hint?: string
  ) => (
    <FormGridItem span={6}>
      <Field label={label} {...(hint === undefined ? {} : { hint })}>
        {(props) => (
          <Input
            {...props}
            value={draft[key]}
            onChange={(event) => set({ [key]: event.target.value })}
          />
        )}
      </Field>
    </FormGridItem>
  );
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={question === null ? "Soru ekle" : question.label}
      submitLabel="Kaydet"
      isSubmitting={save.isSaving}
      isDirty={draft !== start}
      error={save.error}
      onSubmit={async () => {
        await save.run(
          () => onSave(questionOf(draft, question, taken)),
          problemsOf(draft)
        );
      }}
      size="standard"
      testId="question-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <Field label="Soru" isRequired error={save.fieldError("label")}>
            {(props) => (
              <Input
                {...props}
                maxLength={200}
                value={draft.label}
                onChange={(event) => set({ label: event.target.value })}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={6}>
          {question === null ? (
            <Field label="Yanıt türü" isRequired>
              {({ id, ...aria }) => (
                <Select<Kind>
                  {...aria}
                  id={id}
                  label="Yanıt türü"
                  options={QUESTION_KINDS.map((option) => ({ ...option }))}
                  value={kind}
                  onChange={(picked) => set({ kind: picked })}
                />
              )}
            </Field>
          ) : (
            // The kind stays: old answers are read by it. Another kind is another question.
            <ReadOnlyValue
              label="Yanıt türü"
              value={
                QUESTION_KINDS.find((option) => option.value === kind)?.label
              }
            />
          )}
        </FormGridItem>
        {text("section", "Bölüm", "Aynı bölümdeki sorular bir başlık altında.")}
        {(kind === "choice" || kind === "table") && (
          <FormGridItem span={12}>
            <Field
              label={kind === "choice" ? "Seçenekler" : "Sütunlar"}
              isRequired
              hint="Her satıra bir tane yazın."
              error={save.fieldError("lines")}
            >
              {(props) => (
                <Textarea
                  {...props}
                  rows={5}
                  value={draft.lines}
                  onChange={(event) => set({ lines: event.target.value })}
                />
              )}
            </Field>
          </FormGridItem>
        )}
        {(kind === "number" || kind === "measurement") &&
          text("unit", "Birim", "kg, cm, mmHg")}
        {kind === "measurement" && quantity("lower", "Olağan en az", 4)}
        {kind === "measurement" && quantity("upper", "Olağan en çok", 4)}
        {kind === "scale" && quantity("from", "Başı", 0)}
        {kind === "scale" && quantity("to", "Sonu", 0)}
        {kind === "scale" && text("fromLabel", "Başının anlamı", "Hiç")}
        {kind === "scale" && text("toLabel", "Sonunun anlamı", "Çok")}
        {kind !== "scale" && text("help", "Açıklama")}
        <FormGridItem span={12}>
          <Checkbox
            label="Yanıtsız bırakılamaz"
            checked={draft.required}
            onChange={(event) => set({ required: event.target.checked })}
          />
          {kind === "choice" && (
            <Checkbox
              label="Birden çok seçilebilir"
              checked={draft.multiple}
              onChange={(event) => set({ multiple: event.target.checked })}
            />
          )}
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

export { codeOf, QUESTION_KINDS, QuestionDialog };
