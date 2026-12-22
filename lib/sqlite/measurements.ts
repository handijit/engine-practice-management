import { createStore } from "@handijitcom/data/sqlite";
import { practiceError } from "@handijitcom/engine-practice-management";
import { compileFormulaSet, evaluateFormula } from "@handijitcom/formula";
import type { Formula, FormulaSet } from "@handijitcom/formula";

import { needFile } from "./client";
import { PRACTICE_TABLE } from "./schema";
import type { PracticeWorld } from "./world";

/** A measured value is kept at 1/10 000, and so is what a formula makes of it. */
const VALUE = { type: "number", scale: 4 } as const;

type MeasureType = {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly unit: string;
  readonly formula: string;
  readonly min_value: number | null;
  readonly max_value: number | null;
  readonly ref_low: number | null;
  readonly ref_high: number | null;
};

/** One measured value as a save gives it. */
type MeasuredValue = {
  readonly id?: string | undefined;
  readonly version?: number | undefined;
  readonly type: string;
  readonly qualifier: string;
  readonly value: number;
  /** The range written beside this one; without it a new value takes its type's. */
  readonly refLow?: number | null | undefined;
  readonly refHigh?: number | null | undefined;
};

type Measurements = {
  /** Every formula of the live types together; its issues name the formula and what is wrong. */
  readonly compile: () => ReturnType<typeof compileFormulaSet>;
  /** Writes a day's values and what is computed from them. */
  readonly save: (input: {
    readonly client: string;
    readonly on: string;
    readonly encounter?: string | null;
    readonly items: readonly MeasuredValue[];
  }) => string[];
  readonly remove: (id: string, version: number) => void;
};

/**
 * What is measured on a file. A type with a formula (body mass index) is never typed: it is
 * worked out for each day one of its parts was measured, from the latest of the others up to
 * that day, and again when one of them changes.
 */
const createMeasurements = ({
  clock,
  data,
}: Pick<PracticeWorld, "clock" | "data">): Measurements => {
  const store = createStore(data, PRACTICE_TABLE.measurement);
  const types = (): MeasureType[] =>
    data.db
      .prepare(
        `SELECT id, code, name, unit, formula, min_value, max_value, ref_low, ref_high
         FROM practice_measure_type WHERE deleted_at IS NULL ORDER BY name_sort, id`
      )
      .all() as MeasureType[];

  const compileAll = (all: readonly MeasureType[]) =>
    compileFormulaSet(
      Object.fromEntries(
        all
          .filter(({ formula }) => formula !== "")
          .map(({ code, formula }) => [
            code,
            { source: formula, result: VALUE },
          ])
      ),
      {
        variables: Object.fromEntries(
          all
            .filter(({ formula }) => formula === "")
            .map(({ code }) => [code, VALUE])
        ),
      }
    );

  /** The computed values of every day from `from` on, made what the measured ones say. */
  const recompute = (client: string, from: string): void => {
    const all = types();
    const byCode = new Map(all.map((type) => [type.code, type]));
    const compiled = compileAll(all);
    if (!compiled.ok) return;
    const set: FormulaSet = compiled.set;
    const days = (
      data.db
        .prepare(
          `SELECT DISTINCT measured_on AS day FROM practice_measurement
           WHERE client_id = ? AND measured_on >= ? AND deleted_at IS NULL ORDER BY 1`
        )
        .all(client, from) as { day: string }[]
    ).map(({ day }) => day);
    const latest = data.db.prepare(
      `SELECT value, measured_on AS day FROM practice_measurement
       WHERE client_id = ? AND measure_type_id = ? AND qualifier = '' AND measured_on <= ?
         AND deleted_at IS NULL ORDER BY measured_on DESC, created_at DESC, id DESC LIMIT 1`
    );
    for (const day of days)
      // In the set's order: a formula follows those it reads.
      for (const code of set.order) {
        const type = byCode.get(code) as MeasureType;
        const formula = set.formulas[code] as Formula;
        const parts = formula.variables.map((name) => ({
          name,
          part: latest.get(
            client,
            (byCode.get(name) as MeasureType).id,
            day
          ) as { value: number; day: string } | undefined,
        }));
        const isDue =
          parts.every(({ part }) => part !== undefined) &&
          parts.some(({ part }) => part?.day === day);
        const result = isDue
          ? evaluateFormula(
              formula,
              Object.fromEntries(
                parts.map(({ name, part }) => [name, part?.value as number])
              )
            )
          : null;
        const value = result?.ok === true ? (result.value as number) : null;
        const [kept] = store.list({
          where: "client_id = ? AND measure_type_id = ? AND measured_on = ?",
          params: [client, type.id, day],
          limit: 1,
        });
        if (value === null) {
          if (kept !== undefined)
            store.remove(kept["id"] as string, kept["version"] as number);
        } else if (kept === undefined)
          store.insert({
            client_id: client,
            measure_type_id: type.id,
            value,
            measured_on: day,
          });
        else if (kept["value"] !== value)
          store.update(kept["id"] as string, kept["version"] as number, {
            value,
          });
      }
  };

  const written = (rowId: string) => {
    const row = store.get(rowId);
    if (row === undefined)
      throw practiceError("NOT_FOUND", "Ölçüm bulunamadı; silinmiş olabilir.");
    return row;
  };

  return {
    compile: () => compileAll(types()),
    save: ({ client, on, encounter = null, items }) => {
      needFile({ data }, client);
      if (on > clock.today())
        throw practiceError("INVALID", "İleri bir gün yazılamaz.", "on");
      const byId = new Map(types().map((type) => [type.id, type]));
      let from = on;
      const ids = items.map(
        ({ id, version, type: typeId, qualifier, value, refLow, refHigh }) => {
          const type = byId.get(typeId);
          if (type === undefined)
            throw practiceError("NOT_FOUND", "Ölçüm tipi bulunamadı.", "type");
          if (type.formula !== "")
            throw practiceError(
              "INVALID",
              `${type.name} öteki ölçümlerden hesaplanır, elle yazılmaz.`,
              "type"
            );
          if (
            (type.min_value !== null && value < type.min_value) ||
            (type.max_value !== null && value > type.max_value)
          )
            throw practiceError(
              "INVALID",
              `${type.name} için yazılan değer sınırın dışında; değeri ve birimini denetleyin.`,
              "value"
            );
          if (
            typeof refLow === "number" &&
            typeof refHigh === "number" &&
            refLow > refHigh
          )
            throw practiceError(
              "INVALID",
              "Üst sınır, alt sınırdan küçük olamaz.",
              "refHigh"
            );
          const row = {
            client_id: client,
            measure_type_id: typeId,
            qualifier,
            value,
            measured_on: on,
            ...(refLow === undefined ? {} : { ref_low: refLow }),
            ...(refHigh === undefined ? {} : { ref_high: refHigh }),
          };
          if (id === undefined)
            return store.insert({
              ref_low: type.ref_low,
              ref_high: type.ref_high,
              ...row,
              encounter_id: encounter,
            })["id"] as string;
          const before = written(id);
          if (before["client_id"] !== client)
            throw practiceError("INVALID", "Ölçüm başka bir dosyanın.");
          // What was worked out from the day it stood on is worked out again.
          if ((before["measured_on"] as string) < from)
            from = before["measured_on"] as string;
          store.update(id, version as number, row);
          return id;
        }
      );
      recompute(client, from);
      return ids;
    },
    remove: (rowId, version) => {
      const row = written(rowId);
      const { formula } = types().find(
        ({ id }) => id === row["measure_type_id"]
      ) ?? { formula: "" };
      if (formula !== "")
        throw practiceError(
          "WRONG_STATUS",
          "Hesaplanan değer silinmez; hesaplandığı ölçümü değiştirin."
        );
      store.remove(rowId, version);
      recompute(row["client_id"] as string, row["measured_on"] as string);
    },
  };
};

export type { MeasuredValue, Measurements };
export { createMeasurements };
