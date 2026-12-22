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

import { day, id, kurus, nothing, optionalText, reason } from "../input";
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
  // What was collected goes back with its receipt.
  undo:
    row.sourceType === null && row.partyAccountId === null ? row.undo : null,
  isCollection: row.partyAccountId !== null,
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
  /** What the day's work left unpaid. */
  const unpaidOn = (date: string): number =>
    (
      data.db
        .prepare(
          `SELECT COALESCE(SUM(o.open_amount), 0) AS amount FROM practice_charge c
           JOIN party_movement m ON m.source_type = 'practice.charge' AND m.source_id = c.id
             AND m.side = 'debit' AND m.account_id = c.payer_account_id
           JOIN party_open_item o ON o.movement_id = m.id
           WHERE c.charged_on = ? AND c.status = 'live' AND c.deleted_at IS NULL`
        )
        .get(date) as { amount: number }
    ).amount;
  const readDay = () => {
    const today = clock.today();
    // Asking for the till opens its day.
    const till = treasury.accountFor({ method: "cash" });
    const { id: session } = treasury.currentSession(till.id) as CashSession;
    const card = treasury
      .movements({
        from: today,
        to: today,
        accountKinds: ["pos"],
        onlyStanding: true,
        limit: 1000,
      })
      .rows.reduce((sum, { amount }) => sum + amount, 0);
    const unpaid = unpaidOn(today);
    return {
      day: today,
      tills: [
        {
          accountId: till.id,
          summary: treasury.sessionSummary(session),
          comparisons: card === 0 ? [] : [{ label: "Kart", expected: card }],
          lines:
            unpaid === 0
              ? []
              : [{ label: "Bugünden ödenmeyen", amount: unpaid }],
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
        }),
        write: true,
        run: ({ counts }) => {
          const closed = treasury.closeSessions(
            counts.map(
              (count) =>
                ({
                  ...count,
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
      "treasury.session.list": operation({
        input: z.object({
          offset: z.number().int().min(0).default(0),
          limit: z.number().int().min(1).max(200).default(50),
        }),
        run: (page) => treasury.listSessions(page),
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
        }),
        write: true,
        run: ({ amount, method, kind, description, on, paidTo }) => ({
          id: treasury.recordMovement({
            kind: "expense",
            accountId: treasury.accountFor({ method }).id,
            amount: amount as Kurus,
            date: untilToday(on),
            method,
            categoryId: kind as never,
            description: description === "" ? null : description,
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
        }),
        write: true,
        run: ({ account, amount, method, note }) => {
          const { balance } = party.ledger.balance(account as never);
          if (amount > -balance)
            throw practiceError(
              "INVALID",
              "Bu hesaba olan borcumuzdan fazla ödenemez.",
              "amount"
            );
          const { id: paid } = treasury.recordMovement({
            kind: "payment",
            accountId: treasury.accountFor({ method }).id,
            amount: amount as Kurus,
            date: clock.today(),
            method,
            partyAccountId: account as never,
            description: note === "" ? null : note,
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
        }),
        write: true,
        run: ({ from, amount, note, on }) => ({
          movements: treasury
            .transfer({
              fromAccountId: treasury.accountFor({ method: from }).id,
              toAccountId: treasury.accountFor({
                method: from === "cash" ? "wire_transfer" : "cash",
              }).id,
              amount: amount as Kurus,
              date: untilToday(on),
              ...(note === "" ? {} : { description: note }),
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

export { treasuryModule };
