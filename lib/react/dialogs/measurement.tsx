import { todayIso } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
import { WriteButton, WriteFormDialog } from "@handijitcom/app-kit/react";
import {
  DataTable,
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
import { Fragment, useLayoutEffect, useRef, useState } from "react";

import { unitText } from "@handijitcom/engine-practice-management";

import { useAsked } from "../asked";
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
  unitText(
    formatNumber(value / QTY, isComputed ? COMPUTED_DIGITS : DIGITS),
    unit
  );

/** The reference range written for a value, as it is read beside it ("36–37,5 °C"). */
const rangeText = ({
  ref_low,
  ref_high,
  unit,
}: Pick<MeasureType, "ref_low" | "ref_high" | "unit">): string | null =>
  ref_low === null && ref_high === null
    ? null
    : ref_low !== null && ref_high !== null
      ? `${measureText(ref_low, unit === "%" ? unit : null)}–${measureText(ref_high, unit)}`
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
const ENDS = [
  ["refLow", "Referans alt sınırı"],
  ["refHigh", "Referans üst sınırı"],
] as const;

/** Where it was measured, of a measure that asks it. */
const PlaceSelect = ({
  type: { name, qualifiers },
  value,
  onChange,
}: {
  readonly type: MeasureType;
  readonly value: string;
  readonly onChange: (place: string) => void;
}): ReactElement | null =>
  qualifiers.length === 0 ? null : (
    <Select<string>
      label={`${name}: yer ya da yön`}
      options={[
        { value: "", label: "Yer ya da yön yok" },
        ...qualifiers.map((each) => ({ value: each.name, label: each.name })),
      ]}
      value={value}
      onChange={onChange}
    />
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
  const ask = useAsked();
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
    ({ id }, index) => isLab || index < DRAWN || added.includes(id)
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
  const isTable = isLab && row === null;
  const save = useSave([
    "on",
    ...(isTable ? [] : ["refHigh", ...drawn.map(({ id }) => id)]),
  ]);
  const grid = useRef<HTMLDivElement>(null);
  const isReady = row === null && drawn.length > 0;
  // The day is already today's: typing begins with the first value, once and as its fields are
  // drawn: a moment later it would take the focus from the field somebody has already gone to. Who
  // began with the day meanwhile stays in it.
  const isTheirs = useRef(false);
  const begun = (): void => {
    isTheirs.current = true;
  };
  useLayoutEffect(() => {
    if (!isReady || isTheirs.current) return;
    isTheirs.current = true;
    grid.current
      ?.querySelector<HTMLInputElement>('input:not([type="date"])')
      ?.focus();
  }, [isReady]);
  const setValue = (id: string, value: number | null): void =>
    setValues((now) => ({ ...now, [id]: value }));
  const setPlace = (id: string, place: string): void =>
    setPlaces((now) => ({ ...now, [id]: place }));
  const rangeOf = ({ id, ref_high, ref_low }: MeasureType): Range =>
    ranges[id] ?? { refLow: ref_low, refHigh: ref_high };
  const setRange = (type: MeasureType, more: Partial<Range>): void =>
    setRanges((now) => ({ ...now, [type.id]: { ...rangeOf(type), ...more } }));
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`${row === null ? words.title : row.name} · ${client.name}`}
      submitLabel="Kaydet"
      isSubmitting={save.isSaving}
      isDirty={items.length > 0}
      error={save.error}
      reads={[types]}
      onSubmit={async () => {
        const isDone = await save.run(
          () =>
            onKeep === undefined
              ? ask({ client: client.id, on, items }, (input) =>
                  call("forms.measure.save", input)
                )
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
      size={isTable ? "document" : "standard"}
      testId="measurement-dialog"
    >
      <div ref={grid} onKeyDown={begun} onPointerDown={begun}>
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
          {isTable && drawn.length > 0 && (
            <FormGridItem span={12}>
              <DataTable<MeasureType>
                label="Sonuçlar"
                rows={drawn}
                getRowKey={({ id }) => id}
                columns={[
                  {
                    key: "name",
                    label: "Tahlil",
                    isAlwaysVisible: true,
                    render: (type) => (
                      <>
                        {type.name}
                        <PlaceSelect
                          type={type}
                          value={places[type.id] ?? ""}
                          onChange={(place) => setPlace(type.id, place)}
                        />
                      </>
                    ),
                  },
                  {
                    key: "value",
                    label: "Sonuç",
                    isAlwaysVisible: true,
                    render: ({ id, name, unit }) => (
                      <QuantityInput
                        aria-label={`${name}: sonuç`}
                        unitDigits={DIGITS}
                        {...(unit === null ? {} : { unit })}
                        value={values[id] ?? null}
                        onChange={(value) => setValue(id, value)}
                      />
                    ),
                  },
                  ...ENDS.map(([key, label]) => ({
                    key,
                    label,
                    isAlwaysVisible: true,
                    render: (type: MeasureType) => (
                      <QuantityInput
                        aria-label={`${type.name}: ${label}`}
                        unitDigits={DIGITS}
                        value={rangeOf(type)[key]}
                        onChange={(value) => setRange(type, { [key]: value })}
                      />
                    ),
                  })),
                ]}
              />
            </FormGridItem>
          )}
          {(isTable ? [] : drawn).map((type) => {
            const { id, name, unit } = type;
            const usual = row === null ? rangeText(type) : null;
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
                        onChange={(value) => setValue(id, value)}
                      />
                    )}
                  </Field>
                  <PlaceSelect
                    type={type}
                    value={places[id] ?? ""}
                    onChange={(place) => setPlace(id, place)}
                  />
                </FormGridItem>
                {row !== null &&
                  ENDS.map(([key, label]) => (
                    <FormGridItem key={key} span={6}>
                      <Field label={label} error={save.fieldError(key)}>
                        {(props) => (
                          <QuantityInput
                            {...props}
                            unitDigits={DIGITS}
                            {...(unit === null ? {} : { unit })}
                            value={rangeOf(type)[key]}
                            onChange={(value) =>
                              setRange(type, { [key]: value })
                            }
                          />
                        )}
                      </Field>
                    </FormGridItem>
                  ))}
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
      </div>
    </WriteFormDialog>
  );
};

export type { Measured, MeasuredItem, MeasureKind, MeasureType };
export { MeasurementDialog, measureText, rangeText };
