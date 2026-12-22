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

import { RecordChoice, unfilled, useEngine, useSave } from "../kit";
import type { Named } from "../kit";
import { whenText } from "../visit";
import { ANYONE, ChoiceField, TimeField, useHolders } from "./booking";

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

/** Toplu randevu: one person's repeated hours, or one service for many files. */
const SeriesDialog = ({
  client: given = null,
  onClose,
  onDone,
}: {
  readonly client?: Named | null;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call, lower, term } = useEngine();
  const holders = useHolders();
  const today = todayIso();
  const [mode, setMode] = useState<Mode>("one");
  const [client, setClient] = useState(given);
  const [clients, setClients] = useState<readonly Named[]>([]);
  const [service, setService] = useState<Named | null>(null);
  const [staff, setStaff] = useState(ANYONE);
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState("");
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
        <DataTable<Clash>
          label="Verilemeyenler"
          rows={[...result.clashes]}
          getRowKey={(row) => `${row.startsAt}:${row.message}`}
          columns={[
            {
              key: "at",
              label: "Verilemeyen",
              isAlwaysVisible: true,
              render: (row) =>
                row.startsAt === "" ? "–" : whenText(row.startsAt),
            },
            {
              key: "why",
              label: "Neden",
              isAlwaysVisible: true,
              render: (row) => row.message,
            },
          ]}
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
            staff: staff === ANYONE ? null : staff,
            from,
            time,
            weekdays: weekdays.map(Number),
            interval: Number(interval),
            count: Number(count),
          })
        : await call<Result>("calendar.bookBatch", {
            clients: clients.map(({ id }) => id),
            service: service?.id,
            staff: staff === ANYONE ? null : staff,
            from,
            to,
          });
    }, [
      ...unfilled("service", service?.id ?? "", "Hizmeti seçin."),
      ...(isOne
        ? [
            ...unfilled("client", client?.id ?? "", "Dosyayı seçin."),
            ...unfilled("staff", staff, `${term("staff")} seçin.`),
            ...unfilled("time", time, "Saati yazın."),
            ...unfilled("count", count, "Kaç randevu olacağını yazın."),
            ...unfilled("interval", interval, "Kaç haftada bir, yazın."),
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
      title="Toplu randevu"
      submitLabel="Randevuları ver"
      isSubmitting={save.isSaving}
      isDirty={service !== null}
      error={save.error}
      onSubmit={submit}
      size="standard"
      testId="series-dialog"
    >
      <FormGrid>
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
              columns={[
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
              ]}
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
          <ChoiceField
            label={term("staff")}
            options={holders.staff}
            value={staff}
            onChange={setStaff}
            none={isOne ? "Seçin" : "Fark etmez"}
            error={save.fieldError("staff")}
          />
        </FormGridItem>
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

export { SeriesDialog };
