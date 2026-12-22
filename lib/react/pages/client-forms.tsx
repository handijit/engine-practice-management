import { formatDateTime, formatDay } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
import {
  PatternState,
  TableCard,
  useNavigation,
  WriteButton,
} from "@handijitcom/app-kit/react";
import type { ResponseRow } from "@handijitcom/domain-dynamic-form";
import {
  ConfirmDialog,
  DataTable,
  StatusBadge,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import {
  MeasurementDialog,
  measureText,
  rangeText,
} from "../dialogs/measurement";
import type { Measured } from "../dialogs/measurement";
import { act, useEngine } from "../kit";
import type { Named } from "../kit";
import type { Route } from "../routes";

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

/** Formlar ve ölçümler: what was filled in and what was measured. */
const FormsTab = ({
  client,
  onFill,
  onMeasure,
  onChanged,
}: {
  readonly client: Named;
  readonly onFill: () => void;
  readonly onMeasure: () => void;
  readonly onChanged: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const [chosen, setChosen] = useState<Measured | null>(null);
  const [isRemoving, setRemoving] = useState(false);
  const forms = useLoad(
    () =>
      call<{ rows: readonly ResponseRow[] }>("forms.response.list", {
        client: client.id,
      }),
    [client.id]
  );
  const measures = useLoad(
    () =>
      call<{ rows: readonly Measured[] }>("forms.measure.list", {
        client: client.id,
      }),
    [client.id]
  );
  const { days, lines } = seriesOf(measures.data?.rows ?? []);
  return (
    <>
      <TableCard
        title="Formlar"
        toolbar={
          <WriteButton
            type="button"
            variant={UIVariant.SECONDARY}
            onClick={onFill}
          >
            Form doldur
          </WriteButton>
        }
      >
        <DataTable<ResponseRow>
          label="Formlar"
          rows={[...(forms.data?.rows ?? [])]}
          getRowKey={(row) => row.id}
          isLoading={forms.isLoading}
          error={forms.error}
          emptyMessage="Henüz doldurulmuş form yok."
          onRowActivate={(row) =>
            navigation.navigate({ view: "form", id: row.id })
          }
          columns={[
            {
              key: "name",
              label: "Form",
              isAlwaysVisible: true,
              render: (row) => row.templateName,
            },
            {
              key: "at",
              label: "Tarih",
              render: (row) => formatDateTime(row.filledAt),
            },
            {
              key: "state",
              label: "Durum",
              render: (row) =>
                row.completedAt === null ? (
                  <StatusBadge tone="warning">Yarım</StatusBadge>
                ) : (
                  <StatusBadge tone="success">Tamamlandı</StatusBadge>
                ),
            },
          ]}
        />
      </TableCard>
      <TableCard
        title="Ölçümler"
        toolbar={
          <WriteButton
            type="button"
            variant={UIVariant.SECONDARY}
            onClick={onMeasure}
          >
            Ölçüm gir
          </WriteButton>
        }
        {...(lines.length === 0
          ? {}
          : {
              footer: `Son ${String(days.length)} ölçüm günü. Değere basınca düzeltilir ya da silinir; hesaplananlar kendiliğinden değişir.`,
            })}
      >
        <PatternState
          isLoading={measures.data === null}
          error={measures.error}
          onRetry={measures.reload}
          skeletonRows={3}
        >
          <DataTable<Series>
            label="Ölçümler"
            rows={lines}
            getRowKey={(row) => row.key}
            emptyMessage="Henüz ölçüm yok."
            columns={[
              {
                key: "name",
                label: "Ölçüm",
                isAlwaysVisible: true,
                render: (row) => row.name,
              },
              {
                key: "range",
                label: "Referans",
                render: (row) => row.range ?? "–",
              },
              ...days.map((day) => ({
                key: day,
                label: formatDay(day),
                isNumeric: true,
                render: (row: Series) => {
                  const each = row.byDay.get(day);
                  if (each === undefined) return "–";
                  const text = measureText(
                    each.value,
                    row.unit,
                    each.is_computed
                  );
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
                      onClick={() => setChosen(each)}
                    >
                      {shown}
                    </WriteButton>
                  );
                },
              })),
            ]}
          />
        </PatternState>
      </TableCard>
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
          title={`${chosen.name} ölçümü silinsin mi?`}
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
              toast.success("Ölçüm silindi.");
              onChanged();
            })
          }
        />
      )}
    </>
  );
};

export { FormsTab };
