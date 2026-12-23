import { todayIso } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
import { WriteButton, WriteFormDialog } from "@handijitcom/app-kit/react";
import {
  DateField,
  Field,
  FormGrid,
  FormGridItem,
  formatNumber,
  QuantityInput,
  Select,
  Text,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { Fragment, useState } from "react";

import { LIST_LIMIT, useEngine, useSave } from "../kit";
import type { Named, Page, Row } from "../kit";

/** Measured here, or read off a laboratory's paper. */
type MeasureKind = "lab" | "measure";
type MeasureType = Row & {
  readonly measure_kind: MeasureKind;
  readonly name: string;
  readonly unit: string | null;
  readonly ref_low: number | null;
  readonly ref_high: number | null;
  readonly formula: string | null;
  readonly qualifiers: readonly { readonly name: string }[];
};
/** A measurement as `forms.measure.list` answers it. */
type Measured = {
  readonly id: string;
  readonly version: number;
  readonly type: string;
  readonly kind: MeasureKind;
  readonly name: string;
  readonly unit: string;
  readonly qualifier: string;
  /** qty4 */
  readonly value: number;
  readonly measured_on: string;
  readonly ref_low: number | null;
  readonly ref_high: number | null;
  readonly is_computed: boolean;
};

type MeasuredItem = {
  readonly id?: string;
  readonly version?: number;
  readonly type: string;
  readonly qualifier: string;
  readonly value: number;
  readonly refLow?: number | null;
  readonly refHigh?: number | null;
};

const QTY = 10_000;
const DIGITS = 4;
/** The measures drawn at once; the others are added by name (TASARIM section 4). */
const DRAWN = 5;
/** A computed value is read to two places; what is kept is exact. */
const COMPUTED_DIGITS = 2;
/** A measured value as it is read ("72,5 kg"). */
const measureText = (
  value: number,
  unit: string | null,
  isComputed = false
): string =>
  [
    formatNumber(value / QTY, isComputed ? COMPUTED_DIGITS : DIGITS),
    unit === null || unit === "" ? null : unit,
  ]
    .filter(Boolean)
    .join(" ");

/** The reference range written for a value, as it is read beside it ("36–37,5 °C"). */
const rangeText = ({
  ref_low,
  ref_high,
  unit,
}: Pick<MeasureType, "ref_low" | "ref_high" | "unit">): string | null =>
  ref_low === null && ref_high === null
    ? null
    : ref_low !== null && ref_high !== null
      ? `${measureText(ref_low, null)}–${measureText(ref_high, unit)}`
      : ref_low === null
        ? `en çok ${measureText(ref_high as number, unit)}`
        : `en az ${measureText(ref_low, unit)}`;

const WORDS = {
  measure: {
    title: "Ölçüm gir",
    more: "Başka ölçüm ekle",
    none: "En az bir ölçüm yazın.",
    remove: "Bu ölçümü sil",
  },
  lab: {
    title: "Tahlil gir",
    more: "Başka tahlil ekle",
    none: "En az bir sonuç yazın.",
    remove: "Bu sonucu sil",
  },
} as const;

/** The range the laboratory wrote beside a value. */
type Range = {
  readonly refLow: number | null;
  readonly refHigh: number | null;
};
const RangeInputs = ({
  isShort,
  unit,
  value,
  onChange,
  error,
}: {
  /** Beside their value, when several stand under each other. */
  readonly isShort: boolean;
  readonly unit: string;
  readonly value: Range;
  readonly onChange: (range: Range) => void;
  readonly error: string | undefined;
}): ReactElement => (
  <>
    {(
      [
        ["refLow", "Referans alt sınırı"],
        ["refHigh", "Referans üst sınırı"],
      ] as const
    ).map(([key, label]) => (
      <FormGridItem key={key} span={isShort ? 3 : 6}>
        <Field label={label} error={key === "refHigh" ? error : undefined}>
          {(props) => (
            <QuantityInput
              {...props}
              unitDigits={DIGITS}
              {...(isShort || unit === "" ? {} : { unit })}
              value={value[key]}
              onChange={(next) => onChange({ ...value, [key]: next })}
            />
          )}
        </Field>
      </FormGridItem>
    ))}
  </>
);

/**
 * Ölçüm gir: what was measured on a day, only the ones filled in; the computed ones follow by
 * themselves. Of a laboratory's results the range on its paper is asked beside each. With `row`,
 * the one measurement is corrected.
 */
const MeasurementDialog = ({
  client,
  row = null,
  kind = row?.kind ?? "measure",
  onKeep,
  day,
  onClose,
  onSaved,
  onRemove,
}: {
  readonly client: Named;
  readonly row?: Measured | null;
  readonly kind?: MeasureKind;
  /** Writes them elsewhere than on the file alone: on the encounter they were taken at. */
  readonly onKeep?: (items: readonly MeasuredItem[]) => Promise<unknown>;
  /** The encounter's own day. */
  readonly day?: string;
  /** Deletes the one being corrected. */
  readonly onRemove?: () => void;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call, lower } = useEngine();
  const [on, setOn] = useState(row?.measured_on ?? day ?? todayIso());
  const [values, setValues] = useState<Readonly<Record<string, number | null>>>(
    row === null ? {} : { [row.type]: row.value }
  );
  const [places, setPlaces] = useState<Readonly<Record<string, string>>>(
    row === null ? {} : { [row.type]: row.qualifier }
  );
  /** The range its laboratory wrote, when it is another than usual. */
  const [ranges, setRanges] = useState<Readonly<Record<string, Range>>>(
    row === null
      ? {}
      : { [row.type]: { refLow: row.ref_low, refHigh: row.ref_high } }
  );
  const words = WORDS[kind];
  const isLab = kind === "lab";
  const [added, setAdded] = useState<readonly string[]>([]);
  const types = useLoad(
    () =>
      call<Page<MeasureType>>("forms.measure-type:list", { limit: LIST_LIMIT }),
    []
  );
  const measured = (types.data?.rows ?? []).filter(
    ({ formula, id, measure_kind }) =>
      row === null
        ? (formula ?? "") === "" && measure_kind === kind
        : row.type === id
  );
  const drawn = measured.filter(
    ({ id }, index) => index < DRAWN || added.includes(id)
  );
  const others = measured.filter((type) => !drawn.includes(type));
  const items = drawn.flatMap(({ id }) => {
    const value = values[id] ?? null;
    return value === null
      ? []
      : [
          {
            type: id,
            qualifier: places[id] ?? "",
            value,
            ...ranges[id],
            ...(row === null ? {} : { id: row.id, version: row.version }),
          },
        ];
  });
  const save = useSave(["on", "refHigh", ...drawn.map(({ id }) => id)]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`${row === null ? words.title : row.name} · ${client.name}`}
      submitLabel="Kaydet"
      isSubmitting={save.isSaving}
      isDirty={items.length > 0}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(
          () =>
            onKeep === undefined
              ? call("forms.measure.save", { client: client.id, on, items })
              : onKeep(items),
          items.length > 0
            ? []
            : [
                {
                  field: drawn[0]?.id ?? "items",
                  message: words.none,
                },
              ]
        );
        if (isDone) onSaved();
      }}
      size="standard"
      testId="measurement-dialog"
    >
      <FormGrid>
        <FormGridItem span={6}>
          <Field label="Tarih" isRequired error={save.fieldError("on")}>
            {(props) => (
              <DateField
                {...props}
                readOnly={day !== undefined}
                max={todayIso()}
                value={on}
                onChange={(event) => setOn(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
        {types.data !== null && drawn.length === 0 && (
          <FormGridItem span={12}>
            <Text>
              Önce Formlar ve ölçümler sayfasında {lower("measureType")}{" "}
              ekleyin.
            </Text>
          </FormGridItem>
        )}
        {drawn.map((type) => {
          const { id, name, unit, qualifiers } = type;
          const usual = row === null && !isLab ? rangeText(type) : null;
          return (
            <Fragment key={id}>
              <FormGridItem span={6}>
                <Field
                  label={name}
                  error={save.fieldError(id)}
                  {...(usual === null ? {} : { hint: `Referans: ${usual}` })}
                >
                  {(props) => (
                    <QuantityInput
                      {...props}
                      unitDigits={DIGITS}
                      {...(unit === null ? {} : { unit })}
                      value={values[id] ?? null}
                      onChange={(value) =>
                        setValues((now) => ({ ...now, [id]: value }))
                      }
                    />
                  )}
                </Field>
                {qualifiers.length > 0 && (
                  <Select<string>
                    label={`${name}: yer ya da yön`}
                    options={[
                      { value: "", label: "Yer ya da yön yok" },
                      ...qualifiers.map((each) => ({
                        value: each.name,
                        label: each.name,
                      })),
                    ]}
                    value={places[id] ?? ""}
                    onChange={(place) =>
                      setPlaces((now) => ({ ...now, [id]: place }))
                    }
                  />
                )}
              </FormGridItem>
              {(isLab || row !== null) && (
                <RangeInputs
                  isShort={row === null}
                  unit={unit ?? ""}
                  value={
                    ranges[id] ?? {
                      refLow: type.ref_low,
                      refHigh: type.ref_high,
                    }
                  }
                  onChange={(range) =>
                    setRanges((now) => ({ ...now, [id]: range }))
                  }
                  error={
                    id === drawn[0]?.id ? save.fieldError("refHigh") : undefined
                  }
                />
              )}
            </Fragment>
          );
        })}
        {onRemove !== undefined && (
          <FormGridItem span={12}>
            <WriteButton
              type="button"
              variant={UIVariant.SECONDARY}
              onClick={onRemove}
            >
              {words.remove}
            </WriteButton>
          </FormGridItem>
        )}
        {others.length > 0 && (
          <FormGridItem span={6}>
            <Field label={words.more}>
              {(props) => (
                <Select<string>
                  {...props}
                  label={words.more}
                  placeholder="Seçin"
                  options={others.map(({ id, name }) => ({
                    value: id,
                    label: name,
                  }))}
                  value={null}
                  onChange={(id) => setAdded((now) => [...now, id])}
                />
              )}
            </Field>
          </FormGridItem>
        )}
      </FormGrid>
    </WriteFormDialog>
  );
};

export type { Measured, MeasuredItem, MeasureKind, MeasureType };
export { MeasurementDialog, measureText, rangeText };
