import { formatDay, todayIso } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
import { WriteFormDialog } from "@handijitcom/app-kit/react";
import { addDays } from "@handijitcom/date";
import {
  DateField,
  Field,
  FormGrid,
  FormGridItem,
  Input,
  Select,
  toast,
} from "@handijitcom/ui";
import type { ReactElement, ReactNode } from "react";
import { useId, useState } from "react";

import { textOf } from "../columns";
import {
  LIST_LIMIT,
  MoneyField,
  RecordChoice,
  unfilled,
  useEngine,
  useSave,
} from "../kit";
import type { Named, Page, Row } from "../kit";

type DialogProps = {
  readonly onClose: () => void;
  readonly onDone: () => void;
};
/** `labwork.open`. */
type LabWork = {
  readonly id: string;
  readonly client: string;
  readonly laboratory: string;
  readonly planItem: string | null;
  readonly workType: string;
  readonly shade: string;
  readonly sentOn: string;
  readonly expectedOn: string;
  readonly returnedOn: string | null;
  readonly cost: number;
  readonly status: "cancelled" | "returned" | "rework" | "sent";
  readonly trial: string | null;
};

/** A laboratory usually needs a week. */
const USUAL_DAYS = 7;
const NONE = "";

/** A word typed freely, those typed before offered. */
const WordField = ({
  label,
  value,
  onChange,
  words,
  error,
  isRequired = false,
}: {
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly words: readonly string[];
  readonly error?: string | undefined;
  readonly isRequired?: boolean;
}): ReactElement => {
  const list = useId();
  return (
    <Field label={label} isRequired={isRequired} error={error}>
      {(props) => (
        <>
          <Input
            {...props}
            list={list}
            maxLength={120}
            value={value}
            onChange={(event) => onChange(event.target.value)}
          />
          <datalist id={list}>
            {words.map((word) => (
              <option key={word} value={word} />
            ))}
          </datalist>
        </>
      )}
    </Field>
  );
};

const OneOf = ({
  label,
  none,
  options,
  value,
  onChange,
  error,
  hint,
}: {
  readonly label: string;
  readonly none: string;
  readonly options: readonly Named[];
  readonly value: string | null;
  readonly onChange: (id: string | null) => void;
  readonly error?: string | undefined;
  readonly hint?: string;
}): ReactElement => (
  <Field label={label} error={error} {...(hint === undefined ? {} : { hint })}>
    {({ id }) => (
      <Select<string>
        id={id}
        label={label}
        options={[
          { value: NONE, label: none },
          ...options.map((each) => ({ value: each.id, label: each.name })),
        ]}
        value={value ?? NONE}
        onChange={(next) => onChange(next === NONE ? null : next)}
      />
    )}
  </Field>
);

/** What of a file a laboratory's work may belong to: its accepted items and coming visits. */
const useFileWork = (
  client: string | null
): { readonly items: readonly Named[]; readonly visits: readonly Named[] } => {
  const { call } = useEngine();
  const load = useLoad(async () => {
    if (client === null) return null;
    const [items, visits] = await Promise.all([
      call<Page<Row>>("plans.item:list", {
        filters: { client, status: ["accepted", "in_progress"] },
        limit: LIST_LIMIT,
      }),
      call<Page<Row>>("calendar.appointment:list", {
        filters: { client: [client], status: ["planned", "confirmed"] },
        limit: LIST_LIMIT,
      }),
    ]);
    return {
      items: items.rows.map((row) => ({
        id: row.id,
        name: [textOf(row, "service_name"), textOf(row, "area")]
          .filter(Boolean)
          .join(" · "),
      })),
      visits: visits.rows.map((row) => ({
        id: row.id,
        name: [
          formatDay(row["date"] as string),
          textOf(row, "time"),
          textOf(row, "service_name"),
        ]
          .filter(Boolean)
          .join(" · "),
      })),
    };
  }, [client]);
  return load.data ?? { items: [], visits: [] };
};

const DayField = ({
  label,
  value,
  onChange,
  error,
  ...range
}: {
  readonly label: string;
  readonly value: string;
  readonly onChange: (day: string) => void;
  readonly error: string | undefined;
  readonly min?: string;
  readonly max?: string;
}): ReactNode => (
  <Field label={label} isRequired error={error}>
    {(props) => (
      <DateField
        {...props}
        {...range}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    )}
  </Field>
);

/** Laboratuvara gönder, or what was written of a work still away. */
const LabWorkDialog = ({
  work = null,
  client: given = null,
  planItem: item = null,
  onClose,
  onDone,
}: DialogProps & {
  readonly work?: LabWork | null;
  readonly client?: Named | null;
  readonly planItem?: string | null;
}): ReactElement => {
  const { call, term } = useEngine();
  const [client, setClient] = useState(given);
  const [laboratory, setLaboratory] = useState<Named | null>(null);
  const [workType, setWorkType] = useState(work?.workType ?? "");
  const [shade, setShade] = useState(work?.shade ?? "");
  const [planItem, setPlanItem] = useState(work?.planItem ?? item);
  const [expectedOn, setExpectedOn] = useState(
    work?.expectedOn ?? addDays(todayIso(), USUAL_DAYS)
  );
  const [trial, setTrial] = useState(work?.trial ?? null);
  const { items, visits } = useFileWork(client?.id ?? null);
  const words = useLoad(
    () =>
      call<{
        workTypes: readonly string[];
        shades: readonly string[];
      }>("labwork.words", {}),
    []
  );
  const save = useSave([
    "client",
    "laboratory",
    "workType",
    "shade",
    "planItem",
    "expectedOn",
    "trial",
  ]);
  const isNew = work === null;
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={[
        isNew ? "Laboratuvara gönder" : "Laboratuvar işini düzenle",
        given?.name,
      ]
        .filter(Boolean)
        .join(" · ")}
      submitLabel={isNew ? "Gönder" : "Kaydet"}
      isSubmitting={save.isSaving}
      isDirty={client !== given || laboratory !== null}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(async () => {
          const what = { workType, shade, expectedOn, trial };
          if (work !== null)
            return call("labwork.change", { order: work.id, ...what });
          const { account_id: account } = await call<Row>(
            "party.institution:get",
            laboratory?.id
          );
          return call("labwork.send", {
            client: client?.id,
            laboratory: account,
            planItem,
            ...what,
          });
        }, [
          ...unfilled("client", client?.id ?? "", "Kimin işi olduğunu seçin."),
          ...(isNew
            ? unfilled(
                "laboratory",
                laboratory?.id ?? "",
                "Laboratuvarı seçin."
              )
            : []),
          ...unfilled("workType", workType, "Yapılacak işi yazın."),
          ...unfilled("expectedOn", expectedOn, "Beklenen günü yazın."),
        ]);
        if (!isDone) return;
        toast.success(isNew ? "Laboratuvara gönderildi." : "Kaydedildi.");
        onDone();
      }}
      size="standard"
      testId="labwork-dialog"
    >
      <FormGrid>
        {given === null && (
          <FormGridItem span={12}>
            <RecordChoice
              channel="party.dossier"
              label={term("client")}
              value={client}
              onChange={(next) => {
                setClient(next);
                setPlanItem(null);
                setTrial(null);
              }}
              error={save.fieldError("client")}
              isRequired
            />
          </FormGridItem>
        )}
        {isNew && (
          <FormGridItem span={12}>
            <RecordChoice
              channel="party.institution"
              filters={{ kind: ["laboratory"] }}
              label="Laboratuvar"
              hint={`Listede yoksa ${term("institution.plural")} sayfasında türü Laboratuvar olan bir kayıt açın.`}
              placeholder="Ad"
              value={laboratory}
              onChange={setLaboratory}
              error={save.fieldError("laboratory")}
              isRequired
            />
          </FormGridItem>
        )}
        <FormGridItem span={6}>
          <WordField
            label="Yapılacak iş"
            words={words.data?.workTypes ?? []}
            value={workType}
            onChange={setWorkType}
            error={save.fieldError("workType")}
            isRequired
          />
        </FormGridItem>
        <FormGridItem span={6}>
          <WordField
            label="Renk"
            words={words.data?.shades ?? []}
            value={shade}
            onChange={setShade}
            error={save.fieldError("shade")}
          />
        </FormGridItem>
        {isNew && items.length > 0 && (
          <FormGridItem span={12}>
            <OneOf
              label={term("planItem")}
              none="Plana bağlı değil"
              hint="Bağlanan işin maliyeti hakedişten düşülür."
              options={items}
              value={planItem}
              onChange={setPlanItem}
              error={save.fieldError("planItem")}
            />
          </FormGridItem>
        )}
        <FormGridItem span={6}>
          <DayField
            label="Beklenen dönüş"
            min={work?.sentOn ?? todayIso()}
            value={expectedOn}
            onChange={setExpectedOn}
            error={save.fieldError("expectedOn")}
          />
        </FormGridItem>
        {visits.length > 0 && (
          <FormGridItem span={6}>
            <OneOf
              label="Prova randevusu"
              none="Yok"
              hint="İş gelmeden bu randevu onaylanmaz."
              options={visits}
              value={trial}
              onChange={setTrial}
              error={save.fieldError("trial")}
            />
          </FormGridItem>
        )}
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Döndü: the day it came back and what it cost; a wrong cost is written again the same way. */
const LabReturnDialog = ({
  work,
  onClose,
  onDone,
}: DialogProps & { readonly work: LabWork }): ReactElement => {
  const { call } = useEngine();
  const [on, setOn] = useState(work.returnedOn ?? todayIso());
  const [cost, setCost] = useState<number | null>(
    work.status === "returned" ? work.cost : null
  );
  const save = useSave(["on", "cost"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Laboratuvardan döndü · ${work.workType}`}
      submitLabel="Kaydet"
      isSubmitting={save.isSaving}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(
          () => call("labwork.return", { order: work.id, on, cost }),
          [
            ...unfilled("on", on, "Döndüğü günü yazın."),
            ...unfilled(
              "cost",
              String(cost ?? ""),
              "Laboratuvarın istediği tutarı yazın; ücretsizse 0."
            ),
          ]
        );
        if (!isDone) return;
        toast.success("Dönüş kaydedildi.");
        onDone();
      }}
      size="compact"
      testId="labwork-return"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <MoneyField
            label="Maliyet (KDV dahil)"
            hint="Laboratuvara borç yazılır."
            value={cost}
            onChange={setCost}
            error={save.fieldError("cost")}
            isRequired
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <DayField
            label="Döndüğü gün"
            min={work.sentOn}
            max={todayIso()}
            value={on}
            onChange={setOn}
            error={save.fieldError("on")}
          />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Düzeltmeye gönder: what is wrong with it, and when it comes again. */
const LabReworkDialog = ({
  work,
  onClose,
  onDone,
}: DialogProps & { readonly work: LabWork }): ReactElement => {
  const { call } = useEngine();
  const [expectedOn, setExpectedOn] = useState(addDays(todayIso(), USUAL_DAYS));
  const [reason, setReason] = useState("");
  const save = useSave(["expectedOn", "reason"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Düzeltmeye gönder · ${work.workType}`}
      submitLabel="Gönder"
      isSubmitting={save.isSaving}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(
          () => call("labwork.rework", { order: work.id, expectedOn, reason }),
          [
            ...unfilled("reason", reason, "Neyin düzeltileceğini yazın."),
            ...unfilled("expectedOn", expectedOn, "Beklenen günü yazın."),
          ]
        );
        if (!isDone) return;
        toast.success("Düzeltmeye gönderildi.");
        onDone();
      }}
      size="compact"
      testId="labwork-rework"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <Field
            label="Ne düzeltilecek"
            isRequired
            error={save.fieldError("reason")}
          >
            {(props) => (
              <Input
                {...props}
                maxLength={200}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={12}>
          <DayField
            label="Beklenen dönüş"
            min={todayIso()}
            value={expectedOn}
            onChange={setExpectedOn}
            error={save.fieldError("expectedOn")}
          />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

export type { LabWork };
export { LabReturnDialog, LabReworkDialog, LabWorkDialog, OneOf };
