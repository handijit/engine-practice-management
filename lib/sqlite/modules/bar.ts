import {
  barReason,
  practiceError,
} from "@handijitcom/engine-practice-management";
import type { BarFigureId } from "@handijitcom/engine-practice-management";
import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";

import { nothing } from "../input";
import type { PracticeWorld } from "../world";

/** The appointments that hold their hour: neither cancelled nor missed. */
const HELD = ["planned", "confirmed", "arrived", "done"];

/** A page of the institutions with what each owes. */
type Owing = {
  readonly rows: readonly { readonly balance: number }[];
  readonly nextCursor: string | null;
};

/** `dashboard.bar`: the figures under every page, each read of the list it opens. */
const barModule = (
  { clock, operations, program }: PracticeWorld,
  /** The engine's own table: a figure asks the channel its list asks. */
  table: () => OperationTable
): OperationTable => {
  const ask = <T>(channel: string, input: unknown): T => {
    // A record's list answers its page as it is, an operation what became of it.
    const answer = table()[channel]?.(input) as
      | T
      | { readonly ok: true; readonly value: T }
      | { readonly ok: false; readonly message: string };
    if (typeof answer !== "object" || answer === null || !("ok" in answer))
      return answer as T;
    if (!answer.ok)
      throw practiceError("INVALID", `${channel}: ${answer.message}`);
    return answer.value;
  };
  const count = (channel: string, input: object): number =>
    ask<{ total: number }>(channel, { limit: 1, ...input }).total;
  const held = (kind: string): number =>
    ask<{ kind: string; balance: number }[]>("treasury.accounts", undefined)
      .filter((account) => account.kind === kind)
      .reduce((sum, { balance }) => sum + balance, 0);
  /** What is owed only: one an institution paid too much of is no less of another's debt. */
  const owedByInstitutions = (): number => {
    let sum = 0;
    let cursor: string | null = null;
    do {
      const page: Owing = ask("party.institution:list", { cursor });
      for (const { balance } of page.rows) sum += Math.max(0, balance);
      cursor = page.nextCursor;
    } while (cursor !== null);
    return sum;
  };
  const read = (id: BarFigureId): number => {
    const date = { from: clock.today(), to: clock.today() };
    const reason = barReason(id);
    if (reason !== null) return count("followups.list", { kinds: [reason] });
    switch (id) {
      case "visits":
        return count("calendar.appointment:list", {
          filters: { date, status: HELD },
        });
      case "waiting":
        return count("reception.visit:list", {
          filters: { date, status: ["waiting"] },
        });
      case "active":
        return count(
          `party.${program.clients === "animals" ? "animal" : "client"}:list`,
          { filters: { status: ["active"] } }
        );
      case "receivable":
        return ask<{ amount: number }>("party.account.debtors", {
          institutions: false,
          limit: 1,
        }).amount;
      case "institutions":
        return owedByInstitutions();
      case "critical":
        return count("catalog.product:list", { filters: { critical: true } });
      default:
        return held(id);
    }
  };
  return operationTable(operations, "dashboard", {
    "dashboard.bar": operation({
      input: nothing,
      run: () =>
        Object.fromEntries(program.bar.map((id) => [id, read(id)])) as Record<
          string,
          number
        >,
    }),
  });
};

export { barModule };
