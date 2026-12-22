import type {
  Answer,
  Field,
  ResponseDetail,
} from "@handijitcom/domain-dynamic-form";
import { practiceError } from "@handijitcom/engine-practice-management";
import { compileFormula, evaluateFormula } from "@handijitcom/formula";
import type { VariableDeclaration } from "@handijitcom/formula";

/** A score of a scale: its name and the formula over the form's field codes. */
type ScoreRule = { readonly name: string; readonly formula: string };

/** A score of one filled form. */
type Score = {
  readonly name: string;
  /** At 1/100; null while a question it reads is unanswered. */
  readonly value: number | null;
  /** The unanswered questions it waits for, or why the formula gives nothing. */
  readonly missing: readonly string[];
  readonly problem: string | null;
};

const RESULT = { type: "number", scale: 2 } as const;

/** What a field is to a formula; null for one that holds no plain value. */
const variableOf = ({ kind }: Field): VariableDeclaration | null => {
  switch (kind) {
    case "number":
    case "measurement":
      return { type: "number", scale: 4 };
    // A yes counts one, a no counts nothing.
    case "scale":
    case "yes_no":
      return { type: "number", scale: 0 };
    case "choice":
    case "text":
      return { type: "text" };
    default:
      return null;
  }
};

const variablesOf = (
  fields: readonly Field[]
): Record<string, VariableDeclaration> =>
  Object.fromEntries(
    fields.flatMap((field) => {
      const variable = variableOf(field);
      return variable === null ? [] : [[field.code, variable]];
    })
  );

/** An answer as the formula reads it. */
const inputOf = ({ value }: Answer): number | string =>
  typeof value === "boolean"
    ? Number(value)
    : Array.isArray(value)
      ? value.join(",")
      : (value as number | string);

/** Refuses a score whose formula does not read the form it is for. */
const checkScores = (
  rules: readonly ScoreRule[],
  fields: readonly Field[]
): void => {
  const variables = variablesOf(fields);
  rules.forEach(({ name, formula }, index) => {
    const compiled = compileFormula(formula, { variables, result: RESULT });
    if (!compiled.ok)
      throw practiceError(
        "INVALID",
        `${name}: ${(compiled.issues[0] as { message: string }).message}`,
        `scores.${index}.formula`
      );
  });
};

/** The scores of a filled form, on the version of the form it was filled on. */
const scoresOf = (
  rules: readonly ScoreRule[],
  { answers, revision }: Pick<ResponseDetail, "answers" | "revision">
): Score[] => {
  const variables = variablesOf(revision.fields);
  const labels = new Map(
    revision.fields.map(({ code, label }) => [code, label])
  );
  return rules.map(({ name, formula }) => {
    const none = { name, value: null, missing: [], problem: null };
    const compiled = compileFormula(formula, { variables, result: RESULT });
    // The form was filled before the question the score reads was added.
    if (!compiled.ok)
      return {
        ...none,
        problem: "Bu puan, formun doldurulduğu sürümüyle hesaplanamıyor.",
      };
    const { formula: read } = compiled;
    const missing = read.variables.filter(
      (code) => answers[code] === undefined
    );
    if (missing.length > 0)
      return {
        ...none,
        missing: missing.map((code) => labels.get(code) as string),
      };
    const result = evaluateFormula(
      read,
      Object.fromEntries(
        read.variables.map((code) => [code, inputOf(answers[code] as Answer)])
      )
    );
    return result.ok
      ? { ...none, value: result.value }
      : { ...none, problem: result.issue.message };
  });
};

export type { Score, ScoreRule };
export { checkScores, scoresOf };
