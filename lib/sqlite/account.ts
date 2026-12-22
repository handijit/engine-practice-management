import type { AccountId, CustomerStatement } from "@handijitcom/domain-party";
import { customerStatement } from "@handijitcom/domain-party/sqlite";

import type { PracticeWorld } from "./world";

/** An account now (Güncel borç). */
type AccountState = {
  readonly balance: number;
  readonly overdue: number;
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
    range?: { readonly from?: string; readonly to?: string }
  ) => CustomerStatement;
};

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
        overdue: ledger
          .openDebts({ accountId: accountId as AccountId, today })
          .filter((debt) => debt.overdue)
          .reduce((sum, { movement }) => sum + movement.openAmount, 0),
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
export { createAccounts };
