import { createStore } from "@handijitcom/data/sqlite";
import { addMonths } from "@handijitcom/date";
import { EngineError } from "@handijitcom/engine-kit";
import {
  practiceError,
  unitText,
} from "@handijitcom/engine-practice-management";
import { compileFormulaSet, evaluateFormula } from "@handijitcom/formula";
import type { Formula, FormulaSet } from "@handijitcom/formula";

import { needFile } from "./client";
import { PRACTICE_TABLE } from "./schema";
import type { PracticeWorld } from "./world";

/** A measured value is kept at 1/10 000, and so is what a formula makes of it. */
const VALUE = { type: "number", scale: 4 } as const;
/** The measure a grown person is asked once. */
const HEIGHT = "boy";
/** What changes little from one time to the next, of somebody grown. */
const STEADY = [HEIGHT, "kilo"];
/** A change of a fifth or more is looked at again. */
const UNUSUAL = 0.2;
/** A height in metres ("1,65") is told by its size: nobody measured is that short in centimetres. */
const MOST_METRES = 3 * 10_000;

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

/** A kept value as it is read ("72,5"). */
const figure = (value: number): string =>
  (value / 10_000).toLocaleString("tr-TR", { maximumFractionDigits: 4 });
/** Between which values it is written ("1 ile 400 kg arasında"). */
const rangeWords = ({ max_value, min_value, unit }: MeasureType): string => {
  return min_value !== null && max_value !== null
    ? `${figure(min_value)} ile ${unitText(figure(max_value), unit)} arasında`
    : min_value !== null
      ? `en az ${unitText(figure(min_value), unit)}`
      : `en çok ${unitText(figure(max_value as number), unit)}`;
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
  /**
   * A day's values as they are meant: a height written in metres is made centimetres, and one that
   * is already written that day is changed. What looks wrong is asked first (`details.accept`).
   */
  readonly check: (
    input: {
      readonly client: string;
      readonly on: string;
      readonly items: readonly MeasuredValue[];
    },
    accept: readonly string[]
  ) => MeasuredValue[];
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

  /** Whether a height written on any day is that of every day: a grown person's is. */
  const isGrown = (client: string, on: string): boolean => {
    const { birth_date: born, kind } = needFile({ data }, client);
    return kind === "person" && (born === null || addMonths(born, 216) <= on);
  };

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
    const anyDay = data.db.prepare(
      `SELECT value, measured_on AS day FROM practice_measurement
       WHERE client_id = ? AND measure_type_id = ? AND qualifier = '' AND deleted_at IS NULL
       ORDER BY measured_on, created_at, id LIMIT 1`
    );
    for (const day of days)
      // In the set's order: a formula follows those it reads.
      for (const code of set.order) {
        const type = byCode.get(code) as MeasureType;
        const formula = set.formulas[code] as Formula;
        const parts = formula.variables.map((name) => ({
          name,
          part: (latest.get(
            client,
            (byCode.get(name) as MeasureType).id,
            day
          ) ??
            (name === HEIGHT && isGrown(client, day)
              ? anyDay.get(client, (byCode.get(name) as MeasureType).id)
              : undefined)) as { value: number; day: string } | undefined,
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

  const check: Measurements["check"] = ({ client, items, on }, accept) => {
    const byId = new Map(types().map((type) => [type.id, type]));
    const sameDay: string[] = [];
    const unusual: string[] = [];
    const meant = items.map((item): MeasuredValue => {
      const type = byId.get(item.type);
      if (type === undefined) return item;
      const said = (value: number): string =>
        unitText(figure(value), type.unit);
      const value =
        type.code === HEIGHT && type.unit === "cm" && item.value < MOST_METRES
          ? item.value * 100
          : item.value;
      const rows = store.list({
        where: "client_id = ? AND measure_type_id = ? AND qualifier = ?",
        params: [client, item.type, item.qualifier],
        orderBy: "measured_on DESC, created_at DESC, id DESC",
      }) as unknown as readonly {
        readonly id: string;
        readonly version: number;
        readonly value: number;
        readonly measured_on: string;
      }[];
      const same =
        item.id === undefined
          ? rows.find((row) => row.measured_on === on)
          : undefined;
      if (same !== undefined && same.value !== value)
        sameDay.push(`${type.name} o gün ${said(same.value)} yazılı`);
      const before = rows.find(
        (row) => row.id !== item.id && row.measured_on < on
      );
      if (
        before !== undefined &&
        // What the type cannot be is refused with its bounds, not asked about.
        (type.min_value === null || value >= type.min_value) &&
        (type.max_value === null || value <= type.max_value) &&
        STEADY.includes(type.code) &&
        isGrown(client, on) &&
        Math.abs(value - before.value) >= before.value * UNUSUAL
      )
        unusual.push(
          `${type.name} önceki ölçümde ${said(before.value)}, şimdi ${said(value)}`
        );
      return {
        ...item,
        value,
        ...(same === undefined ? {} : { id: same.id, version: same.version }),
      };
    });
    if (sameDay.length > 0 && !accept.includes("same_day"))
      throw new EngineError(
        `${sameDay.join("; ")}. Yenisi onun yerine geçsin mi?`,
        "BLOCKED",
        { details: { accept: "same_day" } }
      );
    if (unusual.length > 0 && !accept.includes("unusual"))
      throw new EngineError(`${unusual.join("; ")}. Doğru mu?`, "BLOCKED", {
        details: { accept: "unusual" },
      });
    return meant;
  };

  return {
    compile: () => compileAll(types()),
    check,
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
              `${type.name} ${rangeWords(type)} yazılır.`,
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
          // The days before it waited for it.
          if (type.code === HEIGHT) from = "";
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
      const { code, formula } = types().find(
        ({ id }) => id === row["measure_type_id"]
      ) ?? { code: "", formula: "" };
      if (formula !== "")
        throw practiceError(
          "WRONG_STATUS",
          "Hesaplanan değer silinmez; hesaplandığı ölçümü değiştirin."
        );
      store.remove(rowId, version);
      recompute(
        row["client_id"] as string,
        code === HEIGHT ? "" : (row["measured_on"] as string)
      );
    },
  };
};

export type { MeasuredValue, Measurements };
export { createMeasurements };
