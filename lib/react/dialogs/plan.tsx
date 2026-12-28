import { todayIso } from "@handijitcom/app-kit";
import { ProgramRecordDialog } from "@handijitcom/app-kit/program-react";
import { WriteFormDialog } from "@handijitcom/app-kit/react";
import {
  DateField,
  Field,
  FormGrid,
  FormGridItem,
  formatMoney,
  Select,
  Textarea,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { unfilled, useEngine, useSave, WordField } from "../kit";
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
  const { lower, profile, term } = useEngine();
  const { kind } = profile.plans;
  return (
    <ProgramRecordDialog
      record="plan"
      title={`Yeni ${lower("plan")}`}
      fields={[
        ...(client === undefined ? ["client"] : []),
        "title",
        ...(kind === null ? ["plan_kind"] : []),
        "staff",
      ]}
      initial={{
        ...(client === undefined ? {} : { client }),
        ...(kind === null ? {} : { plan_kind: kind }),
        // Its usual name; whoever keeps two of them writes another.
        title: term("plan"),
      }}
      onClose={onClose}
      onSaved={(row) => onSaved(row.id)}
    />
  );
};

type Item = Row & {
  readonly service_name: string;
  readonly area?: string | null;
  readonly detail?: string | null;
  readonly total: number;
  /** What is owed of it: the plan's own discount is taken off too. */
  readonly net: number;
  readonly item_status: string;
  readonly reason: string;
  readonly remind_on: string | null;
};
/** What a decision can still be written for: work that has not begun. */
const isDecidable = ({ item_status }: Item): boolean =>
  ["planned", "accepted", "postponed", "declined"].includes(item_status);
/** Whether what was said of an item is known already. */
const isDecided = (item: Item): boolean =>
  isDecidable(item) && item.item_status !== "planned";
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

/** Asked about again: soon when it was put off, in half a year when it was given up. */
const REMIND_IN: Readonly<Record<string, number>> = {
  postponed: 30,
  declined: 180,
};
const needsReason = (decision: Answer["decision"]): boolean =>
  decision in REMIND_IN;

/**
 * Kararı yaz: every item that has not begun, with its answer. The first time "Kabul etti" is the
 * usual one; later each stands as it was said, and only what is changed is written.
 */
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
  const { call, profile } = useEngine();
  const [answers, setAnswers] = useState<Readonly<Record<string, Answer>>>({});
  const isFirst = !items.some(isDecided);
  const saidOf = (id: string): Answer => {
    const item = items.find((each) => each.id === id) as Item;
    return isDecided(item)
      ? {
          decision: item.item_status as Decision,
          reason: item.reason,
          remindOn: item.remind_on ?? "",
        }
      : { decision: "waiting", reason: "", remindOn: "" };
  };
  const answerOf = (id: string): Answer =>
    answers[id] ??
    (isFirst ? { decision: "accepted", reason: "", remindOn: "" } : saidOf(id));
  const isChanged = (id: string): boolean => {
    const now = answerOf(id);
    const before = saidOf(id);
    return (
      now.decision !== before.decision ||
      now.reason !== before.reason ||
      now.remindOn !== before.remindOn
    );
  };
  const set = (id: string, part: Partial<Answer>): void =>
    setAnswers((now) => ({ ...now, [id]: { ...answerOf(id), ...part } }));
  const save = useSave([
    "items",
    ...items.flatMap(({ id }) => [`reason-${id}`, `remindOn-${id}`]),
  ]);
  const accepted = items
    .filter(({ id }) => answerOf(id).decision === "accepted")
    .reduce((sum, { net }) => sum + net, 0);
  const isTakenBack = items.some(
    ({ id, item_status }) =>
      item_status === "accepted" && answerOf(id).decision !== "accepted"
  );
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={isFirst ? "Kararı yaz" : "Kararı değiştir"}
      description={
        isTakenBack
          ? "Vazgeçilen işin ücreti taksitlerden düşer. Bu iş için alınmış para hesabında kalır; Hesap sekmesindeki “Para geri ver” ile verilir."
          : "Bekletilen ve vazgeçilen iş, yazdığınız günde aranacaklar arasına düşer."
      }
      submitLabel="Kararı yaz"
      isSubmitting={save.isSaving}
      isDirty={Object.keys(answers).length > 0}
      error={save.error ?? save.fieldError("items")}
      footerNote={`Kabul edilen ${formatMoney(accepted)}`}
      onSubmit={async () => {
        const decided = items.flatMap(({ id }) => {
          const { decision, reason, remindOn } = answerOf(id);
          return !isChanged(id)
            ? []
            : [
                {
                  item: id,
                  decision: decision === "waiting" ? "undecided" : decision,
                  ...(needsReason(decision) ? { reason, remindOn } : {}),
                },
              ];
        });
        const isDone = await save.run(
          () => call("plans.decide", { plan, items: decided }),
          decided.length === 0
            ? [
                {
                  field: "items",
                  message: isFirst
                    ? "En az bir kalemin kararını seçin."
                    : "Değişen bir karar yok.",
                },
              ]
            : items.flatMap(({ id }) => {
                const { decision, reason, remindOn } = answerOf(id);
                return needsReason(decision) && isChanged(id)
                  ? [
                      ...(decision === "postponed"
                        ? unfilled(`reason-${id}`, reason, "Nedenini yazın.")
                        : []),
                      ...unfilled(
                        `remindOn-${id}`,
                        remindOn,
                        "Hatırlatma gününü seçin."
                      ),
                    ]
                  : [];
              })
        );
        if (isDone) onDone();
      }}
      size="standard"
      testId="plan-decision"
    >
      <FormGrid>
        {items.map((item) => {
          const { decision, reason, remindOn } = answerOf(item.id);
          const name = [
            item.service_name,
            [item.area, item.detail].filter(Boolean).join(" "),
            formatMoney(item.net),
          ]
            .filter(Boolean)
            .join(" · ");
          return [
            <FormGridItem key={item.id} span={12}>
              <Field label={name}>
                {({ id }) => (
                  <Select<Answer["decision"]>
                    id={id}
                    label={name}
                    options={[...DECISIONS]}
                    value={decision}
                    onChange={(next) =>
                      set(item.id, {
                        decision: next,
                        remindOn: needsReason(next)
                          ? inDays(REMIND_IN[next] as number)
                          : "",
                      })
                    }
                  />
                )}
              </Field>
            </FormGridItem>,
            ...(needsReason(decision)
              ? [
                  <FormGridItem key={`${item.id}-reason`} span={6}>
                    <WordField
                      label={
                        decision === "declined"
                          ? "Nedeni (isteğe bağlı)"
                          : "Nedeni"
                      }
                      words={profile.lists.declineReasons}
                      value={reason}
                      onChange={(next) => set(item.id, { reason: next })}
                      error={save.fieldError(`reason-${item.id}`)}
                      isRequired={decision === "postponed"}
                    />
                  </FormGridItem>,
                  <FormGridItem key={`${item.id}-remind`} span={6}>
                    <Field
                      label="Hatırlatma günü"
                      isRequired
                      error={save.fieldError(`remindOn-${item.id}`)}
                    >
                      {(props) => (
                        <DateField
                          {...props}
                          min={inDays(1)}
                          value={remindOn}
                          onChange={(event) =>
                            set(item.id, { remindOn: event.target.value })
                          }
                        />
                      )}
                    </Field>
                  </FormGridItem>,
                ]
              : []),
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
export {
  DecisionDialog,
  inDays,
  isDecidable,
  isDecided,
  NewPlanDialog,
  QuoteDialog,
};
