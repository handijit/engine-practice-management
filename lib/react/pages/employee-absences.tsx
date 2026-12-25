import { formatDay, todayIso } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
import {
  TableCard,
  WriteButton,
  WriteFormDialog,
} from "@handijitcom/app-kit/react";
import {
  DataTable,
  dateCell,
  DateField,
  Field,
  FormGrid,
  FormGridItem,
  Input,
  textCell,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { act, RowButton, sayError, unfilled, useEngine, useSave } from "../kit";
import type { Named, Page } from "../kit";

/** A day, or hours of it, a person is away (`staff.absence.list`). */
type Absence = {
  readonly id: string;
  readonly version: number;
  readonly date: string;
  readonly start: string | null;
  readonly end: string | null;
  readonly note: string | null;
};

/** İzin yaz: the days, or the hours of a day, nobody is booked with this person. */
const AbsenceDialog = ({
  staff,
  onClose,
  onDone,
}: {
  readonly staff: Named;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [form, setForm] = useState({
    from: todayIso(),
    to: todayIso(),
    start: "",
    end: "",
    note: "",
  });
  const save = useSave(["from", "to", "start", "end"]);
  const change = (patch: Partial<typeof form>): void =>
    setForm((now) => ({ ...now, ...patch }));
  const { from, to, start, end, note } = form;
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`İzin yaz · ${staff.name}`}
      submitLabel="İzni kaydet"
      isSubmitting={save.isSaving}
      error={save.error}
      onSubmit={async () => {
        let appointments = 0;
        const isDone = await save.run(async () => {
          ({ appointments } = await call<{ appointments: number }>(
            "staff.absence.add",
            {
              staff: staff.id,
              from,
              to,
              start: start || null,
              end: end || null,
              note: note.trim() || null,
            }
          ));
        }, [
          ...unfilled("from", from, "İlk günü yazın."),
          ...unfilled("to", to, "Son günü yazın."),
          ...(from !== "" && to !== "" && to < from
            ? [{ field: "to", message: "Son gün ilk günden önce olamaz." }]
            : []),
          ...(start !== "" && end === ""
            ? [{ field: "end", message: "Bitiş saatini de yazın." }]
            : []),
          ...(start === "" && end !== ""
            ? [{ field: "start", message: "Başlangıç saatini de yazın." }]
            : []),
          ...(start !== "" && end !== "" && end <= start
            ? [{ field: "end", message: "Bitiş başlangıçtan sonra olmalı." }]
            : []),
        ]);
        if (!isDone) return;
        toast.success(
          "İzin yazıldı.",
          appointments === 0
            ? undefined
            : {
                description: `O günlerde ${String(appointments)} randevusu var; Takvim'den başka saate alın.`,
              }
        );
        onDone();
      }}
      size="standard"
      testId="absence-dialog"
    >
      <FormGrid>
        <FormGridItem span={6}>
          <Field label="İlk gün" isRequired error={save.fieldError("from")}>
            {(props) => (
              <DateField
                {...props}
                value={from}
                onChange={(event) => change({ from: event.target.value })}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={6}>
          <Field label="Son gün" isRequired error={save.fieldError("to")}>
            {(props) => (
              <DateField
                {...props}
                min={from}
                value={to}
                onChange={(event) => change({ to: event.target.value })}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={6}>
          <Field
            label="Başlangıç saati"
            hint="Boş bırakılırsa bütün gün."
            error={save.fieldError("start")}
          >
            {(props) => (
              <Input
                {...props}
                type="time"
                value={start}
                onChange={(event) => change({ start: event.target.value })}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={6}>
          <Field label="Bitiş saati" error={save.fieldError("end")}>
            {(props) => (
              <Input
                {...props}
                type="time"
                value={end}
                onChange={(event) => change({ end: event.target.value })}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={12}>
          <Field label="Not">
            {(props) => (
              <Input
                {...props}
                maxLength={200}
                value={note}
                onChange={(event) => change({ note: event.target.value })}
              />
            )}
          </Field>
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** İzinler: the days a person is away from today on; Takvim offers none of them. */
const AbsencesTab = ({ staff }: { readonly staff: Named }): ReactElement => {
  const { call } = useEngine();
  const [isAdding, setAdding] = useState(false);
  const load = useLoad(
    () =>
      call<Pick<Page<Absence>, "rows">>("staff.absence.list", {
        staff: staff.id,
      }),
    [staff.id]
  );
  /** A cell of a row: the row is written whole, as "İzin yaz" writes it. */
  const saveCell =
    (key: "date" | "end" | "note" | "start") =>
    async (row: Absence, value: string | null): Promise<string | null> => {
      try {
        const { id, version, date, start, end, note } = row;
        const { appointments } = await call<{ appointments: number }>(
          "staff.absence.save",
          {
            staff: staff.id,
            id,
            version,
            date,
            start,
            end,
            note,
            [key]: value === "" ? null : value,
          }
        );
        if (key !== "note" && appointments > 0)
          toast.info(
            `O saatlerde ${String(appointments)} randevusu var; Takvim'den başka saate alın.`
          );
        load.reload();
        return null;
      } catch (cause) {
        return sayError(cause);
      }
    };
  /** An hour of a day away for part of it; a whole day has none. */
  const hour = (key: "end" | "start", label: string, none: string) => ({
    key,
    label,
    render: (row: Absence) => row[key] ?? none,
    edit: dateCell<Absence>({
      type: "time",
      value: (row) => row[key],
      canEdit: (row) => row.start !== null,
      onSave: saveCell(key),
    }),
  });
  return (
    <>
      <TableCard
        title="İzinler"
        toolbar={
          <WriteButton
            type="button"
            isNew
            variant={UIVariant.SECONDARY}
            size={UISize.SMALL}
            onClick={() => setAdding(true)}
          >
            İzin yaz
          </WriteButton>
        }
      >
        <DataTable<Absence>
          label="İzinler"
          rows={[...(load.data?.rows ?? [])]}
          isLoading={load.isLoading && load.data === null}
          {...(load.error === null ? {} : { error: load.error })}
          getRowKey={(row) => row.id}
          emptyMessage="Bugünden sonrası için izin yok."
          columns={[
            {
              key: "date",
              label: "Gün",
              isAlwaysVisible: true,
              render: (row) => formatDay(row.date),
              edit: dateCell<Absence>({
                value: (row) => row.date,
                min: todayIso(),
                onSave: saveCell("date"),
              }),
            },
            hour("start", "Başlangıç", "Bütün gün"),
            hour("end", "Bitiş", "–"),
            {
              key: "note",
              label: "Not",
              render: (row) => row.note ?? "–",
              edit: textCell<Absence>({
                value: (row) => row.note ?? "",
                maxLength: 200,
                onSave: saveCell("note"),
              }),
            },
            {
              key: "actions",
              srLabel: "İşlemler",
              isAlwaysVisible: true,
              isPrintHidden: true,
              render: (row) => (
                <RowButton
                  label="Sil"
                  onClick={() =>
                    void act(async () => {
                      await call("staff.absence.remove", {
                        id: row.id,
                        version: row.version,
                      });
                      toast.success("İzin silindi.");
                      load.reload();
                    })
                  }
                />
              ),
            },
          ]}
        />
      </TableCard>
      {isAdding && (
        <AbsenceDialog
          staff={staff}
          onClose={() => setAdding(false)}
          onDone={() => {
            setAdding(false);
            load.reload();
          }}
        />
      )}
    </>
  );
};

export { AbsencesTab };
