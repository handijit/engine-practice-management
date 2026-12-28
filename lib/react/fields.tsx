import { useLoad } from "@handijitcom/app-kit/program-react";
import {
  fieldProblem,
  RecordField,
  spanOf,
  useRecordTexts,
  valuesToSave,
} from "@handijitcom/app-kit/records";
import type { FormValues, RefOptions } from "@handijitcom/app-kit/records";
import type { FieldDef } from "@handijitcom/engine-kit";
import { SuggestField } from "@handijitcom/app-kit/react";
import type { SuggestOption } from "@handijitcom/app-kit/react";
import { Field, FormGrid, FormGridItem } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { useEngine } from "./kit";
import type { Page, Row } from "./kit";

/** A record's fields filled outside its dialog: a part of a page. */
type Fields = {
  readonly values: FormValues;
  readonly set: (field: string, value: unknown) => void;
  readonly isDirty: boolean;
  /** Checks the drawn fields; the first problem's sentence, or null. */
  readonly check: (fields: readonly string[]) => string | null;
  /** The fields whose problem is shown now. */
  readonly problems: readonly string[];
  /** What the record's save takes. */
  readonly toSave: () => FormValues;
  /** `isAsked` false: nothing of them has to be filled, so none is marked. */
  readonly draw: (
    fields: readonly string[],
    isAsked?: boolean,
    /** The fields that also find the records there are already, by their names. */
    known?: Readonly<Record<string, KnownRecords>>
  ) => ReactElement;
};

/** Finds the records a typed name or phone may be of; one taken is used instead of a new one. */
type KnownRecords = {
  readonly search: (text: string) => Promise<readonly SuggestOption[]>;
  readonly onPick: (option: SuggestOption) => void;
  /** The row of a text nothing is found for. */
  readonly newLabel: (text: string) => string;
};

/** The state of a new record's fields, drawn and checked from its definition. */
const useFields = (record: string, initial: FormValues = {}): Fields => {
  const { call, recordOf, term } = useEngine();
  const { validation } = useRecordTexts();
  const definition = recordOf(record);
  if (definition === undefined)
    throw new Error(`useFields: "${record}" is not one of the records`);
  const fields = definition.fields as Readonly<Record<string, FieldDef>>;
  const [start] = useState<FormValues>(() => ({
    ...Object.fromEntries(
      Object.entries(fields).map(([key, field]) => [
        key,
        "default" in field ? (field.default ?? null) : null,
      ])
    ),
    ...initial,
  }));
  const [values, setValues] = useState(start);
  const [errors, setErrors] = useState<Readonly<Record<string, string>>>({});
  const resolve = (text: string | { readonly term: string }): string =>
    typeof text === "string" ? text : term(text.term);
  const options: RefOptions = async (target, search) => {
    const named = recordOf(target);
    if (named === undefined) return [];
    const { rows } = await call<Page<Row>>(`${named.channel}:list`, {
      ...(search === "" ? {} : { search }),
      limit: 20,
    });
    return rows.map((row) => ({
      value: row.id,
      label: String(row[named.title] ?? ""),
    }));
  };
  const problemOf = (key: string): string | null => {
    const field = fields[key] as FieldDef;
    return fieldProblem(
      field,
      resolve(field.label),
      values[key],
      validation,
      resolve
    );
  };
  const clear = (key: string): void =>
    setErrors((now) =>
      Object.fromEntries(Object.entries(now).filter(([each]) => each !== key))
    );
  return {
    values,
    isDirty: Object.keys(values).some((key) => values[key] !== start[key]),
    set: (key, value) => {
      setValues((now) => ({ ...now, [key]: value }));
      clear(key);
    },
    check: (drawn) => {
      const found = drawn.flatMap((key) => {
        const problem = problemOf(key);
        return problem === null ? [] : [[key, problem] as const];
      });
      setErrors(Object.fromEntries(found));
      return found[0]?.[1] ?? null;
    },
    problems: Object.keys(errors),
    toSave: () => valuesToSave(definition, values),
    draw: (drawn, isAsked = true, known = {}) => (
      <FormGrid>
        {drawn.map((key) => {
          const own = fields[key] as FieldDef;
          const field = isAsked ? own : { ...own, required: false };
          const error = errors[key];
          const finder = known[key];
          const change = (value: unknown): void => {
            setValues((now) => ({ ...now, [key]: value }));
            clear(key);
          };
          if (finder !== undefined)
            return (
              <FormGridItem key={key} span={spanOf(field)}>
                <Field
                  label={resolve(field.label)}
                  isRequired={field.required === true}
                  error={error}
                >
                  {(control) => (
                    <SuggestField
                      {...control}
                      {...finder}
                      label={resolve(field.label)}
                      type={field.kind === "phone" ? "tel" : "text"}
                      value={String(values[key] ?? "")}
                      onChange={change}
                    />
                  )}
                </Field>
              </FormGridItem>
            );
          return (
            <FormGridItem key={key} span={spanOf(field)}>
              <DrawnField
                name={key}
                field={field}
                label={resolve(field.label)}
                value={values[key]}
                onChange={change}
                resolve={resolve}
                options={options}
                {...(error === undefined ? {} : { error })}
              />
            </FormGridItem>
          );
        })}
      </FormGrid>
    ),
  };
};

/** A field whose reference says its name: the one chosen is read once. */
const DrawnField = (props: Parameters<typeof RecordField>[0]): ReactElement => {
  const { call, recordOf } = useEngine();
  const { field, value } = props;
  const target = field.kind === "ref" ? recordOf(field.record) : undefined;
  const id = typeof value === "string" ? value : null;
  const name = useLoad(
    () =>
      target === undefined || id === null
        ? Promise.resolve(null)
        : call<Row>(`${target.channel}:get`, id).then((row) =>
            String(row[target.title] ?? "")
          ),
    [target?.id, id]
  );
  return (
    <RecordField
      {...props}
      {...(name.data === null ? {} : { display: name.data })}
    />
  );
};

export type { Fields, KnownRecords };
export { useFields };
