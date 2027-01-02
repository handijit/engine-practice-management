import { closed, RecordTable, rowActions } from "../cells";
import { withAlertNote } from "../alert-note";
import {
  discountName,
  formatDay,
  formatDateTime,
  ProgramRefusalError,
} from "@handijitcom/app-kit";
import {
  ProgramRecordDialog,
  ReasonDialog,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  RecordPage,
  Reference,
  TableCard,
  useNavigation,
  WriteButton,
  useTabTitle,
} from "@handijitcom/app-kit/react";
import type { RecordAction } from "@handijitcom/app-kit/react";
import {
  GOAL_LEVELS,
  GOAL_STATUSES,
  goalTree,
  isInTotal,
  phasesOf,
  PLAN_ITEM_STATUSES,
  PLAN_STATUSES,
  QUOTE_DECISIONS,
} from "@handijitcom/engine-practice-management";
import {
  Alert,
  ConfirmDialog,
  DataTable,
  formatMoney,
  toast,
  TotalsList,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { choice, day, money, state, text, textOf } from "../columns";
import type { Column } from "../columns";
import { BookingDialog } from "../dialogs/booking";
import { DiscountDialog, discountOfRow } from "../dialogs/discount";
import { InstalmentPlanDialog } from "../dialogs/instalments";
import { LabWorkDialog } from "../dialogs/labwork";
import {
  DecisionDialog,
  isDecidable,
  isDecided,
  QuoteDialog,
} from "../dialogs/plan";
import type { PlanItem } from "../dialogs/plan";
import {
  act,
  labelOf,
  LIST_LIMIT,
  RowButton,
  useEngine,
  useOpen,
  WordInput,
} from "../kit";
import type { Page, Row } from "../kit";
import { isDiscountOpen } from "./PlansPage";
import { ITEM_TONES, PLAN_TONES, QUOTE_TONES } from "../plans";
import type { Route } from "../routes";
import { useSlots } from "../slots";

type PlanRow = Row & {
  readonly title: string;
  readonly client: string;
  readonly client_name: string;
  readonly client_alert: string;
  readonly staff: string | null;
  readonly staff_name: string | null;
  readonly plan_status: string;
  readonly revision: number;
  readonly total: number;
  readonly open_total: number;
  /** What is taken off the whole of it. */
  readonly discount: number;
};
type Item = PlanItem & {
  readonly service: string;
  /** What is written of it as a debt already: it is in a payment plan, or done. */
  readonly charged: number | null;
  readonly stage: string | null;
  readonly stage_index: number;
  readonly stages: readonly { readonly title: string }[];
};
type Revision = {
  readonly id: string;
  readonly revision: number;
  readonly status: string;
  readonly reason: string;
  readonly at: string;
};

const ITEM_FIELDS = [
  "service",
  "phase",
  "area",
  "detail",
  "quantity",
  "unit_price",
  "discount",
  "stages",
] as const;
const GOAL_FIELDS = [
  "text",
  "level",
  "parent",
  "criterion",
  "goal_status",
  "progress",
] as const;

type Dialog =
  | {
      readonly kind: "book";
      readonly item: Item | undefined;
      /** The client said yes to these just now. */
      readonly accepts?: readonly Item[];
    }
  | { readonly kind: "give"; readonly concerns: string }
  | { readonly kind: "goal"; readonly row: Row | null }
  | { readonly kind: "item"; readonly row: Item | null }
  | {
      readonly kind:
        | "decide"
        | "discount"
        | "edit"
        | "instalments"
        | "labwork"
        | "quote"
        | "remove"
        | "revise";
    };

/** Plan: its items by phase, what the client said, its goals and its quotes. */
const PlanPage = ({
  id,
  tab: asked,
}: {
  readonly id: string;
  readonly tab?: string;
}): ReactElement => {
  const { call, lower, print, profile, term } = useEngine();
  const navigation = useNavigation<Route>();
  const open = useOpen();
  const slots = useSlots();
  const { isPriced, kind: planKind, output } = profile.plans;
  const hasQuotes = isPriced && profile.isModuleOn("quotes");
  const planTabs = slots.planTabs ?? [];
  const tab = asked ?? (isPriced ? "items" : (planTabs[0]?.id ?? "goals"));
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const load = useLoad(async () => {
    const [plan, items, goals, { rows: revisions }] = await Promise.all([
      call<PlanRow>("plans.plan:get", id),
      call<Page<Item>>("plans.item:list", {
        filters: { plan: [id] },
        limit: LIST_LIMIT,
      }),
      call<Page<Row>>("plans.goal:list", {
        filters: { plan: [id] },
        limit: LIST_LIMIT,
      }),
      call<{ rows: readonly Revision[] }>("plans.revisions", { plan: id }),
    ]);
    const quotes = hasQuotes
      ? await call<Page<Row>>("quotes.quote:list", {
          filters: { plan: revisions.map((each) => each.id) },
          limit: LIST_LIMIT,
        })
      : { rows: [] };
    return {
      plan,
      items: items.rows,
      goals: goals.rows,
      quotes: quotes.rows,
      revisions,
    };
  }, [id]);
  const {
    plan = null,
    items = [],
    goals = [],
    quotes = [],
    revisions = [],
  } = load.data ?? {};
  const placed = goalTree(goals);
  const placeOf = (goalId: string) =>
    placed.find(({ goal }) => goal.id === goalId);
  const phases = phasesOf(items, profile.lists.planPhases);
  const status = plan?.plan_status ?? "";
  const isDraft = status === "draft";
  const isOld = status === "superseded";
  const waiting = items.filter(({ item_status }) =>
    ["planned", "postponed"].includes(item_status)
  );
  const agreed = items.filter(({ item_status }) =>
    ["accepted", "in_progress"].includes(item_status)
  );
  const decidable = isOld ? [] : items.filter(isDecidable);
  /** Agreed at another price than its instalments were written with; accepted again, they follow. */
  const changedPrice = isDraft
    ? items.filter(
        ({ charged, item_status, net }) =>
          charged !== null && item_status !== "done" && charged !== net
      )
    : [];
  // A dialog opened right after a write waits for what came of it: it opens on the plan as it is.
  const opened = load.isLoading ? null : dialog;
  const close = (): void => setDialog(null);
  const changed = (): void => {
    close();
    load.reload();
  };
  /** The next stage; the last one says what is owed from now on. */
  const advance = (row: Item): Promise<void> =>
    act(async () => {
      const { owed, status: reached } = await call<{
        owed: number;
        status: string;
      }>("plans.item.advance", { item: row.id });
      load.reload();
      if (reached === "done")
        toast.success(
          owed > 0
            ? `${row.service_name} yapıldı, ${formatMoney(owed)} borç yazıldı.`
            : `${row.service_name} yapıldı.`,
          {
            action: {
              label: "Geri al",
              onClick: () =>
                void run(
                  "plans.item.retreat",
                  { item: row.id },
                  "Geri alındı."
                ),
            },
          }
        );
    });
  const removeItem = (row: Item): Promise<void> =>
    act(async () => {
      const gone = await call<{ version: number }>("plans.item:remove", {
        id: row.id,
        version: row.version,
      });
      load.reload();
      toast.success(`${row.service_name} plandan çıkarıldı.`, {
        action: {
          label: "Geri al",
          onClick: () =>
            void run("plans.item:restore", {
              id: row.id,
              version: gone.version,
            }),
        },
      });
    });
  const run = (channel: string, input: object, said?: string): Promise<void> =>
    act(async () => {
      await call(channel, input);
      load.reload();
      if (said !== undefined) toast.success(said);
    });
  const client = {
    id: plan?.client ?? "",
    name: plan?.client_name ?? "",
  };
  /** Shown without a paper; a quote presents the plan itself. */
  const present = (): Promise<void> =>
    run("plans.present", { plan: id }, `${term("plan")} sunuldu.`);
  /** Agreed to at the desk: no quote and no list of answers in between. */
  const agree = {
    label: "Kabul etti, randevu ver",
    onClick: () =>
      setDialog({ kind: "book", item: waiting[0], accepts: waiting }),
  };
  /** Given at once, or after what looks forgotten in it was read and meant. */
  const give = (accept: readonly string[]): Promise<void> =>
    act(async () => {
      try {
        await call("plans.give", { plan: id, accept });
      } catch (refusal) {
        if (
          !(refusal instanceof ProgramRefusalError) ||
          refusal.details["accept"] !== "concerns"
        )
          throw refusal;
        setDialog({ kind: "give", concerns: refusal.message });
        return;
      }
      changed();
      toast.success("Plan verildi.");
    });
  const nextOfContent = isDraft
    ? {
        label: "Planı ver",
        onClick: () => give([]),
      }
    : status === "in_progress"
      ? {
          label: "Randevu ver",
          onClick: () => setDialog({ kind: "book", item: undefined }),
        }
      : undefined;
  const nextOfItems = isDraft
    ? items.length === 0
      ? {
          label: "Kalem ekle",
          onClick: () => setDialog({ kind: "item", row: null }),
        }
      : hasQuotes
        ? {
            label: "Teklif hazırla",
            onClick: () => setDialog({ kind: "quote" }),
          }
        : { label: "Sun", onClick: present }
    : waiting.length > 0 && !isOld
      ? agree
      : agreed.length > 0 && !isOld
        ? {
            label: "Randevu ver",
            onClick: () => setDialog({ kind: "book", item: agreed[0] }),
          }
        : undefined;
  const next = isPriced ? nextOfItems : nextOfContent;
  const canAgree = isPriced && !isOld && waiting.length > 0;
  const opens = (
    kind:
      | "decide"
      | "discount"
      | "edit"
      | "instalments"
      | "labwork"
      | "quote"
      | "remove"
      | "revise",
    label: string,
    more: Partial<RecordAction> = {}
  ): RecordAction => ({
    id: kind,
    label,
    isWrite: true,
    onSelect: () => setDialog({ kind }),
    ...more,
  });
  /** Taken off the plan while it is being prepared; begun work stays. */
  const removeButton = (row: Item): ReactElement | null =>
    isDraft && row.item_status !== "in_progress" ? (
      <RowButton reads={[load]} label="Sil" onClick={() => removeItem(row)} />
    ) : null;
  const itemColumns: Column[] = [
    {
      key: "service",
      isWrapped: true,
      label: term("service"),
      isAlwaysVisible: true,
      render: (row) => (row as Item).service_name,
    },
    {
      key: "area",
      label: term("planArea"),
      render: (row) =>
        [textOf(row, "area"), textOf(row, "detail")]
          .filter(Boolean)
          .join(" · ") || "–",
    },
    {
      key: "stage",
      label: "Aşama",
      render: (row) => {
        const { stage, stages, item_status } = row as Item;
        return stages.length === 0
          ? "–"
          : item_status === "done"
            ? `${String(stages.length)}/${String(stages.length)}`
            : `${stage ?? ""} (${String((row as Item).stage_index + 1)}/${String(stages.length)})`;
      },
    },
    {
      key: "quantity",
      label: "Adet",
      isNumeric: true,
      render: (row) => String(row["quantity"]),
    },
    money("total", "Tutar"),
    state("item_status", PLAN_ITEM_STATUSES, ITEM_TONES),
    // Why an item waits or was given up, and the day it is asked again.
    ...(items.some(({ reason }) => reason !== "")
      ? [
          {
            key: "reason",
            isWrapped: true,
            label: "Nedeni",
            render: (row: Row) => {
              const { reason, remind_on } = row as Item;
              if (reason === "") return "–";
              return remind_on === null
                ? reason
                : `${reason} · ${formatDay(remind_on)} hatırlatılır`;
            },
          } as Column,
        ]
      : []),
    // The last item done is taken back here too: the plan is then complete, and nothing is agreed.
    ...(isOld ||
    (!isDraft &&
      agreed.length === 0 &&
      !items.some(({ item_status }) => item_status === "done"))
      ? []
      : [
          {
            ...rowActions,
            render: (row: Row) => {
              const { item_status, stage_index, stages } = row as Item;
              return ["accepted", "in_progress"].includes(item_status) ? (
                <span className="hd-practice-actions">
                  {stage_index > 0 && (
                    <RowButton
                      reads={[load]}
                      label="Aşamayı geri al"
                      onClick={() =>
                        run("plans.item.retreat", { item: row.id })
                      }
                    />
                  )}
                  <RowButton
                    reads={[load]}
                    label={
                      stage_index + 1 < stages.length
                        ? "Aşama bitti"
                        : "Yapıldı"
                    }
                    onClick={() => advance(row as Item)}
                  />
                  {removeButton(row as Item)}
                </span>
              ) : item_status === "done" ? (
                <RowButton
                  reads={[load]}
                  label="Yapılmadı"
                  onClick={() => run("plans.item.retreat", { item: row.id })}
                />
              ) : (
                removeButton(row as Item)
              );
            },
          } as Column,
        ]),
  ];
  const addButton = (label: string, kind: "goal" | "item"): ReactElement => (
    <WriteButton
      type="button"
      variant={UIVariant.SECONDARY}
      onClick={() => setDialog({ kind, row: null })}
    >
      {label}
    </WriteButton>
  );
  useTabTitle(plan === null ? null : `${plan.client_name} · ${plan.title}`);
  return (
    <>
      <RecordPage
        title={plan?.title ?? term("plan")}
        {...(plan === null
          ? {}
          : {
              status: {
                label: labelOf(PLAN_STATUSES, status),
                tone: PLAN_TONES[status] ?? "neutral",
              },
              meta: (
                <>
                  <Reference
                    text={client.name}
                    onOpen={open("client", client.id)}
                  />
                  {plan.staff_name !== null && (
                    <>
                      {" · "}
                      <Reference
                        text={plan.staff_name}
                        onOpen={open("employee", plan.staff)}
                      />
                    </>
                  )}
                  {isPriced && ` · ${formatMoney(plan.total)}`}
                  {plan.revision > 1 && ` · ${String(plan.revision)}. hâli`}
                </>
              ),
            })}
        back={{
          label: term("plan.menu"),
          onClick: () => navigation.navigate({ view: "plans" }),
        }}
        {...(next === undefined
          ? {}
          : { nextStep: { ...next, isWrite: true } })}
        {...(canAgree
          ? {
              secondaryActions: [
                isDraft
                  ? {
                      id: "agree",
                      label: agree.label,
                      isWrite: true,
                      onSelect: agree.onClick,
                    }
                  : {
                      id: "decide",
                      label: "Kararı yaz",
                      isWrite: true,
                      onSelect: () => setDialog({ kind: "decide" }),
                    },
              ],
            }
          : {})}
        actions={
          plan === null
            ? []
            : [
                {
                  id: "print",
                  label: "Planı yazdır",
                  onSelect: () => print({ output, record: id }),
                },
                ...(isOld
                  ? []
                  : [
                      ...(hasQuotes &&
                      items.some(({ item_status }) => item_status === "planned")
                        ? [
                            opens("quote", "Teklif hazırla"),
                            ...(isDraft
                              ? [
                                  {
                                    id: "present",
                                    label: "Teklifsiz sun",
                                    isWrite: true,
                                    onSelect: present,
                                  },
                                ]
                              : []),
                          ]
                        : []),
                      ...(agreed.length === 0
                        ? []
                        : [
                            opens("instalments", "Ödeme planı yap"),
                            ...(profile.isModuleOn("labwork")
                              ? [opens("labwork", "Laboratuvara gönder")]
                              : []),
                          ]),
                      // Said already of some of it, or a plan being prepared again: it can change.
                      ...((isDraft || waiting.length === 0) &&
                      decidable.some(
                        (item) => isDecided(item) || item.charged !== null
                      )
                        ? [opens("decide", "Kararı değiştir")]
                        : []),
                      ...(isPriced && items.length > 0 && isDiscountOpen(plan)
                        ? [opens("discount", "İskonto uygula")]
                        : []),
                      opens("edit", "Bilgileri düzenle"),
                      ...(isDraft
                        ? [
                            opens(
                              "remove",
                              isPriced ? "Boş planı sil" : "Planı sil",
                              {
                                isDanger: true,
                              }
                            ),
                          ]
                        : [opens("revise", "Planı değiştir")]),
                      ...(!isPriced && status === "in_progress"
                        ? [
                            {
                              id: "takeBack",
                              label: "Vermeyi geri al",
                              isWrite: true,
                              onSelect: () =>
                                run(
                                  "plans.takeBack",
                                  { plan: id },
                                  "Plan yeniden düzenlenebilir; yanlışsa silebilirsiniz."
                                ),
                            },
                            {
                              id: "finish",
                              label: "Planı bitir",
                              isWrite: true,
                              onSelect: () =>
                                run(
                                  "plans.finish",
                                  { plan: id },
                                  "Plan bitirildi."
                                ),
                            },
                          ]
                        : []),
                    ]),
              ]
        }
        activeTabId={tab}
        onTabChange={(to) => navigation.replace({ view: "plan", id, tab: to })}
        isLoading={load.isLoading && plan === null}
        error={load.error}
        onRetry={load.reload}
        testId="plan"
        tabs={withAlertNote(plan?.client_alert, [
          ...(!isPriced
            ? []
            : [
                {
                  id: "items",
                  label: "Kalemler",
                  count: items.length,
                  frame: "cards" as const,
                  content: (
                    <>
                      {plan !== null &&
                        textOf(plan, "decline_reason") !== null && (
                          <Alert tone="info" title="Vazgeçme nedeni">
                            {textOf(plan, "decline_reason")}
                          </Alert>
                        )}
                      {changedPrice.length > 0 && (
                        <Alert tone="info" title="Taksitler eski fiyattan">
                          {`${changedPrice
                            .map(
                              ({ charged, net, service_name }) =>
                                `${service_name}: taksitlerde ${formatMoney(charged ?? 0)}, planda ${formatMoney(net)}`
                            )
                            .join(
                              " · "
                            )}. Kabul edildiğinde taksitler yeni fiyata göre değişir.`}
                        </Alert>
                      )}
                      {(phases.length === 0
                        ? [{ name: "", items: [] }]
                        : phases
                      ).map(({ name, items: rows }, index) => {
                        const title =
                          name === ""
                            ? phases.length > 1
                              ? "Grubu yazılmamış"
                              : "Kalemler"
                            : name;
                        return (
                          <TableCard
                            key={name}
                            title={title}
                            toolbar={
                              isDraft && items.length > 0 && index === 0
                                ? addButton("Kalem ekle", "item")
                                : undefined
                            }
                            totals={
                              phases.length > 1 && (
                                <TotalsList
                                  items={[
                                    {
                                      term: `${title} toplamı`,
                                      description: formatMoney(
                                        rows
                                          .filter(isInTotal)
                                          .reduce(
                                            (sum, { total }) => sum + total,
                                            0
                                          )
                                      ),
                                    },
                                  ]}
                                />
                              )
                            }
                          >
                            <RecordTable<Row>
                              record="plans.item"
                              onChanged={load.reload}
                              // Before it is shown; a tooth and its face are written together.
                              canEdit={(row, key) =>
                                isDraft &&
                                !["done", "in_progress"].includes(
                                  (row as Item).item_status
                                ) &&
                                (key !== "area" ||
                                  textOf(row, "detail") === null)
                              }
                              label={title}
                              rows={[...rows]}
                              emptyMessage="Yapılacak işleri kalem kalem yazın."
                              columns={itemColumns}
                              {...(isDraft
                                ? {
                                    onRowActivate: (row: Row) =>
                                      setDialog({
                                        kind: "item",
                                        row: row as Item,
                                      }),
                                  }
                                : {})}
                            />
                          </TableCard>
                        );
                      })}
                      {plan !== null && plan.discount > 0 && (
                        <ContentCard title="Plan toplamı">
                          <TotalsList
                            items={[
                              {
                                term: "Ara toplam",
                                description: formatMoney(
                                  plan.total + plan.discount
                                ),
                              },
                              {
                                term: discountName(discountOfRow(plan)),
                                description: `−${formatMoney(plan.discount)}`,
                              },
                              {
                                term: "Genel toplam",
                                description: formatMoney(plan.total),
                              },
                            ]}
                          />
                        </ContentCard>
                      )}
                    </>
                  ),
                },
              ]),
          ...planTabs.map(({ render, ...slot }) => ({
            ...slot,
            frame: "cards" as const,
            content: plan === null ? null : render(id, status),
          })),
          {
            id: "goals",
            label: term("goal.plural"),
            count: goals.length,
            frame: "cards",
            content: (
              <TableCard
                title={term("goal.plural")}
                toolbar={
                  isOld ? undefined : addButton(`${term("goal")} ekle`, "goal")
                }
              >
                <RecordTable<Row>
                  record="plans.goal"
                  onChanged={load.reload}
                  // A goal made of others is as far as they are.
                  canEdit={(row, key) =>
                    !isOld &&
                    (key !== "progress" || placeOf(row.id)?.isParent !== true)
                  }
                  label={term("goal.plural")}
                  rows={placed.map(({ goal }) => goal)}
                  emptyMessage={`Yazılmış ${lower("goal")} yok.`}
                  columns={[
                    {
                      key: "text",
                      label: term("goal"),
                      isAlwaysVisible: true,
                      render: (row) => (
                        <span
                          className="hd-practice-goal"
                          data-depth={placeOf(row.id)?.depth}
                        >
                          {String(row["text"])}
                        </span>
                      ),
                    },
                    choice("level", "Düzey", GOAL_LEVELS),
                    text("criterion", "Ölçüt"),
                    {
                      key: "progress",
                      label: "İlerleme",
                      isNumeric: true,
                      render: (row) => `%${String(row["progress"])}`,
                    },
                    state("goal_status", GOAL_STATUSES, {
                      open: "info",
                      achieved: "success",
                    }),
                  ]}
                  {...(isOld
                    ? {}
                    : {
                        onRowActivate: (row: Row) =>
                          setDialog({ kind: "goal", row }),
                      })}
                />
              </TableCard>
            ),
          },
          ...(hasQuotes
            ? [
                {
                  id: "quotes",
                  label: term("quote.plural"),
                  count: quotes.length,
                  content: (
                    <DataTable<Row>
                      label={term("quote.plural")}
                      rows={[...quotes]}
                      getRowKey={(row) => row.id}
                      emptyMessage="Verilmiş teklif yok."
                      onRowActivate={(row) =>
                        print({ output: "quote", record: row.id })
                      }
                      columns={closed("final", [
                        { ...text("number", "No"), isAlwaysVisible: true },
                        day("date", "Tarih"),
                        money("payable", "Tutar"),
                        state("decision", QUOTE_DECISIONS, QUOTE_TONES),
                        {
                          ...rowActions,
                          render: (row) =>
                            row["decision"] === "waiting" ? (
                              <RowButton
                                reads={[load]}
                                label="Kabul edildi"
                                onClick={() =>
                                  run(
                                    "quotes.accept",
                                    { quote: row.id },
                                    "Teklif kabul edildi."
                                  )
                                }
                              />
                            ) : null,
                        },
                      ])}
                    />
                  ),
                },
              ]
            : []),
          ...(revisions.length < 2
            ? []
            : [
                {
                  id: "revisions",
                  label: "Önceki hâlleri",
                  content: (
                    <DataTable<Revision>
                      label="Planın hâlleri"
                      rows={[...revisions]}
                      getRowKey={(row) => row.id}
                      emptyMessage=""
                      onRowActivate={(row) =>
                        navigation.navigate({ view: "plan", id: row.id })
                      }
                      columns={closed("log", [
                        {
                          key: "revision",
                          label: "Hangisi",
                          isAlwaysVisible: true,
                          render: (row) => `${String(row.revision)}. hâli`,
                        },
                        {
                          key: "at",
                          label: "Açıldı",
                          render: (row) => formatDateTime(row.at),
                        },
                        {
                          key: "reason",
                          isWrapped: true,
                          label: "Nedeni",
                          render: (row) => row.reason || "–",
                        },
                        {
                          key: "status",
                          label: "Durum",
                          render: (row) => labelOf(PLAN_STATUSES, row.status),
                        },
                      ])}
                    />
                  ),
                },
              ]),
        ])}
      />
      {plan === null || opened === null ? null : opened.kind === "item" ? (
        <ProgramRecordDialog
          record="plan_item"
          title={opened.row === null ? "Kalem ekle" : opened.row.service_name}
          row={opened.row}
          fields={ITEM_FIELDS}
          renderField={{
            phase: ({ control, value, onChange }) => (
              <WordInput
                control={control}
                value={typeof value === "string" ? value : ""}
                onChange={onChange}
                words={[
                  ...new Set([
                    ...profile.lists.planPhases,
                    ...phases.map(({ name }) => name),
                  ]),
                ].filter((name) => name !== "")}
              />
            ),
          }}
          {...(opened.row === null ? { initial: { plan: id } } : {})}
          onClose={close}
          onSaved={changed}
        />
      ) : opened.kind === "goal" ? (
        <ProgramRecordDialog
          record="goal"
          title={opened.row === null ? `${term("goal")} ekle` : term("goal")}
          row={opened.row}
          // What a goal made of others has reached is told by those.
          fields={GOAL_FIELDS.filter(
            (field) =>
              field !== "progress" ||
              opened.row === null ||
              placeOf(opened.row.id)?.isParent !== true
          )}
          {...(opened.row === null ? { initial: { plan: id } } : {})}
          onClose={close}
          onSaved={changed}
        />
      ) : opened.kind === "edit" ? (
        <ProgramRecordDialog
          record="plan"
          title={plan.title}
          row={plan}
          fields={[
            "title",
            ...(planKind === null ? ["plan_kind"] : []),
            "staff",
            "valid_to",
          ]}
          onClose={close}
          onSaved={changed}
        />
      ) : opened.kind === "decide" ? (
        <DecisionDialog
          plan={id}
          items={decidable}
          onClose={close}
          onDone={() => {
            toast.success("Karar yazıldı.");
            changed();
          }}
        />
      ) : opened.kind === "quote" ? (
        <QuoteDialog
          plan={{ id, name: plan.title }}
          onClose={close}
          onDone={(quote) => {
            changed();
            void print({ output: "quote", record: quote.id });
          }}
        />
      ) : opened.kind === "instalments" ? (
        <InstalmentPlanDialog
          client={client}
          planItems={agreed.map((item) => item.id)}
          onClose={close}
          onDone={changed}
        />
      ) : opened.kind === "labwork" ? (
        <LabWorkDialog client={client} onClose={close} onDone={changed} />
      ) : opened.kind === "book" ? (
        <BookingDialog
          ask={{
            client,
            ...(plan.staff === null ? {} : { staff: plan.staff }),
            ...(opened.accepts === undefined
              ? {}
              : {
                  accepts: {
                    plan: id,
                    items: opened.accepts.map((item) => item.id),
                    total: opened.accepts.reduce(
                      (sum, { net }) => sum + net,
                      0
                    ),
                  },
                }),
            ...(opened.item === undefined
              ? {}
              : {
                  service: {
                    id: opened.item.service,
                    name: opened.item.service_name,
                  },
                  planItem: opened.item.id,
                }),
          }}
          onClose={close}
          onBooked={changed}
        />
      ) : opened.kind === "revise" ? (
        <ReasonDialog
          title="Plan değiştirilsin mi?"
          description={
            isPriced
              ? "Planın bugünkü hâli saklanır. Yapılmış işler olduğu gibi kalır, ötekileri değiştirirsiniz."
              : "Planın bugünkü hâli saklanır; değişiklikleri kopyasında yaparsınız."
          }
          submitLabel="Planı değiştir"
          onClose={close}
          onSubmit={async (reason) => {
            const { id: made } = await call<{ id: string }>("plans.revise", {
              plan: id,
              reason,
            });
            close();
            navigation.navigate({ view: "plan", id: made });
          }}
        />
      ) : opened.kind === "discount" ? (
        <DiscountDialog
          title={plan.title}
          total={plan.total + plan.discount}
          value={discountOfRow(plan)}
          onClose={close}
          onSave={async (discount) => {
            await call("plans.discount.set", { plan: id, discount });
            changed();
          }}
        />
      ) : opened.kind === "give" ? (
        <ConfirmDialog
          isOpen
          title="Plan böyle verilsin mi?"
          description={opened.concerns}
          confirmLabel="Böyle ver"
          onClose={close}
          onConfirm={() => give(["concerns"])}
        />
      ) : (
        <ConfirmDialog
          isOpen
          variant="destructive"
          title={`${plan.title} silinsin mi?`}
          description={
            isPriced
              ? "Yalnız kalemi ve hedefi olmayan, sunulmamış plan silinir."
              : plan.revision > 1
                ? "Hazırladığınız değişiklik silinir; önceki plan yürürlüğe döner."
                : "Henüz verilmemiş plan, içindekilerle birlikte silinir."
          }
          confirmLabel="Sil"
          onClose={close}
          onConfirm={() =>
            act(async () => {
              await call("plans.plan:remove", { id, version: plan.version });
              navigation.replace({ view: "plans" });
              toast.success(`${plan.title} silindi.`);
            })
          }
        />
      )}
    </>
  );
};

export { PlanPage };
