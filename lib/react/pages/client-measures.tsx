import { formatDay } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
import {
  PatternState,
  TableCard,
  WriteButton,
} from "@handijitcom/app-kit/react";
import {
  ChipGroup,
  ConfirmDialog,
  DataTable,
  formatNumber,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import { LineChart } from "@handijitcom/ui/charts";
import type { ReactElement } from "react";
import { useState } from "react";

import { chartDomain, unitText } from "@handijitcom/engine-practice-management";
import { closed } from "../cells";
import {
  MeasurementDialog,
  measureText,
  rangeText,
} from "../dialogs/measurement";
import type { Measured, MeasureKind } from "../dialogs/measurement";
import { act, useEngine } from "../kit";
import type { Named } from "../kit";

/** The days drawn beside each other in the measurements' table. */
const DAYS = 6;

type Series = {
  readonly key: string;
  readonly name: string;
  readonly unit: string;
  /** The range written beside the newest of them. */
  readonly range: string | null;
  readonly byDay: ReadonlyMap<string, Measured>;
};

/** Each measure as a line with its last days beside each other: how it goes is read across. */
const seriesOf = (rows: readonly Measured[]) => {
  const days = [...new Set(rows.map((row) => row.measured_on))]
    .sort((a, b) => b.localeCompare(a))
    .slice(0, DAYS);
  const lines = new Map<string, Series & { byDay: Map<string, Measured> }>();
  for (const row of rows) {
    if (!days.includes(row.measured_on)) continue;
    const key = `${row.type}:${row.qualifier}`;
    const line = lines.get(key) ?? {
      key,
      name: row.qualifier === "" ? row.name : `${row.name} (${row.qualifier})`,
      unit: row.unit,
      range: rangeText(row),
      byDay: new Map<string, Measured>(),
    };
    // The rows come newest first: the first of a day is its last word.
    if (!line.byDay.has(row.measured_on)) line.byDay.set(row.measured_on, row);
    lines.set(key, line);
  }
  return {
    days,
    lines: [...lines.values()].sort((a, b) =>
      a.name.localeCompare(b.name, "tr")
    ),
  };
};

const QTY = 10_000;
const CHART_HEIGHT = 240;

/** How one measure goes, day by day: a plain line, nothing said of it. */
const Course = ({
  rows,
}: {
  readonly rows: readonly Measured[];
}): ReactElement | null => {
  const [asked, setAsked] = useState<string | null>(null);
  const keyOf = ({ qualifier, type }: Measured): string =>
    `${type}:${qualifier}`;
  const courses = [...new Set(rows.map(keyOf))].flatMap((key) => {
    // The rows come newest first: a day's first is its last word.
    const of = rows.filter((row) => keyOf(row) === key);
    const points = of
      .filter(
        ({ measured_on }, at) =>
          of.findIndex((each) => each.measured_on === measured_on) === at
      )
      .reverse();
    const { is_computed, name, qualifier, unit } = of[0] as Measured;
    return points.length < 2
      ? []
      : [
          {
            key,
            name: qualifier === "" ? name : `${name} (${qualifier})`,
            isComputed: is_computed,
            unit,
            points,
          },
        ];
  });
  // What changed stands before what stays the same (a height), the computed after the measured, and
  // what is measured most often first: the course opens on the first button.
  const isStill = ({ points }: (typeof courses)[number]): boolean =>
    points.every(({ value }) => value === points[0]?.value);
  courses.sort(
    (a, b) =>
      Number(isStill(a)) - Number(isStill(b)) ||
      Number(a.isComputed) - Number(b.isComputed) ||
      b.points.length - a.points.length ||
      a.name.localeCompare(b.name, "tr")
  );
  const shown = courses.find(({ key }) => key === asked) ?? courses[0];
  if (shown === undefined) return null;
  return (
    <TableCard title="Değişim">
      <div className="hd-practice-course">
        <ChipGroup
          label="Hangi ölçüm"
          isScrollable
          options={courses.map(({ key, name }) => ({
            value: key,
            label: name,
          }))}
          value={shown.key}
          onChange={setAsked}
        />
        <LineChart
          label={`${shown.name} değişimi`}
          data={shown.points.map(({ measured_on, value }) => ({
            day: measured_on,
            value: value / QTY,
          }))}
          xKey="day"
          xLabel="Tarih"
          series={[{ key: "value", label: shown.name }]}
          formatX={(day) => formatDay(String(day))}
          formatValue={(value) => unitText(formatNumber(value, 2), shown.unit)}
          domain={chartDomain(shown.points.map(({ value }) => value / QTY))}
          height={CHART_HEIGHT}
          curve="linear"
          hasPoints
          testId="measure-course"
        />
      </div>
    </TableCard>
  );
};

/** The last days of a kind beside each other, each measure on its line. */
const MeasureTable = ({
  kind,
  rows,
  onEnter,
  onChoose,
}: {
  readonly kind: MeasureKind;
  readonly rows: readonly Measured[];
  readonly onEnter: () => void;
  readonly onChoose: (row: Measured) => void;
}): ReactElement => {
  const isLab = kind === "lab";
  const { title, one, enter, none } = isLab
    ? {
        title: "Tahliller",
        one: "Tahlil",
        enter: "Tahlil gir",
        none: "Henüz tahlil sonucu yok.",
      }
    : {
        title: "Ölçümler",
        one: "Ölçüm",
        enter: "Ölçüm gir",
        none: "Henüz ölçüm yok.",
      };
  const { days, lines } = seriesOf(rows);
  return (
    <TableCard
      title={title}
      toolbar={
        <WriteButton
          type="button"
          isNew
          variant={UIVariant.SECONDARY}
          onClick={onEnter}
        >
          {enter}
        </WriteButton>
      }
      {...(lines.length === 0
        ? {}
        : {
            footer: `Son ${String(days.length)} gün. Değere basınca düzeltilir ya da silinir${isLab ? "." : "; hesaplananlar kendiliğinden değişir."}`,
          })}
    >
      <DataTable<Series>
        label={title}
        rows={lines}
        getRowKey={(row) => row.key}
        emptyMessage={none}
        columns={closed("page", [
          {
            key: "name",
            label: one,
            isAlwaysVisible: true,
            render: (row) => row.name,
          },
          ...(lines.some(({ range }) => range !== null)
            ? [
                {
                  key: "range",
                  label: "Referans",
                  render: (row: Series) => row.range ?? "–",
                },
              ]
            : []),
          ...days.map((day) => ({
            key: day,
            label: formatDay(day),
            isNumeric: true,
            render: (row: Series) => {
              const each = row.byDay.get(day);
              if (each === undefined) return "–";
              const text = measureText(each.value, row.unit, each.is_computed);
              const range = rangeText(each);
              // Another laboratory's range is read beside its own value.
              const shown =
                range === null || range === row.range
                  ? text
                  : `${text} (ref. ${range})`;
              return each.is_computed ? (
                shown
              ) : (
                <WriteButton
                  type="button"
                  variant={UIVariant.GHOST}
                  size={UISize.XSMALL}
                  aria-label={`${row.name} ${text}, ${formatDay(day)}`}
                  onClick={() => onChoose(each)}
                >
                  {shown}
                </WriteButton>
              );
            },
          })),
        ])}
      />
    </TableCard>
  );
};

/** Ölçümler ve tahliller of a file: how a measure goes, then what was read on which day. */
const MeasureCards = ({
  client,
  onEnter,
  onChanged,
}: {
  readonly client: Named;
  readonly onEnter: (kind: MeasureKind) => void;
  readonly onChanged: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [chosen, setChosen] = useState<Measured | null>(null);
  const [isRemoving, setRemoving] = useState(false);
  const load = useLoad(
    () =>
      call<{ rows: readonly Measured[]; hasLab: boolean }>(
        "forms.measure.list",
        { client: client.id }
      ),
    [client.id]
  );
  const { rows = [], hasLab = false } = load.data ?? {};
  const of = (kind: MeasureKind): readonly Measured[] =>
    rows.filter((row) => row.kind === kind);
  return (
    <PatternState
      isLoading={load.data === null}
      error={load.error}
      onRetry={load.reload}
      skeletonRows={3}
    >
      <Course rows={of("measure")} />
      {(["measure", ...(hasLab ? ["lab"] : [])] as MeasureKind[]).map(
        (kind) => (
          <MeasureTable
            key={kind}
            kind={kind}
            rows={of(kind)}
            onEnter={() => onEnter(kind)}
            onChoose={setChosen}
          />
        )
      )}
      {chosen !== null && !isRemoving && (
        <MeasurementDialog
          client={client}
          row={chosen}
          onClose={() => setChosen(null)}
          onSaved={onChanged}
          onRemove={() => setRemoving(true)}
        />
      )}
      {chosen !== null && isRemoving && (
        <ConfirmDialog
          isOpen
          variant="destructive"
          title={`${chosen.name} silinsin mi?`}
          description={`${formatDay(chosen.measured_on)} tarihli ${measureText(chosen.value, chosen.unit)} silinir; ondan hesaplananlar da değişir.`}
          confirmLabel="Sil"
          onClose={() => {
            setRemoving(false);
            setChosen(null);
          }}
          onConfirm={() =>
            act(async () => {
              await call("forms.measure.remove", {
                id: chosen.id,
                version: chosen.version,
              });
              toast.success("Silindi.");
              onChanged();
            })
          }
        />
      )}
    </PatternState>
  );
};

export { MeasureCards };
