import { EngineError } from "@handijitcom/engine-kit";
import { z } from "zod";

import { answers, optionalText } from "./input";
import { lira } from "./lira";
import type { PracticeMoney } from "./money";
import { refuseWalkIn } from "./walk-in";
import type { PracticeWorld } from "./world";

/** What a cancellation is told: why (it may stay unsaid) and what becomes of the money taken. */
const cancelling = {
  reason: optionalText,
  money: z.enum(["give_back", "keep"]).optional(),
  accept: answers,
};
type Cancelling = {
  readonly reason: string;
  readonly money?: "give_back" | "keep" | undefined;
  readonly accept: readonly string[];
};

/** Why a row was cancelled, for a history that always says one. */
const whyOf = ({ reason }: Pick<Cancelling, "reason">): string =>
  reason === "" ? "İptal edildi" : reason;

/**
 * Cancels work, and asks what becomes of what was paid of it (`details.ask`: "money"): given back
 * now, or left on the account for the next work. Nothing is cancelled until that is answered.
 */
const createCancelling =
  (
    { data, services: { party } }: Pick<PracticeWorld, "data" | "services">,
    money: Pick<PracticeMoney, "giveBack">
  ) =>
  <Result>(
    account: string,
    said: Cancelling,
    work: () => Result,
    /** Money that was waiting for this work already (a deposit) is asked about too. */
    isWaiting = false
  ): Result => {
    const theirs = (): number =>
      Math.max(0, -party.ledger.balance(account as never).balance);
    const before = isWaiting ? 0 : theirs();
    const result = work();
    const amount = theirs() - before;
    if (amount <= 0) return result;
    if (said.money === "keep") {
      refuseWalkIn({ data }, account);
      return result;
    }
    if (said.money === undefined)
      throw new EngineError(
        `${lira(amount)} alınmış. Bu para ne olsun?`,
        "BLOCKED",
        { details: { ask: "money", amount } }
      );
    money.giveBack({
      account,
      amount,
      note: whyOf(said),
      accept: said.accept,
    });
    return result;
  };

type CancelWork = ReturnType<typeof createCancelling>;

export type { CancelWork };
export { cancelling, createCancelling, whyOf };
