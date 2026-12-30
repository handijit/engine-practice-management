import { createStore } from "@handijitcom/data/sqlite";

import type { PlanItemRow } from "./plans";
import { PRACTICE_TABLE } from "./schema";
import type { PracticeWorld } from "./world";

type Sum =
  | "accepted_amount"
  | "accepted"
  | "declined"
  | "given_up_amount"
  | "offered_amount"
  | "offered"
  | "postponed";
type Sums = Readonly<Record<Sum, number>>;

const COLUMNS: readonly Sum[] = [
  "offered",
  "offered_amount",
  "accepted",
  "accepted_amount",
  "postponed",
  "declined",
  "given_up_amount",
];

type PlanDecisions = {
  /**
   * Writes on today what became of an item since it was last written: a day before never changes.
   * A work agreed to and given up on the same day leaves nothing of either.
   */
  readonly write: (
    item: PlanItemRow,
    more: {
      readonly amount: number;
      readonly staffId: string | null;
      /** It is shown to the client today, for the first time or in a new version. */
      readonly isOffered?: boolean;
      /** The client's yes was written by mistake: it is taken back. */
      readonly isUndecided?: boolean;
      /** It was taken out of the plan. */
      readonly isRemoved?: boolean;
    }
  ) => void;
};

/** What each day said of a plan's items: shown, agreed to, given up (`practice_plan_item_decision_day`). */
const createPlanDecisions = ({
  clock,
  data,
}: Pick<PracticeWorld, "clock" | "data">): PlanDecisions => {
  const days = createStore(data, PRACTICE_TABLE.plan_item_decision_day);
  const soFar = data.db.prepare(
    `SELECT ${COLUMNS.map((column) => `COALESCE(SUM(${column}), 0) AS ${column}`).join(", ")}
     FROM practice_plan_item_decision_day WHERE plan_item_id = ? AND deleted_at IS NULL`
  );
  const write: PlanDecisions["write"] = (
    item,
    {
      amount,
      isOffered = false,
      isRemoved = false,
      isUndecided = false,
      staffId,
    }
  ) => {
    const { reason, service_id, status } = item;
    const changed_on = clock.today();
    const [today] = days.list({
      where: "plan_item_id = ? AND changed_on = ?",
      params: [item.id, changed_on],
    });
    const was = soFar.get(item.id) as Sums;
    // Nobody was ever shown it.
    if (isRemoved && was.offered === 0) return;
    const now: Record<Sum, number> = { ...was };
    if (isOffered) Object.assign(now, { offered: 1, offered_amount: amount });
    const isAgreed = ["accepted", "in_progress", "done"].includes(status);
    const isGivenUp =
      isRemoved || status === "declined" || status === "cancelled";
    now.postponed = !isRemoved && status === "postponed" ? 1 : 0;
    now.declined = isGivenUp ? 1 : 0;
    if (isGivenUp) {
      // What was agreed to today was a slip of the hand; what was before it is given up today.
      const slip = Math.min(
        was.accepted_amount - was.given_up_amount,
        Math.max(0, (today?.["accepted_amount"] ?? 0) as number)
      );
      now.accepted_amount -= slip;
      if (((today?.["accepted"] ?? 0) as number) > 0) now.accepted = 0;
      now.given_up_amount = now.accepted_amount;
    } else if (isAgreed)
      Object.assign(now, {
        accepted: 1,
        accepted_amount: amount,
        given_up_amount: 0,
      });
    else if (isUndecided || status === "postponed")
      Object.assign(now, {
        accepted: 0,
        accepted_amount: 0,
        given_up_amount: 0,
      });
    // Written anew in the plan being prepared, it stays agreed to as it was until it is asked again.
    else now.given_up_amount = 0;
    if (COLUMNS.every((column) => now[column] === was[column])) return;
    const row = {
      service_id,
      staff_id: staffId,
      status: isRemoved ? "declined" : isAgreed ? "accepted" : status,
      reason: isRemoved ? "Plandan çıkarıldı" : reason,
      ...Object.fromEntries(
        COLUMNS.map((column) => [
          column,
          ((today?.[column] ?? 0) as number) + now[column] - was[column],
        ])
      ),
    };
    if (today === undefined)
      days.insert({ plan_item_id: item.id, changed_on, ...row });
    else days.update(today["id"] as string, today["version"] as number, row);
  };
  return { write };
};

export type { PlanDecisions };
export { createPlanDecisions };
