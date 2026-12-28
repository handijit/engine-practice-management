import type {
  AccountId,
  CustomerStatement,
  OpenDebt,
} from "@handijitcom/domain-party";
import type { PlanId } from "@handijitcom/domain-billing-schedule";
import { customerStatement } from "@handijitcom/domain-party/sqlite";

import { CHARGE_TYPE } from "./charges";
import { lineLabel } from "./instalments";
import { withoutPlanMoves } from "./statement";
import type { ChargeChange } from "./statement";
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

/** An instalment of a plan that is still being paid. */
type AccountInstalment = {
  readonly id: string;
  readonly plan: string;
  readonly label: string;
  readonly dueOn: string;
  readonly amount: number;
  readonly paid: number;
  readonly open: number;
};

/**
 * The statement, and beside it the instalments its debt is paid in. They are a part of what is
 * owed, not added to it, and stand as they are today whichever days are asked for.
 */
type PracticeStatement = CustomerStatement & {
  readonly instalments: readonly AccountInstalment[];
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
  ) => PracticeStatement;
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
  data,
  hooks,
  services: { billingSchedule, party },
}: Pick<
  PracticeWorld,
  "clock" | "data" | "hooks" | "services"
>): PracticeAccounts => {
  const { ledger } = party;
  const filesOf = data.db.prepare(
    "SELECT COUNT(*) AS count FROM practice_client WHERE account_id = ? AND deleted_at IS NULL"
  );
  const ofCharge = data.db.prepare(
    `SELECT c.display_name AS name FROM practice_charge t JOIN practice_client c ON c.id = t.client_id
     WHERE t.id = ?`
  );
  /** On an institution's account, or an owner's of several animals, each work says whose it is. */
  const withPerson = (
    accountId: string,
    statement: CustomerStatement
  ): CustomerStatement =>
    (filesOf.get(accountId) as { count: number }).count === 1
      ? statement
      : {
          ...statement,
          rows: statement.rows.map((row) => {
            if (row.document !== "charge") return row;
            const { name } = ofCharge.get(row.documentId) as { name: string };
            return {
              ...row,
              label: `${name} · ${row.label}`,
              about: { label: name },
            };
          }),
        };
  const chargesOn = data.db.prepare(
    `SELECT d.charge_id AS charge, SUM(d.client_share) AS amount, c.status AS status
     FROM practice_charge_day d JOIN practice_charge c ON c.id = d.charge_id
     WHERE d.changed_on = ? AND c.payer_account_id = ? AND d.deleted_at IS NULL
     GROUP BY d.charge_id ORDER BY MIN(d.created_at), d.charge_id`
  );
  const isLive = data.db.prepare(
    "SELECT 1 FROM practice_charge WHERE id = ? AND status = 'live'"
  );
  const changesOn = (accountId: string, day: string): readonly ChargeChange[] =>
    (
      chargesOn.all(day, accountId) as {
        charge: string;
        amount: number;
        status: string;
      }[]
    ).map(({ amount, charge, status }) => {
      const isCancelled = status !== "live";
      const name = hooks.statementSources.get(CHARGE_TYPE)?.(charge, {
        ...(isCancelled && amount < 0 ? { isReversal: true } : {}),
      } as never);
      return {
        charge,
        amount,
        isCancelled,
        name: {
          label: name?.label ?? "",
          ...(name?.type === undefined ? {} : { type: name.type }),
          ...(name?.description === undefined
            ? {}
            : { description: name.description }),
        },
      };
    });
  const plansOf = data.db.prepare(
    `SELECT id FROM billingschedule_plan
     WHERE account_id = ? AND status = 'active' AND deleted_at IS NULL ORDER BY date, id`
  );
  const instalmentsOf = (accountId: string): readonly AccountInstalment[] =>
    (plansOf.all(accountId) as { id: PlanId }[]).flatMap(({ id: plan }) => {
      const { lines, open } = billingSchedule.getPlanStanding(plan, {
        asOf: clock.today(),
      });
      if (open === 0) return [];
      const { count } = billingSchedule.getPlan(plan);
      return lines.map((line) => ({
        id: line.id,
        plan,
        label: lineLabel(line.seq, count),
        dueOn: line.effectiveDueDate,
        amount: line.amount,
        paid: line.paid,
        open: line.open,
      }));
    });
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
    statement: (accountId, range = {}) => ({
      ...withPerson(
        accountId,
        withoutPlanMoves(
          customerStatement(
            { ledger, sources: hooks.statementSources },
            accountId as AccountId,
            range
          ),
          {
            changesOf: (day) => changesOn(accountId, day),
            isLive: (charge) => isLive.get(charge) !== undefined,
            isMarked: range.cancelled === true,
          }
        )
      ),
      instalments: instalmentsOf(accountId),
    }),
  };
};

export type { AccountInstalment, AccountState, PracticeAccounts };
export { createAccounts, takenBack };
