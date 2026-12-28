import type { Kurus } from "@handijitcom/decimal";
import type {
  CashSession,
  CloseSessionInput,
  MovementListRow,
} from "@handijitcom/domain-treasury";
import { TREASURY_TABLES } from "@handijitcom/domain-treasury/sqlite";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  fieldOf,
  operation,
  operationTable,
  tableView,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import {
  EXPENSE_KIND,
  practiceError,
} from "@handijitcom/engine-practice-management";
import { z } from "zod";

import {
  answers,
  day,
  id,
  kurus,
  noteOf,
  nothing,
  optionalText,
  reason,
} from "../input";
import type { PracticeWorld } from "../world";

/** What a till's page shows of a movement of money. */
const movementView = (row: MovementListRow) => ({
  id: row.id,
  number: row.number,
  kind: row.kind,
  method: row.method,
  amount: row.amount,
  currency: row.currency,
  date: row.date,
  accountName: row.accountName,
  party: row.partyName,
  description: row.description,
  // What was collected goes back with its receipt; what was paid to a supplier goes back here.
  undo:
    row.sourceType === null &&
    (row.partyAccountId === null || row.kind === "payment")
      ? row.undo
      : null,
  isReversal: row.reversalOf !== null,
  isCollection: ["collection", "down_payment"].includes(row.kind),
  isTakenBack: row.reversedBy !== null || row.takenBackBy !== null,
});

const expenseKindRecord = ({
  data,
  services: { treasury },
}: PracticeWorld): RecordService => {
  const view = tableView(data, {
    table: TREASURY_TABLES.category,
    select: "t.name AS name, t.is_active AS active",
    where: "t.kind = 'expense'",
    booleans: ["active"],
    name: "t.name_key",
    filters: { active: "t.is_active" },
  });
  const stays = (): never => {
    throw practiceError(
      "WRONG_STATUS",
      "Masraf türü silinmez; kullanımdan kaldırın."
    );
  };
  return {
    ...view,
    save: ({ id: kept, version, values }, previous) => {
      const value = fieldOf(values, previous);
      const name = value("name") as string;
      const isActive = value("active") !== false;
      if (kept !== null)
        return treasury.updateCategory(kept as never, version as number, {
          name,
          isActive,
        }).id;
      const made = treasury.createCategory({ kind: "expense", name });
      return isActive
        ? made.id
        : treasury.updateCategory(made.id, made.version, { isActive }).id;
    },
    remove: stays,
    restore: stays,
  };
};

/** An expense can be written on the first day: the usual kinds are there, to rename or to leave. */
const ensureExpenseKinds = ({
  data,
  services: { treasury },
}: Pick<PracticeWorld, "data" | "services">): void => {
  const known = data.db
    .prepare(
      `SELECT 1 FROM ${TREASURY_TABLES.category.name} WHERE kind = 'expense' LIMIT 1`
    )
    .get();
  if (known === undefined)
    for (const name of ["Kira", "Fatura", "Malzeme", "Diğer"])
      treasury.createCategory({ kind: "expense", name });
};

/** The till, the POS and the bank: a day's end, what is spent and what moves between them. */
const treasuryModule = (world: PracticeWorld): OperationTable => {
  const {
    bridge,
    clock,
    data,
    operations,
    outputs,
    services: { party, treasury },
  } = world;

  const untilToday = (on: string = clock.today()): string => {
    if (on > clock.today())
      throw practiceError("INVALID", "İleri bir gün seçilmez.", "date");
    return on;
  };
  /** When a till was last counted; what it and the POS took after that is still to be compared. */
  const countedAt = (till: string): string =>
    (
      data.db
        .prepare(
          `SELECT MAX(closed_at) AS at FROM treasury_session
           WHERE account_id = ? AND status = 'closed' AND deleted_at IS NULL`
        )
        .get(till) as { at: string | null }
    ).at ?? "";
  /** What the work written since then left unpaid: asked of the open debts, not of every charge. */
  const unpaidSince = (at: string): number =>
    (
      data.db
        .prepare(
          `SELECT COALESCE(SUM(o.open_amount), 0) AS amount FROM party_open_item o
           CROSS JOIN party_movement m ON m.id = o.movement_id AND m.source_type = 'practice.charge'
           CROSS JOIN practice_charge c ON c.id = m.source_id AND c.payer_account_id = m.account_id
           WHERE o.side = 'debit' AND c.created_at > ? AND c.status = 'live'
             AND c.deleted_at IS NULL`
        )
        .get(at) as { amount: number }
    ).amount;
  /**
   * What people paid by card since then, less what went back to a card. Such a movement carries the
   * day it is written on, so the days before the count (UTC's, never after ours) are not read.
   */
  const cardSince = (at: string): number =>
    (
      data.db
        .prepare(
          `SELECT COALESCE(SUM(m.amount), 0) AS amount FROM treasury_account a
           CROSS JOIN treasury_movement m ON m.account_id = a.id
             AND m.date >= substr(?1, 1, 10) AND m.created_at > ?1
           WHERE a.kind = 'pos' AND +m.party_account_id IS NOT NULL`
        )
        .get(at) as { amount: number }
    ).amount;
  const readDay = () => {
    // Asking for the till opens its day.
    const till = treasury.accountFor({ method: "cash" });
    const { id: session } = treasury.currentSession(till.id) as CashSession;
    // One left open overnight is counted with the days before.
    const since = countedAt(till.id);
    const card = cardSince(since);
    const unpaid = unpaidSince(since);
    return {
      day: clock.today(),
      tills: [
        {
          accountId: till.id,
          summary: treasury.sessionSummary(session),
          // A day of refunds alone has no total to compare.
          comparisons: card <= 0 ? [] : [{ label: "Kart", expected: card }],
          lines: unpaid === 0 ? [] : [{ label: "Ödenmeyen", amount: unpaid }],
        },
      ],
      blockers: [],
    };
  };

  return {
    ...bridge(EXPENSE_KIND, expenseKindRecord(world)),
    ...operationTable(operations, "billing", {
      // Reading the till opens its day, so it is a write.
      "treasury.session.read": operation({
        input: nothing,
        write: true,
        run: readDay,
      }),
      "treasury.session.close": operation({
        input: z.object({
          counts: z
            .array(
              z.object({
                sessionId: id,
                counted: z.number().int().min(0).max(100_000_000_000),
                comparisons: z
                  .array(
                    z.object({
                      label: z.string().max(80),
                      expected: z.number().int(),
                      reported: z.number().int(),
                    })
                  )
                  .max(10)
                  .default([]),
                note: z.string().trim().max(300).nullable().default(null),
              })
            )
            .min(1),
          accept: answers,
        }),
        write: true,
        run: ({ accept, counts }) => {
          const closed = treasury.closeSessions(
            counts.map(
              (count) =>
                ({
                  ...count,
                  accept,
                  date: clock.today(),
                }) as unknown as CloseSessionInput
            )
          );
          for (const session of closed)
            outputs.render({ output: "cash-close", record: session.id });
          return closed.map(({ id: session, difference }) => ({
            id: session,
            difference,
          }));
        },
      }),
      /** The day ended by mistake goes on: only today's, so that no day gone by changes. */
      "treasury.session.reopen": operation({
        input: z.object({ session: id }),
        write: true,
        run: ({ session }) => {
          const { closingDate } = treasury.sessionSummary(
            session as never
          ).session;
          if (closingDate !== clock.today())
            throw practiceError(
              "WRONG_STATUS",
              "Yalnız bugün yapılan gün sonu geri alınır."
            );
          return { id: treasury.reopenSession(session as never).id };
        },
      }),
      "treasury.session.list": operation({
        input: z.object({
          offset: z.number().int().min(0).default(0),
          limit: z.number().int().min(1).max(200).default(50),
          /** Only the days that are closed, for the list of the past ones. */
          isClosed: z.boolean().default(false),
        }),
        run: ({ isClosed, limit, offset }) => {
          // There is one till, so the day still open is the newest of them.
          const [newest] = treasury.listSessions({ limit: 1 }).rows;
          const open =
            isClosed && newest !== undefined && newest.closingDate === null
              ? 1
              : 0;
          const page = treasury.listSessions({ limit, offset: offset + open });
          const last = isClosed && offset === 0 ? page.rows[0]?.id : undefined;
          return {
            rows: page.rows.map((row) => ({
              ...row,
              canReopen: row.id === last && row.closingDate === clock.today(),
            })),
            total: page.total - open,
          };
        },
      }),
      "treasury.accounts": operation({
        input: nothing,
        run: () =>
          treasury
            .listAccounts()
            .map(({ id: account, name, kind, balance }) => ({
              id: account,
              name,
              kind,
              balance,
            })),
      }),
      "treasury.movements": operation({
        input: z.object({
          account: id.optional(),
          from: day.optional(),
          to: day.optional(),
          offset: z.number().int().min(0).default(0),
          limit: z.number().int().min(1).max(500).default(100),
        }),
        run: ({ account, ...query }) => {
          const { rows, total } = treasury.movements({
            ...query,
            ...(account === undefined ? {} : { accountId: account as never }),
          } as never);
          return { total, rows: rows.map(movementView) };
        },
      }),
      "treasury.expense": operation({
        input: z.object({
          amount: kurus,
          method: z.enum(["cash", "wire_transfer"]),
          kind: id,
          description: optionalText,
          on: day.optional(),
          paidTo: z.string().trim().max(120).default(""),
          accept: answers,
        }),
        write: true,
        run: ({ accept, amount, method, kind, description, on, paidTo }) => ({
          id: treasury.recordMovement({
            kind: "expense",
            accountId: treasury.accountFor({ method }).id,
            amount: amount as Kurus,
            date: untilToday(on),
            method,
            categoryId: kind as never,
            description: noteOf(description),
            accept,
            ...(paidTo === "" ? {} : { partyName: paidTo }),
          }).id,
        }),
      }),
      /** What the practice owes a supplier or a laboratory. */
      "treasury.pay": operation({
        input: z.object({
          account: id,
          amount: kurus,
          method: z.enum(["cash", "wire_transfer"]),
          note: optionalText,
          accept: answers,
        }),
        write: true,
        run: ({ accept, account, amount, method, note }) => {
          const { balance } = party.ledger.balance(account as never);
          if (amount > -balance)
            throw practiceError(
              "INVALID",
              "Borcumuzdan fazlası ödenemez.",
              "amount"
            );
          const { id: paid } = treasury.recordMovement({
            kind: "payment",
            accountId: treasury.accountFor({ method }).id,
            amount: amount as Kurus,
            date: clock.today(),
            method,
            partyAccountId: account as never,
            description: noteOf(note),
            accept,
          });
          party.ledger.settle(account as never);
          return { id: paid };
        },
      }),
      "treasury.pay.reverse": operation({
        input: z.object({ payment: id, reason }),
        write: true,
        run: ({ payment, reason: why }) => {
          const row = treasury.getMovement(payment as never);
          if (row.kind !== "payment")
            throw practiceError("WRONG_STATUS", "Bu bir ödeme değil.");
          treasury.takeBack(row.id, { reason: why });
          party.ledger.settle(row.partyAccountId as never);
          return { id: payment };
        },
      }),
      /** Cash taken to the bank, or brought from it. */
      "treasury.transfer": operation({
        input: z.object({
          from: z.enum(["cash", "wire_transfer"]),
          amount: kurus,
          on: day.optional(),
          note: optionalText,
          accept: answers,
        }),
        write: true,
        run: ({ accept, from, amount, note, on }) => ({
          movements: treasury
            .transfer({
              fromAccountId: treasury.accountFor({ method: from }).id,
              toAccountId: treasury.accountFor({
                method: from === "cash" ? "wire_transfer" : "cash",
              }).id,
              amount: amount as Kurus,
              date: untilToday(on),
              description: noteOf(note) as string,
              accept,
            })
            .map((row) => row.id),
        }),
      }),
      "treasury.movement.reverse": operation({
        input: z.object({ movement: id, reason }),
        write: true,
        run: ({ movement, reason: why }) => {
          const row = treasury.getMovement(movement as never);
          if (row.sourceType !== null || row.partyAccountId !== null)
            throw practiceError(
              "WRONG_STATUS",
              "Bu hareket kendi kaydından geri alınır."
            );
          return {
            movements: treasury
              .takeBack(row.id, { reason: why })
              .map((back) => back.id),
          };
        },
      }),
    }),
  };
};

export { ensureExpenseKinds, treasuryModule };
