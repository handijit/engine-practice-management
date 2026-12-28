import type {
  AccountId,
  CustomerStatement,
  OpenDebt,
} from "@handijitcom/domain-party";
import { customerStatement } from "@handijitcom/domain-party/sqlite";

import type { PracticeWorld } from "./world";

/** An account now (Güncel borç). */
type AccountState = {
  readonly balance: number;
  /**
   * What is paid now: the debts without a day and those due by today, or else the ones due next. An
   * instalment of a later month is not asked for with today's work.
   */
  readonly payNow: number;
  /** The part of the balance past its payment day. */
  readonly overdueAmount: number;
  readonly dueDate: string | null;
  readonly overdueDays: number;
  readonly oldestOpenDate: string | null;
};

/** The accounts (ORTAK section 17) as the engine's modules read them. */
type PracticeAccounts = {
  readonly state: (accountId: string) => AccountState;
  /** Every movement named by its document (`hooks.statementSources`), with what is owed after it. */
  readonly statement: (
    accountId: string,
    range?: {
      readonly from?: string;
      readonly to?: string;
      /** What was taken back stays, with the line that took it back: for the screen, not the paper. */
      readonly cancelled?: boolean;
    }
  ) => CustomerStatement;
};

const payNow = (
  debts: readonly OpenDebt[],
  today: string,
  balance: number
): number => {
  const parts = debts.flatMap(({ movement, parts: due }) =>
    due.length === 0
      ? [{ day: "", open: movement.openAmount as number }]
      : due.map(({ dueOn, openAmount }) => ({
          day: dueOn <= today ? "" : dueOn,
          open: openAmount as number,
        }))
  );
  const [first = ""] = parts
    .filter(({ open }) => open > 0)
    .map(({ day }) => day)
    .toSorted();
  const sum = parts
    .filter(({ day }) => day === first)
    .reduce((total, { open }) => total + open, 0);
  return Math.max(0, Math.min(sum, balance));
};

/** A line's document as the statement names it; one that takes another back says so. */
const takenBack = (name: string, isReversal: boolean | undefined): string =>
  isReversal === true ? `${name} (geri alındı)` : name;

const createAccounts = ({
  clock,
  hooks,
  services: { party },
}: Pick<PracticeWorld, "clock" | "hooks" | "services">): PracticeAccounts => {
  const { ledger } = party;
  return {
    state: (accountId) => {
      const today = clock.today();
      const summary = ledger.accountSummary(accountId as AccountId, { today });
      return {
        balance: summary.balance,
        payNow: payNow(
          ledger.openDebts({ accountId: accountId as AccountId, today }),
          today,
          summary.balance
        ),
        overdueAmount: summary.overdueAmount,
        dueDate: summary.dueDate,
        overdueDays: summary.overdueDays,
        oldestOpenDate: summary.oldestOpenDate,
      };
    },
    statement: (accountId, range = {}) =>
      customerStatement(
        { ledger, sources: hooks.statementSources },
        accountId as AccountId,
        range
      ),
  };
};

export type { AccountState, PracticeAccounts };
export { createAccounts, takenBack };
