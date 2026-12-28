import { todayIso } from "@handijitcom/app-kit";
import { WholeNumberInput, WriteFormDialog } from "@handijitcom/app-kit/react";
import {
  Button,
  Checkbox,
  DataTable,
  DateField,
  Field,
  FormGrid,
  FormGridItem,
  Modal,
  SegmentedControl,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { closed } from "../cells";
import { RecordChoice, unfilled, useEngine, useSave } from "../kit";
import type { Named } from "../kit";
import { whenText } from "../visit";
import {
  ANYONE,
  ChoiceField,
  StaffField,
  TimeField,
  useHolders,
  useStaff,
} from "./booking";

type Clash = { readonly startsAt: string; readonly message: string };
type Result = {
  readonly booked: readonly unknown[];
  readonly clashes: readonly Clash[];
};
type Mode = "many" | "one";

const DAYS = [
  ["1", "Pazartesi"],
  ["2", "Salı"],
  ["3", "Çarşamba"],
  ["4", "Perşembe"],
  ["5", "Cuma"],
  ["6", "Cumartesi"],
  ["7", "Pazar"],
] as const;

/** A series that gives the file its right of each month, and no more (a report's sessions). */
type WithinRight = {
  readonly service: Named | null;
  /** Who gives them; null: asked. */
  readonly staff: string | null;
  /** The last day written at first. */
  readonly until: string;
};

/** What of a reason tells only its day; the days are said beside it. */
const DAY_WORDS =
  /(?:Pazartesi|Salı|Çarşamba|Perşembe|Cuma|Cumartesi|Pazar)\s+|\s*\(\d{2}\.\d{2}\.\d{4}\)/gu;

/** The refused hours, those of one reason on one line. */
const together = (
  clashes: readonly Clash[]
): (Clash & { readonly at: string })[] => {
  const groups = new Map<string, Clash[]>();
  for (const clash of clashes) {
    const reason = clash.message.replace(DAY_WORDS, "");
    groups.set(reason, [...(groups.get(reason) ?? []), clash]);
  }
  const said = (at: string): string => (at === "" ? "–" : whenText(at));
  return [...groups].map(([message, rows]) => {
    const [first] = rows as [Clash];
    return rows.length === 1
      ? { ...first, at: said(first.startsAt) }
      : {
          startsAt: first.startsAt,
          message,
          at: `${String(rows.length)} randevu, ilki ${said(first.startsAt)}`,
        };
  });
};

/** Toplu randevu: one person's repeated hours, or one service for many files. */
const SeriesDialog = ({
  client: given = null,
  within,
  onClose,
  onDone,
}: {
  readonly client?: Named | null;
  readonly within?: WithinRight;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call, lower, term } = useEngine();
  const holders = useHolders();
  const today = todayIso();
  const [mode, setMode] = useState<Mode>("one");
  const [client, setClient] = useState(given);
  const [clients, setClients] = useState<readonly Named[]>([]);
  const [service, setService] = useState(within?.service ?? null);
  const [staff, setStaff] = useStaff(holders.staff, within?.staff ?? null);
  const [place, setPlace] = useState(ANYONE);
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(within?.until ?? "");
  const [time, setTime] = useState("");
  const [weekdays, setWeekdays] = useState<readonly string[]>([]);
  const [count, setCount] = useState("8");
  const [interval, setInterval] = useState("1");
  const [result, setResult] = useState<Result | null>(null);
  const save = useSave([
    "client",
    "clients",
    "service",
    "staff",
    "from",
    "to",
    "time",
    "count",
    "interval",
  ]);
  const isOne = mode === "one";
  if (result !== null)
    return (
      <Modal
        isOpen
        onClose={onClose}
        title={`${String(result.booked.length)} randevu verildi`}
        testId="series-result"
        footer={
          <Button type="button" onClick={onClose}>
            Tamam
          </Button>
        }
      >
        <DataTable<Clash & { readonly at: string }>
          label="Verilemeyenler"
          rows={together(result.clashes)}
          getRowKey={(row) => `${row.startsAt}:${row.message}`}
          columns={closed("log", [
            {
              key: "at",
              label: "Verilemeyen",
              isAlwaysVisible: true,
              render: (row) => row.at,
            },
            {
              key: "why",
              label: "Neden",
              isAlwaysVisible: true,
              render: (row) => row.message,
            },
          ])}
        />
      </Modal>
    );
  const submit = async (): Promise<void> => {
    let given_: Result | null = null;
    const isDone = await save.run(async () => {
      given_ = isOne
        ? await call<Result>("calendar.bookSeries", {
            client: client?.id,
            service: service?.id,
            staff: staff?.id ?? null,
            ...(place === ANYONE ? {} : { resources: [place] }),
            from,
            time,
            weekdays: weekdays.map(Number),
            ...(within === undefined
              ? { interval: Number(interval), count: Number(count) }
              : { until: to, withinRights: true }),
          })
        : await call<Result>("calendar.bookBatch", {
            clients: clients.map(({ id }) => id),
            service: service?.id,
            staff: staff?.id ?? null,
            from,
            to,
          });
    }, [
      ...unfilled("service", service?.id ?? "", "Hizmeti seçin."),
      ...(isOne
        ? [
            ...unfilled("client", client?.id ?? "", "Dosyayı seçin."),
            ...unfilled("staff", staff?.id ?? "", `${term("staff")} seçin.`),
            ...unfilled("time", time, "Saati yazın."),
            ...(within === undefined
              ? [
                  ...unfilled("count", count, "Kaç randevu olacağını yazın."),
                  ...unfilled("interval", interval, "Kaç haftada bir, yazın."),
                ]
              : unfilled("to", to, "Son günü yazın.")),
          ]
        : [
            ...(clients.length === 0
              ? [{ field: "clients", message: "En az bir dosya ekleyin." }]
              : []),
            ...unfilled("to", to, "Son günü yazın."),
          ]),
    ]);
    if (!isDone || given_ === null) return;
    const answered: Result = given_;
    if (answered.booked.length + answered.clashes.length === 0) {
      toast.error("Bu günler arasında verilecek hak kalmamış.");
      return;
    }
    onDone();
    if (answered.clashes.length > 0) {
      setResult(answered);
      return;
    }
    toast.success(`${String(answered.booked.length)} randevu verildi.`);
    onClose();
  };
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={within === undefined ? "Toplu randevu" : "Hakkı randevulara yay"}
      submitLabel="Randevuları ver"
      isSubmitting={save.isSaving}
      isDirty={
        within === undefined
          ? service !== null
          : time !== "" || weekdays.length > 0
      }
      error={save.error}
      reads={[holders.load]}
      onSubmit={submit}
      size="standard"
      testId="series-dialog"
    >
      <FormGrid>
        {within === undefined && (
          <FormGridItem span={12}>
            <SegmentedControl<Mode>
              label="Ne verilecek"
              options={[
                { value: "one", label: "Bir kişiye tekrarlanan" },
                { value: "many", label: "Birçok kişiye sırayla" },
              ]}
              value={mode}
              onChange={setMode}
            />
          </FormGridItem>
        )}
        <FormGridItem span={isOne ? 6 : 12}>
          {isOne ? (
            <RecordChoice
              channel="party.dossier"
              label={term("client")}
              value={client}
              onChange={setClient}
              error={save.fieldError("client")}
              isRequired
            />
          ) : (
            <RecordChoice
              key={clients.length}
              channel="party.dossier"
              label={`${term("client")} ekle`}
              value={null}
              onChange={(added) => {
                if (
                  added !== null &&
                  !clients.some(({ id }) => id === added.id)
                )
                  setClients([...clients, added]);
              }}
              error={save.fieldError("clients")}
              hint="Seçtikleriniz aşağıya sırayla eklenir."
            />
          )}
        </FormGridItem>
        {!isOne && clients.length > 0 && (
          <FormGridItem span={12}>
            <DataTable<Named>
              label={term("client.plural")}
              rows={[...clients]}
              getRowKey={(row) => row.id}
              columns={closed("page", [
                {
                  key: "name",
                  label: "Ad",
                  isAlwaysVisible: true,
                  render: (row) => row.name,
                },
                {
                  key: "actions",
                  srLabel: "İşlemler",
                  isAlwaysVisible: true,
                  render: (row) => (
                    <Button
                      type="button"
                      variant={UIVariant.GHOST}
                      size={UISize.XSMALL}
                      onClick={() =>
                        setClients(clients.filter(({ id }) => id !== row.id))
                      }
                    >
                      Çıkar
                    </Button>
                  ),
                },
              ])}
            />
          </FormGridItem>
        )}
        <FormGridItem span={6}>
          <RecordChoice
            channel="services.service"
            label={term("service")}
            value={service}
            onChange={setService}
            error={save.fieldError("service")}
            placeholder="Ad ya da kod"
            isRequired
          />
        </FormGridItem>
        <FormGridItem span={6}>
          <StaffField
            value={staff}
            onChange={setStaff}
            isRequired={isOne}
            error={save.fieldError("staff")}
          />
        </FormGridItem>
        {isOne && holders.places.length > 0 && (
          <FormGridItem span={6}>
            <ChoiceField
              label={term("resource")}
              options={holders.places}
              value={place}
              onChange={setPlace}
              none="Seçilmedi"
            />
          </FormGridItem>
        )}
        <FormGridItem span={6}>
          <Field label="İlk gün" isRequired error={save.fieldError("from")}>
            {(props) => (
              <DateField
                {...props}
                min={today}
                value={from}
                onChange={(event) => setFrom(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
        {isOne ? (
          <>
            <FormGridItem span={6}>
              <TimeField
                label="Saat"
                value={time}
                onChange={setTime}
                error={save.fieldError("time")}
              />
            </FormGridItem>
            {within === undefined ? (
              <>
                <FormGridItem span={6}>
                  <Field
                    label="Kaç randevu"
                    isRequired
                    error={save.fieldError("count")}
                  >
                    {(props) => (
                      <WholeNumberInput
                        {...props}
                        value={count}
                        onChange={setCount}
                      />
                    )}
                  </Field>
                </FormGridItem>
                <FormGridItem span={6}>
                  <Field
                    label="Kaç haftada bir"
                    isRequired
                    error={save.fieldError("interval")}
                  >
                    {(props) => (
                      <WholeNumberInput
                        {...props}
                        value={interval}
                        onChange={setInterval}
                      />
                    )}
                  </Field>
                </FormGridItem>
              </>
            ) : (
              <FormGridItem span={12}>
                <Field
                  label="Son gün"
                  isRequired
                  hint="Her ay, o ayın kalan hakkından çok randevu verilmez."
                  error={save.fieldError("to")}
                >
                  {(props) => (
                    <DateField
                      {...props}
                      min={from}
                      value={to}
                      onChange={(event) => setTo(event.target.value)}
                    />
                  )}
                </Field>
              </FormGridItem>
            )}
            <FormGridItem span={12}>
              <Field
                label="Günler"
                hint={`Seçilmezse ilk günün haftadaki günü. ${term("staff")} izinliyse o gün atlanır ve söylenir.`}
              >
                {() => (
                  <span className="hd-practice-actions hd-practice-actions--apart">
                    {DAYS.map(([day, name]) => (
                      <Checkbox
                        key={day}
                        label={name}
                        checked={weekdays.includes(day)}
                        onChange={(event) =>
                          setWeekdays(
                            event.target.checked
                              ? [...weekdays, day]
                              : weekdays.filter((each) => each !== day)
                          )
                        }
                      />
                    ))}
                  </span>
                )}
              </Field>
            </FormGridItem>
          </>
        ) : (
          <FormGridItem span={6}>
            <Field
              label="Son gün"
              isRequired
              hint={`Her ${lower("client")} bu günler arasında sıradaki boş saate yazılır.`}
              error={save.fieldError("to")}
            >
              {(props) => (
                <DateField
                  {...props}
                  min={from}
                  value={to}
                  onChange={(event) => setTo(event.target.value)}
                />
              )}
            </Field>
          </FormGridItem>
        )}
      </FormGrid>
    </WriteFormDialog>
  );
};

export type { WithinRight };
export { SeriesDialog };
