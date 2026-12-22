import { todayIso } from "@handijitcom/app-kit";
import { ProgramRecordDialog } from "@handijitcom/app-kit/program-react";
import { WriteFormDialog } from "@handijitcom/app-kit/react";
import {
  DateField,
  Field,
  FormGrid,
  FormGridItem,
  formatMoney,
  Input,
  Select,
  Textarea,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { unfilled, useEngine, useSave } from "../kit";
import type { Named, Row } from "../kit";

const DAY = 86_400_000;
/** `count` days from today. */
const inDays = (count: number): string =>
  new Date(Date.parse(`${todayIso()}T00:00:00Z`) + count * DAY)
    .toISOString()
    .slice(0, 10);

/** Yeni plan: opens the plan's own page, where its items are written. */
const NewPlanDialog = ({
  client,
  onClose,
  onSaved,
}: {
  /** Whose; asked for when it is not known yet. */
  readonly client?: string;
  readonly onClose: () => void;
  readonly onSaved: (id: string) => void;
}): ReactElement => {
  const { lower } = useEngine();
  return (
    <ProgramRecordDialog
      record="plan"
      title={`Yeni ${lower("plan")}`}
      fields={[
        ...(client === undefined ? ["client"] : []),
        "title",
        "plan_kind",
        "staff",
      ]}
      {...(client === undefined ? {} : { initial: { client } })}
      onClose={onClose}
      onSaved={(row) => onSaved(row.id)}
    />
  );
};

type Item = Row & {
  readonly service_name: string;
  readonly total: number;
};
type Decision = "accepted" | "declined" | "postponed";
type Answer = {
  readonly decision: Decision | "waiting";
  readonly reason: string;
  readonly remindOn: string;
};
const DECISIONS: readonly {
  readonly value: Answer["decision"];
  readonly label: string;
}[] = [
  { value: "accepted", label: "Kabul etti" },
  { value: "postponed", label: "Bekletiyor" },
  { value: "declined", label: "Vazgeçti" },
  { value: "waiting", label: "Henüz karar vermedi" },
];

/** Kararı yaz: every waiting item with its answer; "Kabul etti" is the usual one. */
const DecisionDialog = ({
  plan,
  items,
  onClose,
  onDone,
}: {
  readonly plan: string;
  readonly items: readonly Item[];
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [answers, setAnswers] = useState<Readonly<Record<string, Answer>>>({});
  const answerOf = (id: string): Answer =>
    answers[id] ?? { decision: "accepted", reason: "", remindOn: inDays(30) };
  const set = (id: string, part: Partial<Answer>): void =>
    setAnswers((now) => ({ ...now, [id]: { ...answerOf(id), ...part } }));
  const save = useSave(["items"]);
  const accepted = items
    .filter(({ id }) => answerOf(id).decision === "accepted")
    .reduce((sum, { total }) => sum + total, 0);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Kararı yaz"
      submitLabel="Kararı yaz"
      isSubmitting={save.isSaving}
      isDirty={Object.keys(answers).length > 0}
      error={save.error ?? save.fieldError("items")}
      footerNote={`Kabul edilen ${formatMoney(accepted)}`}
      onSubmit={async () => {
        const decided = items.flatMap(({ id }) => {
          const { decision, reason, remindOn } = answerOf(id);
          return decision === "waiting"
            ? []
            : [
                {
                  item: id,
                  decision,
                  ...(decision === "declined" ? { reason } : {}),
                  ...(decision === "postponed" && remindOn !== ""
                    ? { remindOn }
                    : {}),
                },
              ];
        });
        const isDone = await save.run(
          () => call("plans.decide", { plan, items: decided }),
          decided.length === 0
            ? [{ field: "items", message: "En az bir kalemin kararını seçin." }]
            : []
        );
        if (isDone) onDone();
      }}
      size="standard"
      testId="plan-decision"
    >
      <FormGrid>
        {items.map((item) => {
          const { decision, reason, remindOn } = answerOf(item.id);
          const name = `${item.service_name} · ${formatMoney(item.total)}`;
          return [
            <FormGridItem key={item.id} span={6}>
              <Field label={name}>
                {({ id }) => (
                  <Select<Answer["decision"]>
                    id={id}
                    label={name}
                    options={[...DECISIONS]}
                    value={decision}
                    onChange={(next) => set(item.id, { decision: next })}
                  />
                )}
              </Field>
            </FormGridItem>,
            <FormGridItem key={`${item.id}-more`} span={6}>
              {decision === "declined" ? (
                <Field label="Nedeni">
                  {(props) => (
                    <Input
                      {...props}
                      value={reason}
                      onChange={(event) =>
                        set(item.id, { reason: event.target.value })
                      }
                    />
                  )}
                </Field>
              ) : decision === "postponed" ? (
                <Field label="Hatırlatma günü">
                  {(props) => (
                    <DateField
                      {...props}
                      min={todayIso()}
                      value={remindOn}
                      onChange={(event) =>
                        set(item.id, { remindOn: event.target.value })
                      }
                    />
                  )}
                </Field>
              ) : null}
            </FormGridItem>,
          ];
        })}
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Teklif hazırla: the waiting items on paper until a day; the paper opens at once. */
const QuoteDialog = ({
  plan,
  onClose,
  onDone,
}: {
  readonly plan: Named;
  readonly onClose: () => void;
  readonly onDone: (quote: { readonly id: string }) => void;
}): ReactElement => {
  const { call } = useEngine();
  const [validUntil, setValidUntil] = useState(() => inDays(30));
  const [note, setNote] = useState("");
  const save = useSave(["validUntil", "note"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Teklif hazırla · ${plan.name}`}
      description="Karar bekleyen kalemler fiyatlarıyla yazılır; verilmiş teklif sonradan değişmez."
      submitLabel="Teklifi hazırla"
      isSubmitting={save.isSaving}
      isDirty={note !== ""}
      error={save.error}
      onSubmit={async () => {
        await save.run(
          async () =>
            onDone(
              await call<{ id: string }>("quotes.fromPlan", {
                plan: plan.id,
                validUntil,
                note,
              })
            ),
          unfilled("validUntil", validUntil, "Geçerlilik gününü seçin.")
        );
      }}
      size="compact"
      testId="quote-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <Field
            label="Geçerlilik"
            isRequired
            error={save.fieldError("validUntil")}
          >
            {(props) => (
              <DateField
                {...props}
                min={todayIso()}
                value={validUntil}
                onChange={(event) => setValidUntil(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={12}>
          <Field label="Not" error={save.fieldError("note")}>
            {(props) => (
              <Textarea
                {...props}
                rows={2}
                value={note}
                onChange={(event) => setNote(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

export type { Item as PlanItem };
export { DecisionDialog, inDays, NewPlanDialog, QuoteDialog };
