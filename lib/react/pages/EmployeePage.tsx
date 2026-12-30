import { formatDay, todayIso } from "@handijitcom/app-kit";
import {
  ProgramRecordDialog,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  RecordPage,
  TableCard,
  useNavigation,
  useShellNavigate,
  WriteFormDialog,
} from "@handijitcom/app-kit/react";
import { CommissionTab } from "@handijitcom/domain-commission/react";
import { omit, WEEKDAYS } from "@handijitcom/engine-practice-management";
import {
  Checkbox,
  ConfirmDialog,
  DataTable,
  DateField,
  Field,
  Alert,
  formatPhone,
  FormGrid,
  FormGridItem,
  ReadOnlyValue,
  Select,
  Text,
  toast,
  TotalsList,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { Commissions } from "../commission";
import { RecordTable } from "../cells";
import { act, LIST_LIMIT, useEngine, useSave } from "../kit";
import type { ClientRow, Named, Page, Row } from "../kit";
import { subjectOf } from "../menu";
import type { Route } from "../routes";
import { AbsencesTab } from "./employee-absences";

type EmployeeRow = Row & {
  readonly name: string;
  readonly title: string | null;
  readonly phone: string | null;
  readonly skills: readonly string[];
  readonly hours: readonly {
    readonly day: string;
    readonly start: string;
    readonly end: string;
  }[];
  readonly hired_on: string | null;
  readonly left_on: string | null;
  readonly note: string | null;
  readonly active: boolean;
};

const CARD_FIELDS = ["name", "title", "phone", "hired_on", "note"] as const;

/** Uzman: the card with the hours, whose files are theirs, and their leaving. */
const EmployeePage = ({
  id,
  tab = "card",
}: {
  readonly id: string;
  readonly tab?: string;
}): ReactElement => {
  const { call, lower, print, profile, term } = useEngine();
  const navigation = useNavigation<Route>();
  /** From a message: the page it is about may be closed by then, or behind another. */
  const openTab = useShellNavigate<Route>();
  const [dialog, setDialog] = useState<
    "card" | "hours" | "leave" | "remove" | null
  >(null);
  const files = `party.${subjectOf(profile)}:list`;
  const load = useLoad(async () => {
    const [person, branches, clients] = await Promise.all([
      call<EmployeeRow>("staff.employee:get", id),
      call<Page<Named>>("staff.skill:list", { limit: LIST_LIMIT }),
      call<Page<ClientRow>>(files, {
        filters: { staff: [id] },
        limit: LIST_LIMIT,
      }),
    ]);
    return { person, branches: branches.rows, clients };
  }, [id]);
  const person = load.data?.person ?? null;
  const clients = load.data?.clients;
  const clientsLabel = term(`${subjectOf(profile)}.plural`);
  const close = (): void => setDialog(null);
  const changed = (): void => {
    close();
    load.reload();
  };
  const edit = (kind: NonNullable<typeof dialog>, label: string) => ({
    id: kind,
    label,
    isWrite: true,
    onSelect: () => setDialog(kind),
  });
  const leftOn = person?.left_on ?? null;
  return (
    <>
      <RecordPage
        title={person?.name ?? term("staff")}
        {...(person === null
          ? {}
          : {
              status: person.active
                ? ({ label: "Çalışıyor", tone: "success" } as const)
                : ({ label: "Ayrıldı", tone: "neutral" } as const),
              meta: [
                person.title,
                person.phone === null ? null : formatPhone(person.phone),
                leftOn === null ? null : `${formatDay(leftOn)} günü ayrıldı`,
              ]
                .filter(Boolean)
                .join(" · "),
            })}
        back={{
          label: "Personel",
          onClick: () => navigation.navigate({ view: "staff" }),
        }}
        actions={
          person === null
            ? []
            : [
                ...(leftOn === null
                  ? []
                  : [
                      {
                        id: "minutes",
                        label: "Devir tutanağını yazdır",
                        onSelect: () =>
                          print({
                            output: "handover",
                            record: id,
                            params: { leftOn },
                          }),
                      },
                    ]),
                edit("card", "Bilgileri düzenle"),
                edit("hours", "Çalışma saatlerini düzenle"),
                person.active
                  ? edit("leave", "İşten ayrıldı")
                  : {
                      id: "return",
                      label: "Yeniden çalışıyor",
                      isWrite: true,
                      onSelect: () =>
                        act(async () => {
                          await call("staff.return", { staff: id });
                          toast.success(`${person.name} yeniden çalışıyor.`);
                          changed();
                        }),
                    },
                { ...edit("remove", "Kaydı sil"), isDanger: true },
              ]
        }
        activeTabId={tab}
        onTabChange={(to) =>
          navigation.replace({ view: "employee", id, tab: to })
        }
        isLoading={load.isLoading && person === null}
        error={load.error}
        onRetry={load.reload}
        testId="employee"
        tabs={[
          {
            id: "card",
            label: "Bilgiler",
            frame: "cards",
            content:
              person === null ? null : (
                <>
                  <ContentCard title="Bilgiler">
                    <FormGrid>
                      <FormGridItem span={4}>
                        <ReadOnlyValue
                          label="İşe giriş"
                          value={
                            person.hired_on === null
                              ? null
                              : formatDay(person.hired_on)
                          }
                        />
                      </FormGridItem>
                      {person.skills.length > 0 && (
                        <FormGridItem span={6}>
                          <ReadOnlyValue
                            label={term("branch.plural")}
                            value={(load.data?.branches ?? [])
                              .filter((row) => person.skills.includes(row.id))
                              .map((row) => row.name)
                              .join(", ")}
                          />
                        </FormGridItem>
                      )}
                      <FormGridItem span={12}>
                        <ReadOnlyValue label="Not" value={person.note} />
                      </FormGridItem>
                    </FormGrid>
                  </ContentCard>
                  <ContentCard title="Çalışma saatleri">
                    {person.hours.length === 0 && (
                      <Alert tone="info">
                        Kendi saatleri yazılmamış; kurumun açık olduğu saatlerde
                        randevu alır.
                      </Alert>
                    )}
                    <TotalsList
                      items={WEEKDAYS.map(({ value, label }) => ({
                        term: label,
                        description:
                          person.hours
                            .filter((row) => row.day === value)
                            .map((row) => `${row.start}–${row.end}`)
                            .join(", ") ||
                          (person.hours.length === 0
                            ? "Kurum açıkken"
                            : "Çalışmıyor"),
                      }))}
                    />
                  </ContentCard>
                </>
              ),
          },
          {
            id: "clients",
            label: clientsLabel,
            count: clients?.total ?? 0,
            frame: "cards",
            content: (
              <TableCard>
                <RecordTable<ClientRow>
                  record={`party.${subjectOf(profile)}`}
                  onChanged={load.reload}
                  label={clientsLabel}
                  rows={[...(clients?.rows ?? [])]}
                  emptyMessage={`Sorumlu olduğu ${lower(subjectOf(profile))} yok.`}
                  onRowActivate={(row) =>
                    navigation.navigate({ view: "client", id: row.id })
                  }
                  columns={[
                    {
                      key: "name",
                      label: "Ad",
                      isAlwaysVisible: true,
                      render: (row) => row.name,
                    },
                    {
                      key: "file_no",
                      label: "Dosya no",
                      render: (row) => row.file_no,
                    },
                  ]}
                />
              </TableCard>
            ),
          },
          ...(profile.isModuleOn("calendar")
            ? [
                {
                  id: "absences",
                  label: "İzinler",
                  frame: "cards" as const,
                  content:
                    person === null ? null : <AbsencesTab staff={person} />,
                },
              ]
            : []),
          ...(profile.isModuleOn("commission")
            ? [
                {
                  id: "commission",
                  label: "Hakediş",
                  frame: "cards" as const,
                  content: (
                    <Commissions>
                      <CommissionTab staffId={id} />
                    </Commissions>
                  ),
                },
              ]
            : []),
        ]}
      />
      {person === null || dialog === null ? null : dialog === "leave" ? (
        <LeaveDialog person={person} onClose={close} onLeft={changed} />
      ) : dialog === "remove" ? (
        <ConfirmDialog
          isOpen
          variant="destructive"
          title={`${person.name} silinsin mi?`}
          description="Dosyalarda adı geçen kişi silinmez; o zaman İşten ayrıldı deyin."
          confirmLabel="Kaydı sil"
          onClose={close}
          onConfirm={() =>
            act(async () => {
              const gone = await call<{ version: number }>(
                "staff.employee:remove",
                { id, version: person.version }
              );
              navigation.replace({ view: "staff" });
              toast.success(`${person.name} silindi.`, {
                action: {
                  label: "Geri al",
                  onClick: () =>
                    void act(async () => {
                      await call("staff.employee:restore", {
                        id,
                        version: gone.version,
                      });
                      openTab({ view: "employee", id });
                    }),
                },
              });
            })
          }
        />
      ) : (
        <ProgramRecordDialog
          record="employee"
          row={person}
          fields={dialog === "card" ? CARD_FIELDS : ["hours"]}
          title={person.name}
          onClose={close}
          onSaved={changed}
        />
      )}
    </>
  );
};

/** What stays behind of a person who leaves (`staff.handover.preview`). */
type Preview = {
  readonly work: readonly {
    readonly key: string;
    readonly label: string;
    readonly count: number;
  }[];
  readonly clients: readonly (Named & { readonly file_no: string })[];
};

const SHARED = "";

/** İşten ayrıldı: who takes the files over; one by one where it matters, the rest shared out. */
const LeaveDialog = ({
  person,
  onClose,
  onLeft,
}: {
  readonly person: EmployeeRow;
  readonly onClose: () => void;
  readonly onLeft: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [leftOn, setLeftOn] = useState(todayIso());
  const [targets, setTargets] = useState<readonly string[]>([]);
  const [assignments, setAssignments] = useState<
    Readonly<Record<string, string>>
  >({});
  const save = useSave(["leftOn", "targets", "assignments"]);
  const load = useLoad(async () => {
    const [preview, staff] = await Promise.all([
      call<Preview>("staff.handover.preview", { staff: person.id, leftOn }),
      call<Page<Named>>("staff.employee:list", {
        filters: { active: true },
        limit: LIST_LIMIT,
      }),
    ]);
    return { preview, staff: staff.rows.filter(({ id }) => id !== person.id) };
  }, [person.id, leftOn]);
  const work = (load.data?.preview.work ?? []).filter(({ count }) => count > 0);
  const clients = load.data?.preview.clients ?? [];
  const staff = load.data?.staff ?? [];
  const problem = save.fieldError("targets") ?? save.fieldError("assignments");
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`${person.name} işten ayrıldı`}
      submitLabel="Ayrıldı olarak kaydet"
      isSubmitting={save.isSaving}
      isDirty={targets.length > 0}
      error={save.error}
      reads={[load]}
      onSubmit={async () => {
        const isDone = await save.run(
          () =>
            call("staff.handover.run", {
              staff: person.id,
              leftOn,
              targets,
              assignments: Object.fromEntries(
                Object.entries(assignments).filter(([, target]) =>
                  targets.includes(target)
                )
              ),
            }),
          work.length > 0 && targets.length === 0
            ? [
                {
                  field: "targets",
                  message: "İşlerini devralacak kişiyi seçin.",
                },
              ]
            : []
        );
        if (!isDone) return;
        toast.success(`${person.name} ayrıldı olarak kaydedildi.`);
        onLeft();
      }}
      size="standard"
      testId="leave-dialog"
    >
      <FormGrid>
        <FormGridItem span={6}>
          <Field
            label="Ayrıldığı gün"
            isRequired
            error={save.fieldError("leftOn")}
          >
            {(props) => (
              <DateField
                {...props}
                value={leftOn}
                onChange={(event) => setLeftOn(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
        {work.length > 0 && (
          <FormGridItem span={12}>
            <TotalsList
              items={work.map(({ label, count }) => ({
                term: label,
                description: String(count),
              }))}
            />
          </FormGridItem>
        )}
        {work.length > 0 && (
          <FormGridItem span={12}>
            <Field
              label="Devralanlar"
              isRequired
              error={problem}
              hint="Birden çok kişi seçerseniz dosyalar eşit bölünür."
            >
              {({ id, ...aria }) => (
                <div
                  id={id}
                  role="group"
                  aria-label="Devralanlar"
                  {...omit(aria, "required")}
                >
                  {staff.length === 0 ? (
                    <Text>Çalışan başka kimse yok; önce onu ekleyin.</Text>
                  ) : (
                    staff.map((each) => (
                      <Checkbox
                        key={each.id}
                        label={each.name}
                        checked={targets.includes(each.id)}
                        onChange={(event) =>
                          setTargets(
                            event.target.checked
                              ? [...targets, each.id]
                              : targets.filter((target) => target !== each.id)
                          )
                        }
                      />
                    ))
                  )}
                </div>
              )}
            </Field>
          </FormGridItem>
        )}
        {targets.length > 1 && clients.length > 0 && (
          <FormGridItem span={12}>
            <DataTable<Preview["clients"][number]>
              label="Kime verilsin"
              rows={[...clients]}
              getRowKey={(row) => row.id}
              columns={[
                {
                  key: "name",
                  label: "Dosya",
                  isAlwaysVisible: true,
                  render: (row) => `${row.name} · ${row.file_no}`,
                },
                {
                  key: "target",
                  label: "Devralan",
                  render: (row) => (
                    <Select<string>
                      label={`${row.name} için devralan`}
                      options={[
                        { value: SHARED, label: "Eşit bölünsün" },
                        ...staff
                          .filter(({ id }) => targets.includes(id))
                          .map((each) => ({
                            value: each.id,
                            label: each.name,
                          })),
                      ]}
                      value={assignments[row.id] ?? SHARED}
                      onChange={(target) =>
                        setAssignments((now) => ({ ...now, [row.id]: target }))
                      }
                    />
                  ),
                },
              ]}
            />
          </FormGridItem>
        )}
      </FormGrid>
    </WriteFormDialog>
  );
};

export { EmployeePage };
