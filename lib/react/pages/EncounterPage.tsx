import { closed, rowActions } from "../cells";
import { withAlertNote } from "../alert-note";
import { formatDateTime, formatDay, todayIso } from "@handijitcom/app-kit";
import { ReasonDialog, useLoad } from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  RecordPage,
  Reference,
  TableCard,
  useNavigation,
  WriteButton,
  WriteFormDialog,
  LeaveQuestion,
} from "@handijitcom/app-kit/react";
import type { RecordAction } from "@handijitcom/app-kit/react";
import type { ResponseRow } from "@handijitcom/domain-dynamic-form";
import {
  Alert,
  Button,
  DataTable,
  DateField,
  Field,
  FormGrid,
  FormGridItem,
  Input,
  ReadOnlyValue,
  Select,
  selectCell,
  StatusBadge,
  textCell,
  Textarea,
  Timeline,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { StatusTone } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { useAutosave } from "../autosave";
import { BookingDialog } from "../dialogs/booking";
import { CollectFor } from "../dialogs/collect";
import { CancelDialog } from "../dialogs/cancel";
import { EncounterCloseDialog } from "../dialogs/encounter-close";
import {
  MeasurementDialog,
  measureText,
  rangeText,
} from "../dialogs/measurement";
import { StartFormDialog } from "../dialogs/start-form";
import {
  act,
  capital,
  RecordChoice,
  unfilled,
  useEngine,
  useOpen,
  useSave,
} from "../kit";
import type { Named, Row } from "../kit";
import type { Route } from "../routes";
import { useSlots } from "../slots";
import { quantityText } from "../stock";

type Diagnosis = {
  readonly system: "free" | "icd10";
  readonly code: string;
  readonly text: string;
  readonly rank: "primary" | "secondary";
  readonly chronicGroup: string;
};
const RANKS: { value: Diagnosis["rank"]; label: string }[] = [
  { value: "primary", label: "Ana" },
  { value: "secondary", label: "Ek" },
];
type Medication = {
  readonly name: string;
  readonly dose: string;
  readonly usage: string;
  readonly duration: string;
};
type Notes = {
  readonly kind: string;
  readonly complaint: string;
  readonly findings: string;
  readonly privateNote: string;
  readonly summary: string;
  readonly nextControlOn: string | null;
  readonly diagnoses: readonly Diagnosis[];
  readonly medications: readonly Medication[];
};
/** `encounters.get`. */
type Encounter = Notes & {
  readonly id: string;
  readonly version: number;
  readonly client: string;
  readonly clientName: string;
  readonly alert: string;
  readonly group: string | null;
  readonly staff: string;
  readonly staffName: string;
  readonly startedAt: string;
  readonly day: string;
  /** An animal's last weight up to that day. */
  readonly weight: {
    readonly value: number;
    readonly unit: string;
    readonly on: string;
  } | null;
  readonly closedAt: string | null;
  readonly isLocked: boolean;
  readonly status: "cancelled" | "closed" | "open";
  readonly statusLabel: string;
  readonly services: readonly {
    readonly service: string;
    readonly serviceName: string;
    readonly quantity: number;
    readonly covered: number;
  }[];
  readonly visit: {
    readonly service: string;
    readonly serviceName: string;
    readonly planItem: string | null;
  } | null;
  readonly others: readonly {
    readonly id: string;
    readonly name: string;
    readonly status: string;
  }[];
  readonly responses: readonly ResponseRow[];
  readonly measurements: readonly {
    readonly id: string;
    readonly name: string;
    readonly unit: string;
    readonly qualifier: string;
    readonly value: number;
    readonly ref_low: number | null;
    readonly ref_high: number | null;
  }[];
  readonly addenda: readonly {
    readonly id: string;
    readonly text: string;
    readonly reason: string;
    readonly at: string;
    readonly staffName: string;
  }[];
};
type Debt = {
  readonly account: string;
  readonly open: number;
  readonly charges: readonly {
    readonly charge: string;
    readonly amount: number;
  }[];
};

const TONES: Readonly<Record<Encounter["status"], StatusTone>> = {
  open: "info",
  closed: "success",
  cancelled: "neutral",
};
const notesOf = ({
  kind,
  complaint,
  findings,
  privateNote,
  summary,
  nextControlOn,
  diagnoses,
  medications,
}: Notes): Notes => ({
  kind,
  complaint,
  findings,
  privateNote,
  summary,
  nextControlOn,
  diagnoses: diagnoses.map(({ system, code, text, rank, chronicGroup }) => ({
    system,
    code,
    text,
    rank,
    chronicGroup,
  })),
  medications: medications.map(({ name, dose, usage, duration }) => ({
    name,
    dose,
    usage,
    duration,
  })),
});

/** As it is written: a medicine's row nobody filled is not one. */
const writtenOf = ({ medications, ...notes }: Notes): Notes => ({
  ...notes,
  medications: medications.filter(({ dose, name, usage }) =>
    [name, dose, usage].some((part) => part.trim() !== "")
  ),
});
const NEW_MEDICATION: Medication = {
  name: "",
  dose: "",
  usage: "",
  duration: "",
};

/** The ten or so words of a long text. */
/** A note's box grows with what is written, so that its headings are seen together. */
const NOTE_ROWS = { least: 4, most: 16 } as const;
const rowsOf = (text: string): number =>
  Math.min(NOTE_ROWS.most, Math.max(NOTE_ROWS.least, text.split("\n").length));

const Long = ({
  label,
  value,
  onChange,
  hint,
}: {
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly hint?: string;
}): ReactElement => (
  <Field label={label} hint={hint}>
    {(props) => (
      <Textarea
        {...props}
        rows={rowsOf(value)}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    )}
  </Field>
);

type EditorProps = {
  readonly notes: Notes;
  /** A part that stands on what is written now is given as a function of it. */
  readonly set: (
    part: Partial<Notes> | ((now: Notes) => Partial<Notes>)
  ) => void;
  readonly isDisabled: boolean;
};

/** A finished encounter's note, to be read. */
const NotesRead = ({ notes }: Pick<EditorProps, "notes">): ReactElement => {
  const { term } = useEngine();
  const value = (label: string, text: string, span: 6 | 12): ReactElement => (
    <FormGridItem span={span}>
      <ReadOnlyValue
        label={label}
        value={
          text === "" ? "–" : <span className="hd-practice-text">{text}</span>
        }
      />
    </FormGridItem>
  );
  return (
    <FormGrid>
      {value("Tür", notes.kind, 6)}
      {value(
        term("control.next"),
        notes.nextControlOn === null ? "" : formatDay(notes.nextControlOn),
        6
      )}
      {value(term("complaint"), notes.complaint, 12)}
      {value(term("findings"), notes.findings, 12)}
      {value("Özel not", notes.privateNote, 12)}
      {value("Paylaşılacak özet", notes.summary, 12)}
    </FormGrid>
  );
};

/** Not: what was said and seen; the private note apart from what may be shared. */
const NotesCard = ({
  client,
  notes,
  set,
}: Omit<EditorProps, "isDisabled"> & {
  readonly client: string;
}): ReactElement => {
  const { lower, profile, term } = useEngine();
  const { noteTools } = useSlots();
  const kinds = [...new Set([...profile.lists.encounterKinds, notes.kind])];
  return (
    <FormGrid>
      <FormGridItem span={6}>
        <Field label="Tür">
          {({ id }) => (
            <Select<string>
              id={id}
              label="Tür"
              options={kinds.map((kind) => ({ value: kind, label: kind }))}
              value={notes.kind}
              onChange={(kind) => set({ kind })}
            />
          )}
        </Field>
      </FormGridItem>
      <FormGridItem span={6}>
        <Field label={term("control.next")}>
          {(props) => (
            <DateField
              {...props}
              min={todayIso()}
              value={notes.nextControlOn ?? ""}
              onChange={(event) =>
                set({ nextControlOn: event.target.value || null })
              }
            />
          )}
        </Field>
      </FormGridItem>
      <FormGridItem span={12}>
        <Long
          label={term("complaint")}
          value={notes.complaint}
          onChange={(complaint) => set({ complaint })}
        />
      </FormGridItem>
      <FormGridItem span={12}>
        <Long
          label={term("findings")}
          value={notes.findings}
          onChange={(findings) => set({ findings })}
        />
      </FormGridItem>
      <FormGridItem span={12}>
        {noteTools?.({
          client,
          // What is written stays; a ready text goes under it.
          onInsert: (text) =>
            set((now) => ({
              privateNote: [now.privateNote.trimEnd(), text]
                .filter(Boolean)
                .join("\n\n"),
            })),
        })}
        <Long
          label="Özel not"
          hint="Çıktıya ve aramaya girmez."
          value={notes.privateNote}
          onChange={(privateNote) => set({ privateNote })}
        />
      </FormGridItem>
      <FormGridItem span={12}>
        <Long
          label="Paylaşılacak özet"
          hint={`Bilgi notunda ve ${lower("encounter")} föyünde yazdırılır.`}
          value={notes.summary}
          onChange={(summary) => set({ summary })}
        />
      </FormGridItem>
    </FormGrid>
  );
};

/** Tanı ve ilaç (only Tanı where no medicine is written): from the practice's own list, or as it is typed. */
const ClinicalCard = ({
  notes: { diagnoses, medications },
  set,
  isDisabled,
  weight,
}: EditorProps & Pick<Encounter, "weight">): ReactElement => {
  const { call, profile, term } = useEngine();
  // The doctor writes the dose; the weight only stands beside it.
  const weighed =
    profile.clients !== "animals"
      ? ""
      : weight === null
        ? " · Kilosu yazılmamış"
        : ` · Kilo ${quantityText(weight.value)} ${weight.unit} (${formatDay(weight.on)})`;
  const [typed, setTyped] = useState("");
  const add = (diagnosis: Pick<Diagnosis, "code" | "system" | "text">): void =>
    set((now) => ({
      diagnoses: [
        ...now.diagnoses,
        {
          ...diagnosis,
          rank: now.diagnoses.length === 0 ? "primary" : "secondary",
          chronicGroup: "",
        },
      ],
    }));
  const rewrite = (index: number, part: Partial<Diagnosis>): void =>
    set({
      diagnoses: diagnoses.map((each, at) =>
        at === index ? { ...each, ...part } : each
      ),
    });
  const change = (index: number, part: Partial<Medication>): void =>
    set({
      medications: medications.map((each, at) =>
        at === index ? { ...each, ...part } : each
      ),
    });
  const removeButton = (onClick: () => void) => (
    <Button
      type="button"
      variant={UIVariant.GHOST}
      size={UISize.XSMALL}
      onClick={onClick}
    >
      Çıkar
    </Button>
  );
  return (
    <>
      {!isDisabled && (
        <ContentCard title={`${term("diagnosisCode")} ekle`}>
          <FormGrid>
            <FormGridItem span={6}>
              <RecordChoice
                key={diagnoses.length}
                channel="forms.code"
                label="Listeden"
                placeholder="Kod ya da ad"
                value={null}
                onChange={(chosen) => {
                  if (chosen !== null)
                    void act(async () => {
                      const row = await call<Row>("forms.code:get", chosen.id);
                      add({
                        system: "icd10",
                        code: String(row["code"] ?? ""),
                        text: String(row["text"] ?? chosen.name),
                      });
                    });
                }}
              />
            </FormGridItem>
            <FormGridItem span={6}>
              <Field label="Listede yoksa yazıp Enter'a basın">
                {(props) => (
                  <Input
                    {...props}
                    value={typed}
                    onChange={(event) => setTyped(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key !== "Enter" || typed.trim() === "") return;
                      event.preventDefault();
                      add({ system: "free", code: "", text: typed.trim() });
                      setTyped("");
                    }}
                  />
                )}
              </Field>
            </FormGridItem>
          </FormGrid>
        </ContentCard>
      )}
      <TableCard title={term("diagnosisCode.plural")}>
        <DataTable<Diagnosis & { readonly index: number }>
          label={term("diagnosisCode.plural")}
          rows={diagnoses.map((each, index) => ({ ...each, index }))}
          getRowKey={({ index }) => String(index)}
          emptyMessage="Yazılmış tanı yok."
          columns={[
            {
              key: "text",
              label: term("diagnosisCode"),
              isAlwaysVisible: true,
              render: ({ code, text }) =>
                [code, text].filter(Boolean).join(" · "),
              // A code's own name is the list's; what was typed is typed again.
              edit: textCell<Diagnosis & { readonly index: number }>({
                value: ({ text }) => text,
                canEdit: ({ system }) => !isDisabled && system === "free",
                onSave: ({ index }, text) => {
                  if (text === "") return "Tanıyı yazın.";
                  rewrite(index, { text });
                  return null;
                },
              }),
            },
            {
              key: "rank",
              label: "Öncelik",
              render: ({ rank }) => (rank === "primary" ? "Ana" : "Ek"),
              edit: selectCell<
                Diagnosis & { readonly index: number },
                Diagnosis["rank"]
              >({
                options: RANKS,
                value: ({ rank }) => rank,
                canEdit: () => !isDisabled,
                onSave: ({ index }, rank) => {
                  if (rank !== null) rewrite(index, { rank });
                },
              }),
            },
            ...(isDisabled
              ? []
              : [
                  {
                    ...rowActions,
                    render: ({ index }: { readonly index: number }) =>
                      removeButton(() =>
                        set({
                          diagnoses: diagnoses.filter((_, at) => at !== index),
                        })
                      ),
                  },
                ]),
          ]}
        />
      </TableCard>
      {profile.hasMedicines && (
        <TableCard
          title={`İlaçlar${weighed}`}
          toolbar={
            isDisabled ? undefined : (
              <WriteButton
                type="button"
                variant={UIVariant.SECONDARY}
                onClick={() =>
                  set({ medications: [...medications, NEW_MEDICATION] })
                }
              >
                İlaç ekle
              </WriteButton>
            )
          }
        >
          <DataTable<Medication & { readonly index: number }>
            label="İlaçlar"
            rows={medications.map((each, index) => ({ ...each, index }))}
            getRowKey={({ index }) => String(index)}
            emptyMessage="Yazılmış ilaç yok."
            columns={[
              ...(
                [
                  ["name", "İlaç"],
                  ["dose", "Doz"],
                  ["usage", "Kullanım"],
                  ["duration", "Süre"],
                ] as const
              ).map(([key, label]) => ({
                key,
                label,
                isAlwaysVisible: true,
                render: (row: Medication & { readonly index: number }) =>
                  isDisabled ? (
                    row[key] || "–"
                  ) : (
                    <Input
                      aria-label={`${label}, ${String(row.index + 1)}. satır`}
                      value={row[key]}
                      onChange={(event) =>
                        change(row.index, { [key]: event.target.value })
                      }
                    />
                  ),
              })),
              ...(isDisabled
                ? []
                : [
                    {
                      ...rowActions,
                      render: ({ index }: { readonly index: number }) =>
                        removeButton(() =>
                          set({
                            medications: medications.filter(
                              (_, at) => at !== index
                            ),
                          })
                        ),
                    },
                  ]),
            ]}
          />
        </TableCard>
      )}
    </>
  );
};

/** Ek not: to a closed encounter, with who writes it and why. */
const AddendumDialog = ({
  encounter,
  staff: first,
  onClose,
  onDone,
}: {
  readonly encounter: string;
  readonly staff: Named;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call, term } = useEngine();
  const [staff, setStaff] = useState<Named | null>(first);
  const [text, setText] = useState("");
  const [reason, setReason] = useState("");
  const save = useSave(["staff", "text", "reason"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Ek not yaz"
      submitLabel="Ek notu yaz"
      isSubmitting={save.isSaving}
      isDirty={text !== ""}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(
          () =>
            call("encounters.addendum", {
              encounter,
              staff: staff?.id,
              text,
              reason,
            }),
          [
            ...unfilled("staff", staff?.id ?? "", "Kimin yazdığını seçin."),
            ...unfilled("text", text, "Notu yazın."),
            ...unfilled("reason", reason, "Nedenini yazın."),
          ]
        );
        if (!isDone) return;
        toast.success("Ek not yazıldı.");
        onDone();
      }}
      size="standard"
      testId="addendum-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <RecordChoice
            channel="staff.employee"
            label={term("staff")}
            value={staff}
            onChange={setStaff}
            error={save.fieldError("staff")}
            isRequired
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <Field label="Not" isRequired error={save.fieldError("text")}>
            {(props) => (
              <Textarea
                {...props}
                rows={4}
                value={text}
                onChange={(event) => setText(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={12}>
          <Field
            label="Neden sonradan yazılıyor"
            isRequired
            error={save.fieldError("reason")}
          >
            {(props) => (
              <Input
                {...props}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

type Dialog =
  | "addendum"
  | "book"
  | "cancel"
  | "close"
  | "collect"
  | "fill"
  | "measure"
  | "reopen";

/** Görüşme: written while the person is there, closed with what was done, then paid. */
const EncounterPage = ({
  id,
  tab = "notes",
}: {
  readonly id: string;
  readonly tab?: string;
}): ReactElement => {
  const { call, print, profile, term } = useEngine();
  const navigation = useNavigation<Route>();
  const open = useOpen();
  const slots = useSlots();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [sectorDialog, setSectorDialog] = useState<string | null>(null);
  const save = useSave();
  const load = useLoad(async () => {
    const [encounter, debt] = await Promise.all([
      call<Encounter>("encounters.get", { encounter: id }),
      call<Debt | null>("billing.encounter.debt", { encounter: id }),
    ]);
    return { encounter, debt };
  }, [id]);
  const encounter = load.data?.encounter ?? null;
  const debt = load.data?.debt ?? null;
  const isOpen = encounter?.status === "open";
  const draft = useAutosave<Notes>({
    isOn: isOpen,
    onSaved: load.reload,
    read:
      encounter === null
        ? null
        : { version: encounter.version, value: notesOf(encounter) },
    save,
    send: async (written, version) =>
      (
        await call<{ version: number }>("encounters.save", {
          encounter: id,
          version,
          ...written,
        })
      ).version,
    toWrite: writtenOf,
  });
  const { isDirty, keep, set, value: notes } = draft;
  // A dialog opened right after a save waits for what was saved: it opens on the encounter as it is.
  const opened = load.isLoading ? null : dialog;
  const close = (): void => setDialog(null);
  const changed = (): void => {
    close();
    load.reload();
  };
  const written = (content: ReactElement): ReactElement => (
    <div className="hd-practice-stack" onBlur={draft.onBlur}>
      {content}
    </div>
  );
  /** The next act stands on what is kept, not on what is only typed. */
  const after = (next: Dialog) => (): Promise<void> =>
    keep().then((isKept) => {
      if (isKept) setDialog(next);
    });
  const foot = isOpen ? (
    <>
      {save.error !== null && <Alert tone="danger">{save.error}</Alert>}
      <span className="hd-practice-actions hd-practice-actions--end">
        <span className="hd-practice-hint">
          Yazdıklarınız kendiliğinden kaydedilir.
        </span>
        <WriteButton
          type="button"
          variant={UIVariant.SECONDARY}
          disabled={!isDirty}
          isLoading={save.isSaving}
          onClick={() =>
            keep().then((isKept) => {
              if (isKept) toast.success("Kaydedildi.");
            })
          }
        >
          Kaydet
        </WriteButton>
      </span>
    </>
  ) : null;
  const action = (
    label: string,
    onSelect: RecordAction["onSelect"],
    more: Partial<RecordAction> = {}
  ): RecordAction => ({ id: label, label, isWrite: true, onSelect, ...more });
  const paper = (label: string, output: string): RecordAction =>
    action(
      label,
      () =>
        keep().then(async (isKept) => {
          if (isKept) await print({ output, record: id });
        }),
      { isWrite: false }
    );
  const actions: readonly RecordAction[] =
    encounter === null
      ? []
      : [
          paper("Bilgi notunu yazdır", "info-note"),
          ...(profile.hasMedicines
            ? [paper("Reçete notunu yazdır", "prescription-note")]
            : []),
          paper(`${term("encounter")} föyünü yazdır`, "session-sheet"),
          ...(encounter.status === "cancelled"
            ? []
            : (slots.encounterActions ?? []).map((each) =>
                action(each.label, () =>
                  keep().then((isKept) => {
                    if (isKept) setSectorDialog(each.id);
                  })
                )
              )),
          ...(isOpen
            ? [
                action("Form doldur", after("fill")),
                action("Ölçüm gir", after("measure")),
                ...(encounter.others.length === 0
                  ? []
                  : [
                      action(
                        `${capital(term("findings.acc"))} gruptaki herkese yaz`,
                        () =>
                          act(async () => {
                            if (!(await keep())) return;
                            await call("encounters.shared.save", {
                              encounter: id,
                              findings: notes?.findings ?? "",
                            });
                            load.reload();
                            toast.success(
                              `${term("findings")} gruptaki herkese yazıldı.`
                            );
                          })
                      ),
                    ]),
                action("İptal et", () => setDialog("cancel"), {
                  isDanger: true,
                }),
              ]
            : encounter.status === "closed"
              ? [
                  action("Randevu ver", () => setDialog("book")),
                  action("Ek not yaz", () => setDialog("addendum")),
                  ...(encounter.isLocked
                    ? []
                    : [
                        action("Yeniden aç", () => setDialog("reopen")),
                        action("İptal et", () => setDialog("cancel"), {
                          isDanger: true,
                        }),
                      ]),
                ]
              : [
                  action("İptali geri al", () =>
                    act(async () => {
                      await call("encounters.restore", { encounter: id });
                      load.reload();
                      toast.success(`${term("encounter")} geri geldi.`);
                    })
                  ),
                ]),
        ];
  const client = {
    id: encounter?.client ?? "",
    name: encounter?.clientName ?? "",
  };
  return (
    <>
      <LeaveQuestion isDirty={isDirty} />
      <RecordPage
        title={
          encounter === null
            ? term("encounter")
            : `${client.name} · ${encounter.kind}`
        }
        {...(encounter === null
          ? {}
          : {
              status: {
                label: encounter.statusLabel,
                tone: TONES[encounter.status],
              },
              meta: (
                <>
                  {formatDateTime(encounter.startedAt)}
                  {" · "}
                  <Reference
                    text={encounter.staffName}
                    onOpen={open("employee", encounter.staff)}
                  />
                  {encounter.others.map((other) => (
                    <span key={other.id}>
                      {" · "}
                      <Reference
                        text={other.name}
                        onOpen={open("encounter", other.id)}
                      />
                    </span>
                  ))}
                </>
              ),
            })}
        back={{
          label: client.name || term("client"),
          onClick: () =>
            navigation.navigate({
              view: "client",
              id: client.id,
              tab: "encounters",
            }),
        }}
        reference={
          encounter === null ? term("encounter") : formatDay(encounter.day)
        }
        {...(isOpen
          ? {
              nextStep: {
                label: "Bitir",
                isWrite: true,
                onClick: after("close"),
              },
            }
          : encounter?.status === "closed" && debt !== null
            ? {
                nextStep: {
                  label: "Tahsil et",
                  isWrite: true,
                  onClick: () => setDialog("collect"),
                },
              }
            : {})}
        actions={actions}
        activeTabId={tab}
        onTabChange={(to) =>
          navigation.replace({ view: "encounter", id, tab: to })
        }
        isLoading={load.isLoading && encounter === null}
        error={load.error}
        onRetry={load.reload}
        testId="encounter"
        tabs={withAlertNote(encounter?.alert, [
          {
            id: "notes",
            label: "Not",
            frame: "cards",
            content:
              encounter === null || notes === null
                ? null
                : written(
                    <>
                      <ContentCard>
                        {encounter.isLocked && (
                          <Alert tone="info">
                            Kapanalı 24 saat geçti; değişmez. Eklenecek bir şey
                            varsa Diğer işlemler&apos;den ek not yazın.
                          </Alert>
                        )}
                        {isOpen ? (
                          <NotesCard
                            client={client.id}
                            notes={notes}
                            set={set}
                          />
                        ) : (
                          <NotesRead notes={notes} />
                        )}
                        {foot}
                      </ContentCard>
                      {encounter.addenda.length > 0 && (
                        <ContentCard title="Ek notlar">
                          <Timeline
                            label="Ek notlar"
                            events={encounter.addenda.map((each) => ({
                              id: each.id,
                              title: each.text,
                              time: formatDateTime(each.at),
                              description: `${each.staffName} · ${each.reason}`,
                              status: "done",
                            }))}
                          />
                        </ContentCard>
                      )}
                    </>
                  ),
          },
          ...(profile.isModuleOn("diagnoses")
            ? [
                {
                  id: "clinical",
                  label: profile.hasMedicines ? "Tanı ve ilaç" : "Tanı",
                  frame: "cards" as const,
                  content:
                    notes === null
                      ? null
                      : written(
                          <>
                            <ClinicalCard
                              notes={notes}
                              set={set}
                              isDisabled={!isOpen}
                              weight={encounter?.weight ?? null}
                            />
                            {foot !== null && <ContentCard>{foot}</ContentCard>}
                          </>
                        ),
                },
              ]
            : []),
          ...(encounter === null ? [] : (slots.encounterTabs ?? [])).map(
            ({ render, ...slot }) => ({
              ...slot,
              frame: "cards" as const,
              content: render({ id, client: client.id }),
            })
          ),
          {
            id: "records",
            label: "Formlar ve ölçümler",
            frame: "cards",
            content:
              encounter === null ? null : (
                <>
                  <TableCard
                    title="Formlar"
                    toolbar={
                      isOpen ? (
                        <WriteButton
                          type="button"
                          isNew
                          variant={UIVariant.SECONDARY}
                          onClick={after("fill")}
                        >
                          Form doldur
                        </WriteButton>
                      ) : undefined
                    }
                  >
                    <DataTable<ResponseRow>
                      label="Formlar"
                      rows={[...encounter.responses]}
                      getRowKey={(row) => row.id}
                      emptyMessage="Bu görüşmede doldurulmuş form yok."
                      onRowActivate={(row) =>
                        navigation.navigate({ view: "form", id: row.id })
                      }
                      columns={closed("page", [
                        {
                          key: "name",
                          isWrapped: true,
                          label: "Form",
                          isAlwaysVisible: true,
                          render: (row) => row.templateName,
                        },
                        {
                          key: "state",
                          label: "Durum",
                          render: (row) =>
                            row.completedAt === null ? (
                              <StatusBadge tone="warning">Yarım</StatusBadge>
                            ) : (
                              <StatusBadge tone="success">
                                Tamamlandı
                              </StatusBadge>
                            ),
                        },
                      ])}
                    />
                  </TableCard>
                  <TableCard
                    title="Ölçümler"
                    toolbar={
                      isOpen ? (
                        <WriteButton
                          type="button"
                          variant={UIVariant.SECONDARY}
                          onClick={after("measure")}
                        >
                          Ölçüm gir
                        </WriteButton>
                      ) : undefined
                    }
                  >
                    <DataTable<Encounter["measurements"][number]>
                      label="Ölçümler"
                      rows={[...encounter.measurements]}
                      getRowKey={(row) => row.id}
                      emptyMessage="Bu görüşmede ölçüm girilmedi."
                      columns={closed("page", [
                        {
                          key: "name",
                          isWrapped: true,
                          label: "Ölçüm",
                          isAlwaysVisible: true,
                          render: (row) =>
                            [row.name, row.qualifier]
                              .filter(Boolean)
                              .join(" · "),
                        },
                        {
                          key: "value",
                          label: "Değer",
                          isNumeric: true,
                          render: (row) => measureText(row.value, row.unit),
                        },
                        {
                          key: "range",
                          label: "Referans",
                          render: (row) => rangeText(row) ?? "–",
                        },
                      ])}
                    />
                  </TableCard>
                </>
              ),
          },
          ...(encounter?.status === "closed"
            ? [
                {
                  id: "done",
                  label: "Yapılanlar",
                  content: (
                    <DataTable<Encounter["services"][number]>
                      label="Yapılanlar"
                      rows={[...encounter.services]}
                      getRowKey={(row) => row.service}
                      emptyMessage="Yapılan hizmet yazılmadı."
                      columns={closed("final", [
                        {
                          key: "name",
                          isWrapped: true,
                          label: term("service"),
                          isAlwaysVisible: true,
                          render: (row) => (
                            <Reference
                              text={row.serviceName}
                              onOpen={open("service", row.service)}
                            />
                          ),
                        },
                        {
                          key: "quantity",
                          label: "Adet",
                          isNumeric: true,
                          render: (row) => String(row.quantity),
                        },
                        {
                          key: "covered",
                          label: "Paketten",
                          isNumeric: true,
                          render: (row) =>
                            row.covered === 0 ? "–" : String(row.covered),
                        },
                      ])}
                    />
                  ),
                },
              ]
            : []),
        ])}
      />
      {encounter !== null &&
        slots.encounterActions
          ?.find((each) => each.id === sectorDialog)
          ?.render({ id, client: client.id, clientName: client.name }, () =>
            setSectorDialog(null)
          )}
      {encounter === null || opened === null ? null : opened === "close" ? (
        <EncounterCloseDialog
          ending={{ encounter: id }}
          onClose={close}
          onClosed={(isBooking) => {
            toast.success(`${term("encounter")} bitti.`);
            load.reload();
            setDialog(isBooking ? "book" : null);
          }}
        />
      ) : opened === "book" ? (
        <BookingDialog
          ask={{
            client,
            staff: encounter.staff,
            ...(encounter.visit === null
              ? {}
              : {
                  service: {
                    id: encounter.visit.service,
                    name: encounter.visit.serviceName,
                  },
                }),
            ...(encounter.nextControlOn === null
              ? {}
              : { startsAt: encounter.nextControlOn }),
          }}
          onClose={close}
          onBooked={changed}
        />
      ) : opened === "collect" ? (
        debt !== null && (
          <CollectFor
            account={debt.account}
            name={client.name}
            suggested={debt.open}
            charges={debt.charges}
            onClose={close}
            onCollected={changed}
          />
        )
      ) : opened === "fill" ? (
        <StartFormDialog client={client} encounter={id} onClose={close} />
      ) : opened === "measure" ? (
        <MeasurementDialog
          client={client}
          day={encounter.day}
          onKeep={(measurements) =>
            call("encounters.save", {
              encounter: id,
              version: encounter.version,
              measurements,
            })
          }
          onClose={close}
          onSaved={changed}
        />
      ) : opened === "addendum" ? (
        <AddendumDialog
          encounter={id}
          staff={{ id: encounter.staff, name: encounter.staffName }}
          onClose={close}
          onDone={changed}
        />
      ) : opened === "cancel" ? (
        <CancelDialog
          title={`${term("encounter")} iptal edilsin mi?`}
          description={
            encounter.status === "closed"
              ? "Yazılan ücret, kullanılan hak ve sarf geri alınır; kayıt listelerde ve raporlarda görünmez."
              : "Yanlış açılan kayıt için; yazılanlar listelerde ve raporlarda görünmez."
          }
          onClose={close}
          onCancel={async (said) => {
            await call("encounters.cancel", { encounter: id, ...said });
            changed();
          }}
        />
      ) : (
        <ReasonDialog
          title={`${term("encounter")} yeniden açılsın mı?`}
          description="Notu düzeltip yeniden bitirin; yapılanlar ve ücret olduğu gibi hazır gelir. Bitirene kadar ücret hesapta görünmez."
          submitLabel="Yeniden aç"
          onClose={close}
          onSubmit={async (reason) => {
            await call("encounters.reopen", { encounter: id, reason });
            changed();
          }}
        />
      )}
    </>
  );
};

export { EncounterPage };
