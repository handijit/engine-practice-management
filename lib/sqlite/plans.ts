import type { Row } from "@handijitcom/data";
import { createStore } from "@handijitcom/data/sqlite";
import type { WholeDiscount } from "@handijitcom/engine-practice-management";
import {
  discountOf,
  practiceError,
  PRACTICE_RECORD_TYPES,
  spreadDiscount,
} from "@handijitcom/engine-practice-management";

import { lira } from "./lira";
import { createPlanDecisions } from "./plan-decisions";
import { PRACTICE_TABLE } from "./schema";
import type { PracticeWorld } from "./world";

type PlanStatus =
  | "accepted"
  | "completed"
  | "declined"
  | "draft"
  | "in_progress"
  | "partially_accepted"
  | "presented"
  | "superseded";

type PlanItemStatus =
  | "accepted"
  | "cancelled"
  | "declined"
  | "done"
  | "in_progress"
  | "planned"
  | "postponed";

type PlanRow = {
  readonly id: string;
  readonly version: number;
  readonly client_id: string;
  readonly kind: string;
  readonly title: string;
  readonly revision: number;
  readonly previous_id: string | null;
  readonly staff_id: string | null;
  readonly status: PlanStatus;
  readonly presented_on: string | null;
  readonly decided_on: string | null;
  readonly valid_to: string | null;
  /** What is taken off the whole plan: a share of it, or an amount. */
  readonly discount_rate: number | null;
  readonly discount_amount: number | null;
};

type PlanItemRow = {
  readonly id: string;
  readonly version: number;
  readonly plan_id: string;
  readonly service_id: string;
  readonly phase: string;
  readonly stage_chain_json: string;
  readonly stage_index: number;
  readonly attributes_json: string;
  readonly quantity: number;
  readonly unit_price: number;
  readonly discount: number;
  /** What of it is the item's part of the plan's own discount. */
  readonly whole_discount: number | null;
  readonly status: PlanItemStatus;
  readonly reason: string;
  readonly remind_on: string | null;
  readonly sort_order: number;
};

/** What a person says of an item of a plan. */
type PlanDecision = {
  readonly item: string;
  /** Undecided: what was said before is taken back. */
  readonly decision: "accepted" | "declined" | "postponed" | "undecided";
  readonly reason?: string | undefined;
  readonly remindOn?: string | undefined;
};

/** The names of an item's stages, in their order. */
const stagesOf = (row: Readonly<Record<string, unknown>>): string[] =>
  JSON.parse(row["stage_chain_json"] as string) as string[];

/** What an item costs, in kuruş, with its discount taken off. */
const itemTotal = (
  item: Pick<PlanItemRow, "discount" | "quantity" | "unit_price">
): number => item.quantity * item.unit_price - item.discount;

/** What an item costs before what is taken off the whole plan. */
const itemBase = (
  item: Pick<
    PlanItemRow,
    "discount" | "quantity" | "unit_price" | "whole_discount"
  >
): number => itemTotal(item) + (item.whole_discount ?? 0);

const isOneOf =
  (...wanted: readonly PlanItemStatus[]) =>
  ({ status }: { readonly status: PlanItemStatus }): boolean =>
    wanted.includes(status);

/** Where a presented plan stands: its items say it. */
const planStatusOf = (
  items: readonly { readonly status: PlanItemStatus }[]
): PlanStatus => {
  const live = items.filter(({ status }) => status !== "cancelled");
  if (live.every(isOneOf("declined"))) return "declined";
  if (live.every(isOneOf("declined", "done"))) return "completed";
  if (live.some(isOneOf("in_progress", "done"))) return "in_progress";
  if (live.every(isOneOf("accepted"))) return "accepted";
  return live.some(isOneOf("accepted")) ? "partially_accepted" : "presented";
};

/** The plans' own rules, for the operations and for the modules that move a plan on. */
type PracticePlans = {
  readonly plan: (id: string) => PlanRow;
  readonly item: (id: string) => PlanItemRow;
  /** Whether the next stage finishes the item. */
  readonly isLastStage: (id: string) => boolean;
  readonly itemsOf: (planId: string) => PlanItemRow[];
  /** Refuses a plan a newer revision replaced. */
  readonly needCurrent: (id: string) => PlanRow;
  readonly present: (id: string) => void;
  /** A plan of the sector's own content goes to the client: there is no price to say yes to. */
  readonly give: (id: string) => void;
  /** It was given by mistake: it is prepared again, and can be deleted. */
  readonly takeBack: (id: string) => void;
  /** The revision being prepared is given up: the one before it goes on. */
  readonly resume: (id: string) => void;
  /** The revision after it stands again. */
  readonly replace: (id: string) => void;
  /** It has served its time. */
  readonly finish: (id: string) => void;
  readonly decide: (id: string, decisions: readonly PlanDecision[]) => void;
  /** The plan's next revision; what goes on moves to it with everything that hangs on it. */
  readonly revise: (id: string, reason: string) => string;
  /** Takes so much off the whole plan, over what is not charged yet; null: nothing any more. */
  readonly takeOff: (id: string, whole: WholeDiscount | null) => void;
  /** Works the plan's discount out again after its items changed. */
  readonly spread: (id: string) => void;
  /** The item's discounts as its charge takes them. */
  readonly discountsOf: (item: PlanItemRow) => {
    readonly discount: number;
    readonly whole: WholeDiscount | null;
  };
  /** Says on today that an item was taken out of its plan, or put back in it. */
  readonly tell: (itemId: string, isRemoved: boolean) => void;
  /** The item's next stage; past the last one it is done. */
  readonly advance: (itemId: string, staffId?: string | null) => PlanItemRow;
  /** One stage back: the encounter that did it was opened again. */
  readonly retreat: (itemId: string) => PlanItemRow;
};

const createPlans = ({
  clock,
  data,
  hooks,
}: Pick<PracticeWorld, "clock" | "data" | "hooks">): PracticePlans => {
  const plans = createStore(data, PRACTICE_TABLE.plan);
  const items = createStore(data, PRACTICE_TABLE.plan_item);
  const goals = createStore(data, PRACTICE_TABLE.goal);
  const days = createStore(data, PRACTICE_TABLE.plan_item_day);

  const decisions = createPlanDecisions({ clock, data });

  const plan = (id: string): PlanRow => {
    const row = plans.get(id);
    if (row === undefined) throw practiceError("NOT_FOUND", "Plan bulunamadı.");
    return row as unknown as PlanRow;
  };
  const item = (id: string): PlanItemRow => {
    const row = items.get(id);
    if (row === undefined)
      throw practiceError("NOT_FOUND", "Plan kalemi bulunamadı.");
    return row as unknown as PlanItemRow;
  };
  const itemsOf = (planId: string): PlanItemRow[] =>
    items.list({
      where: "plan_id = ?",
      params: [planId],
      orderBy: "sort_order, created_at, id",
    }) as unknown as PlanItemRow[];
  const needCurrent = (id: string): PlanRow => {
    const row = plan(id);
    if (row.status === "superseded")
      throw practiceError(
        "LOCKED",
        "Bu plan sonradan değiştirildi; önceki hâli değişmez."
      );
    return row;
  };

  /** Writes where the plan stands after its items changed. */
  const settle = (id: string, more: Row = {}): void => {
    const row = plan(id);
    const now = itemsOf(id);
    const status = planStatusOf(now);
    plans.update(id, row.version, {
      ...more,
      status,
      decline_reason:
        status === "declined"
          ? [...new Set(now.map(({ reason }) => reason))]
              .filter((reason) => reason !== "")
              .join("; ")
          : "",
    });
  };

  const chargeOf = data.db.prepare(
    `SELECT 1 FROM practice_charge WHERE source_type = '${PRACTICE_RECORD_TYPES.planItem}'
       AND source_id = ? AND status = 'live' AND deleted_at IS NULL`
  );
  const isCharged = ({ id }: PlanItemRow): boolean =>
    chargeOf.get(id) !== undefined;
  const wholeOf = (row: PlanRow): WholeDiscount | null =>
    row.discount_rate === null && row.discount_amount === null
      ? null
      : { rate: row.discount_rate, amount: row.discount_amount ?? 0 };
  /** What the plan's discount is of: what nobody has said no to. */
  const counted = (id: string): PlanItemRow[] =>
    itemsOf(id).filter(
      (each) => !isOneOf("declined", "postponed", "cancelled")(each)
    );
  /** Writes on today what changed of a plan's items; one being prepared says nothing yet. */
  const tellAll = (
    id: string,
    {
      isOffered = false,
      undecided = [],
    }: {
      readonly isOffered?: boolean;
      readonly undecided?: readonly string[];
    } = {}
  ): void => {
    const row = plan(id);
    if (row.status === "draft") return;
    for (const each of itemsOf(id))
      decisions.write(each, {
        amount: itemTotal(each),
        staffId: row.staff_id,
        isOffered,
        isUndecided: undecided.includes(each.id),
      });
  };
  const tell: PracticePlans["tell"] = (itemId, isRemoved) => {
    const row = items.require(itemId, {
      deleted: true,
    }) as unknown as PlanItemRow;
    decisions.write(row, {
      amount: itemTotal(row),
      staffId: plan(row.plan_id).staff_id,
      isRemoved,
    });
  };
  const spread: PracticePlans["spread"] = (id) => {
    const whole = wholeOf(plan(id));
    const live = counted(id);
    // What is charged keeps what was taken off it; an amount goes over the rest.
    const kept = live.filter(isCharged);
    const isKept = ({ id: item }: PlanItemRow): boolean =>
      kept.some((each) => each.id === item);
    const open = live.filter((each) => !isKept(each));
    const left =
      whole === null
        ? 0
        : whole.amount -
          kept.reduce((sum, each) => sum + (each.whole_discount ?? 0), 0);
    const shares =
      whole === null
        ? []
        : whole.rate === null
          ? spreadDiscount(Math.max(0, left), open.map(itemBase))
          : open.map((each) => discountOf(itemBase(each), whole));
    for (const each of itemsOf(id)) {
      if (isKept(each) || each.status === "cancelled") continue;
      const at = open.findIndex((other) => other.id === each.id);
      const share = shares[at] ?? null;
      if (share === each.whole_discount) continue;
      items.update(each.id, each.version, {
        discount: each.discount - (each.whole_discount ?? 0) + (share ?? 0),
        whole_discount: share,
      });
    }
  };
  const takeOff: PracticePlans["takeOff"] = (id, whole) => {
    const row = needCurrent(id);
    if (row.status === "declined" || row.status === "completed")
      throw practiceError(
        "WRONG_STATUS",
        "Biten ya da vazgeçilen planın iskontosu değişmez."
      );
    const live = counted(id);
    const kept = live.filter(isCharged);
    if (live.length > 0 && kept.length === live.length)
      throw practiceError(
        "WRONG_STATUS",
        "Bu planın işleri ücrete yazılmış; iskontoyu Tahsilat ve kasa'da ücretin üzerine yazın."
      );
    if (whole !== null && whole.rate === null) {
      if (whole.amount > live.reduce((sum, each) => sum + itemBase(each), 0))
        throw practiceError(
          "INVALID",
          "İskonto toplamdan büyük olamaz.",
          "amount"
        );
      const given = kept.reduce(
        (sum, each) => sum + (each.whole_discount ?? 0),
        0
      );
      if (whole.amount < given)
        throw practiceError(
          "INVALID",
          `Ücrete yazılmış işlerde ${lira(given)} iskonto var; daha az yazılamaz.`,
          "amount"
        );
    }
    plans.update(id, row.version, {
      discount_rate: whole?.rate ?? null,
      discount_amount:
        whole === null || whole.rate !== null ? null : whole.amount,
    });
    spread(id);
    tellAll(id);
  };
  const discountsOf: PracticePlans["discountsOf"] = (row) => ({
    discount: row.discount - (row.whole_discount ?? 0),
    whole:
      row.whole_discount === null
        ? null
        : {
            rate: plan(row.plan_id).discount_rate,
            amount: row.whole_discount,
          },
  });

  const present: PracticePlans["present"] = (id) => {
    const row = needCurrent(id);
    if (row.status !== "draft")
      throw practiceError("WRONG_STATUS", "Bu plan zaten sunuldu.");
    if (itemsOf(id).length === 0)
      throw practiceError("INVALID", "Önce plana kalem ekleyin.");
    settle(id, { presented_on: clock.today() });
    tellAll(id, { isOffered: true });
  };

  const give: PracticePlans["give"] = (id) => {
    const row = needCurrent(id);
    if (row.status !== "draft")
      throw practiceError("WRONG_STATUS", "Bu plan zaten verildi.");
    const written = hooks.planContent.reduce(
      (sum, count) => sum + count(id),
      goals.list({ where: "plan_id = ?", params: [id] }).length
    );
    if (written === 0)
      throw practiceError("INVALID", "Plan boş; önce içini yazın.");
    plans.update(id, row.version, {
      status: "in_progress",
      presented_on: clock.today(),
      decided_on: clock.today(),
    });
  };
  const takeBack: PracticePlans["takeBack"] = (id) => {
    const row = needCurrent(id);
    if (row.status === "draft" || itemsOf(id).length > 0)
      throw practiceError("WRONG_STATUS", "Yalnız verilmiş plan geri alınır.");
    plans.update(id, row.version, {
      status: "draft",
      presented_on: null,
      decided_on: null,
    });
  };
  const resume: PracticePlans["resume"] = (id) => {
    plans.update(id, plan(id).version, { status: "in_progress" });
  };
  const replace: PracticePlans["replace"] = (id) => {
    const row = needCurrent(id);
    plans.update(id, row.version, { status: "superseded" });
  };
  const finish: PracticePlans["finish"] = (id) => {
    const row = needCurrent(id);
    if (row.status !== "in_progress" || itemsOf(id).length > 0)
      throw practiceError("WRONG_STATUS", "Yalnız süren plan bitirilir.");
    plans.update(id, row.version, { status: "completed" });
  };

  const decide: PracticePlans["decide"] = (id, decided) => {
    const row = needCurrent(id);
    const today = clock.today();
    for (const { item: itemId, decision, reason = "", remindOn } of decided) {
      const chosen = item(itemId);
      if (chosen.plan_id !== id)
        throw practiceError("INVALID", "Kalem bu planın değil.");
      if (isOneOf("in_progress", "done", "cancelled")(chosen))
        throw practiceError(
          "WRONG_STATUS",
          "Başlamış, yapılmış ya da iptal edilmiş kalemin kararı değişmez."
        );
      if (decision === "undecided") {
        items.update(itemId, chosen.version, {
          status: "planned",
          reason: "",
          remind_on: null,
        });
        continue;
      }
      const isOpen = decision === "accepted";
      const why =
        reason.trim() === "" && decision === "declined"
          ? "Nedeni yazılmadı"
          : reason.trim();
      if (!isOpen && why === "")
        throw practiceError("INVALID", "Nedenini yazın.", "reason");
      if (!isOpen && (remindOn === undefined || remindOn <= today))
        throw practiceError(
          "INVALID",
          "Hatırlatma için ileri bir gün seçin.",
          "remindOn"
        );
      items.update(itemId, chosen.version, {
        status: decision,
        reason: isOpen ? "" : why,
        remind_on: isOpen ? null : (remindOn as string),
      });
    }
    settle(id, {
      presented_on: row.presented_on ?? today,
      decided_on: today,
    });
    spread(id);
    tellAll(id, {
      isOffered: row.presented_on === null,
      undecided: decided
        .filter(({ decision }) => decision === "undecided")
        .map(({ item: itemId }) => itemId),
    });
    hooks.events.emit({
      type: "practice.plan.decided",
      planId: id,
      clientId: row.client_id,
      items: decided.map(({ item: itemId, decision }) => ({
        itemId,
        decision,
      })),
    });
  };

  const revise: PracticePlans["revise"] = (id, reason) => {
    const row = needCurrent(id);
    if (row.status === "draft")
      throw practiceError(
        "WRONG_STATUS",
        "Hazırlanan plan zaten değiştirilebilir."
      );
    plans.update(id, row.version, { status: "superseded" });
    const next = plans.insert({
      client_id: row.client_id,
      kind: row.kind,
      title: row.title,
      staff_id: row.staff_id,
      valid_to: row.valid_to,
      status: "draft",
      revision: row.revision + 1,
      previous_id: id,
      revision_reason: reason,
      discount_rate: row.discount_rate,
      discount_amount: row.discount_amount,
    })["id"] as string;
    // Appointments, charges and laboratory work hang on the item itself, so the item goes on
    // to the new revision; the old one keeps a copy of what it said.
    for (const each of itemsOf(id)) {
      if (isOneOf("declined", "cancelled")(each)) continue;
      const { id: itemId, version, ...copy } = each;
      items.insert({
        ...Object.fromEntries(
          ITEM_COLUMNS.map((column) => [column, copy[column]])
        ),
        stage_chain_json: stagesOf(each),
        attributes_json: JSON.parse(each.attributes_json) as Row,
      });
      items.update(itemId, version, {
        plan_id: next,
        ...(each.status === "postponed"
          ? { status: "planned", reason: "", remind_on: null }
          : {}),
      });
    }
    const copies = new Map<string, string>();
    const tree = goals.list({ where: "plan_id = ?", params: [id] });
    const copyGoal = (goal: Row): string => {
      const known = copies.get(goal["id"] as string);
      if (known !== undefined) return known;
      const parent = tree.find((other) => other["id"] === goal["parent_id"]);
      const copyId = goals.insert({
        ...Object.fromEntries(
          GOAL_COLUMNS.map((column) => [column, goal[column]])
        ),
        parent_id: parent === undefined ? null : copyGoal(parent),
      })["id"] as string;
      copies.set(goal["id"] as string, copyId);
      return copyId;
    };
    for (const goal of tree) copyGoal(goal);
    for (const goal of tree)
      goals.update(goal["id"] as string, goal["version"] as number, {
        plan_id: next,
      });
    spread(next);
    hooks.events.emit({
      type: "practice.plan.revised",
      fromId: id,
      toId: next,
      clientId: row.client_id,
    });
    return next;
  };

  /** Adds an item to what today finished, or takes off today what was finished before. */
  const writeDay = (work: Row, sign: -1 | 1): void => {
    const changed_on = clock.today();
    const said = Object.fromEntries(
      DAY_COLUMNS.map((column) => [column, work[column]])
    );
    const [known] = days.list({
      where: `changed_on = ? AND ${DAY_COLUMNS.map((column) => `${column} IS ?`).join(" AND ")}`,
      params: [
        changed_on,
        ...DAY_COLUMNS.map((column) => work[column]),
      ] as never,
    });
    const sumOf = (column: "amount" | "quantity"): number =>
      ((known?.[column] ?? 0) as number) + sign * (work[column] as number);
    const sums = { quantity: sumOf("quantity"), amount: sumOf("amount") };
    if (known !== undefined)
      days.update(known["id"] as string, known["version"] as number, sums);
    else
      days.insert({
        ...said,
        changed_on,
        attributes_json: JSON.parse(work["attributes_json"] as string) as Row,
        ...sums,
      });
  };
  /** What stands as done of an item, as the day that finished it said it. */
  const lastDone = data.db.prepare(
    `SELECT plan_item_id, service_id, staff_id, attributes_json, SUM(quantity) AS quantity,
       SUM(amount) AS amount
     FROM practice_plan_item_day WHERE plan_item_id = ? AND deleted_at IS NULL
     GROUP BY service_id, staff_id, attributes_json HAVING SUM(quantity) > 0`
  );

  const advance: PracticePlans["advance"] = (itemId, staffId = null) => {
    const chosen = item(itemId);
    const row = needCurrent(chosen.plan_id);
    if (!isOneOf("accepted", "in_progress")(chosen))
      throw practiceError(
        "WRONG_STATUS",
        "Yalnız kabul edilmiş, bitmemiş kalem ilerler."
      );
    const stage = chosen.stage_index + 1;
    const isDone = stage >= stagesOf(chosen).length;
    items.update(itemId, chosen.version, {
      stage_index: stage,
      status: isDone ? "done" : "in_progress",
      done_on: isDone ? clock.today() : null,
    });
    // A revision still being prepared is presented first; its items say nothing of it yet.
    if (row.status !== "draft") settle(row.id);
    const doneBy = staffId ?? row.staff_id;
    if (isDone) {
      writeDay(
        {
          plan_item_id: itemId,
          service_id: chosen.service_id,
          staff_id: doneBy,
          attributes_json: chosen.attributes_json,
          quantity: chosen.quantity,
          amount: itemTotal(chosen),
        },
        1
      );
      hooks.events.emit({
        type: "practice.plan_item.done",
        itemId,
        clientId: row.client_id,
        staffId: doneBy,
        on: clock.today(),
      });
    }
    return item(itemId);
  };

  const retreat: PracticePlans["retreat"] = (itemId) => {
    const chosen = item(itemId);
    const row = needCurrent(chosen.plan_id);
    if (!isOneOf("in_progress", "done")(chosen))
      throw practiceError("WRONG_STATUS", "Kalem henüz başlamadı.");
    const stage = Math.max(chosen.stage_index - 1, 0);
    items.update(itemId, chosen.version, {
      stage_index: stage,
      status: stage === 0 ? "accepted" : "in_progress",
      done_on: null,
    });
    if (row.status !== "draft") settle(row.id);
    if (chosen.status === "done") {
      for (const work of lastDone.all(itemId) as Row[]) writeDay(work, -1);
      hooks.events.emit({
        type: "practice.plan_item.undone",
        itemId,
        clientId: row.client_id,
      });
    }
    return item(itemId);
  };

  return {
    plan,
    item,
    isLastStage: (itemId) => {
      const chosen = item(itemId);
      return chosen.stage_index + 1 >= stagesOf(chosen).length;
    },
    itemsOf,
    needCurrent,
    present,
    give,
    takeBack,
    resume,
    replace,
    finish,
    decide,
    revise,
    takeOff,
    spread,
    tell,
    discountsOf,
    advance,
    retreat,
  };
};

const ITEM_COLUMNS = [
  "plan_id",
  "service_id",
  "phase",
  "stage_index",
  "quantity",
  "unit_price",
  "discount",
  "whole_discount",
  "status",
  "reason",
  "remind_on",
  "sort_order",
] as const;
/** What a day says of a finished item, beside how much of it. */
const DAY_COLUMNS = [
  "plan_item_id",
  "service_id",
  "staff_id",
  "attributes_json",
] as const;
const GOAL_COLUMNS = [
  "plan_id",
  "level",
  "text",
  "criterion",
  "status",
  "progress_pct",
] as const;

export type { PlanDecision, PlanItemRow, PlanRow, PracticePlans };
export { createPlans, itemBase, itemTotal, planStatusOf, stagesOf };
