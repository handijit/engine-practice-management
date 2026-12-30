import { countedMovementSql } from "@handijitcom/domain-treasury";
import type { Movement, MovementListRow } from "@handijitcom/domain-treasury";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  inClause,
  operation,
  operationTable,
  rangeClause,
  tableView,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { BILLING_SCHEDULE_TABLES } from "@handijitcom/domain-billing-schedule/sqlite";
import { TREASURY_TABLES } from "@handijitcom/domain-treasury/sqlite";
import {
  INSTALMENT,
  PAYMENT,
  practiceError,
  PAY_METHOD_OPTIONS,
} from "@handijitcom/engine-practice-management";
import { z } from "zod";

import { takenBack } from "../account";
import { needFile } from "../client";
import { answers, day, id, kurus, optionalText, reason } from "../input";
import { ACCRUAL_TYPE, lineLabel } from "../instalments";
import type { PracticeInstalments } from "../instalments";
import type { PracticeCharges } from "../charges";
import { isGivenBack, PAY_METHODS } from "../money";
import type { PracticeMoney } from "../money";
import { refuseWalkIn } from "../walk-in";
import type { PracticeWorld } from "../world";

const method = z.enum(PAY_METHODS);

/** What a deposit is taken for, as its receipt says it: the file and the day it is given for. */
const depositNote = (
  world: PracticeWorld,
  client: string,
  note: string
): string => {
  const next = world.data.db
    .prepare(
      `SELECT MIN(s.starts_at) AS startsAt FROM practice_appointment t
       JOIN scheduling_appointment s ON s.id = t.source_id
       WHERE t.client_id = ? AND t.deleted_at IS NULL AND s.status = 'booked'
         AND s.starts_at >= ?`
    )
    .get(client, world.clock.today()) as { startsAt: string | null };
  const file = `${needFile(world, client).file_no} numaralı dosya`;
  const what =
    next.startsAt === null
      ? file
      : `${file}, ${next.startsAt.slice(0, 10).split("-").reverse().join(".")} randevusu`;
  return note === "" ? what : `${note} (${what})`;
};

/** A record that is only read: its writes are the module's own operations. */
const readOnly = (
  view: ReturnType<typeof tableView>,
  sentence: string
): RecordService => {
  const refuse = (): never => {
    throw practiceError("WRONG_STATUS", sentence);
  };
  return { ...view, save: refuse, remove: refuse, restore: refuse };
};

const paymentRecord = ({ data }: PracticeWorld): RecordService => {
  const status = `CASE WHEN t.reversed_by IS NOT NULL OR EXISTS (
      SELECT 1 FROM treasury_movement b WHERE b.document_ref_type = 'treasury.movement'
        AND b.document_ref_id = t.id AND b.reversed_by IS NULL)
    THEN 'taken_back' ELSE 'live' END`;
  const kind = "CASE WHEN t.reversal_of IS NULL THEN t.kind ELSE 'refund' END";
  return readOnly(
    tableView(data, {
      table: TREASURY_TABLES.movement,
      select: `t.date AS date, t.number AS number, t.party_name AS payer, t.party_account_id AS account, ${kind} AS kind,
        t.method AS method, ABS(t.amount) AS amount, t.description AS note,
        ${status} AS payment_status`,
      // What was taken back on a later day is there on both days.
      where: `t.party_account_id IS NOT NULL AND (t.reversal_of IS NULL OR ${countedMovementSql("t")})
        AND t.kind IN ('collection','down_payment','refund')`,
      name: "t.created_at",
      sorts: { date: "t.date" },
      filters: {
        method: (value) => inClause("t.method", value),
        kind: (value) => inClause(kind, value),
        date: (value) => rangeClause("t.date", value),
      },
    }),
    "Tahsilat değiştirilmez; geri alın ya da iade edin."
  );
};

/** What a client's account and history call the money that came and went. */
const MONEY_NAMES: Readonly<Record<string, string>> = {
  collection: "Tahsilat",
  down_payment: "Kapora",
  refund: "Para iadesi",
  payment: "Ödeme",
};
const METHOD_NAMES: Readonly<Record<string, string>> = Object.fromEntries(
  PAY_METHOD_OPTIONS.map(({ label, value }) => [value, label])
);

const instalmentRecord = ({ clock, data }: PracticeWorld): RecordService => {
  const open = `COALESCE((SELECT o.open_amount FROM party_open_item o
    WHERE o.movement_id = a.party_movement_id), 0)`;
  const status = (): string => `CASE WHEN ${open} = 0 THEN 'paid'
    WHEN t.due_date < '${clock.today()}' THEN 'late' ELSE 'open' END`;
  return readOnly(
    tableView(data, {
      table: BILLING_SCHEDULE_TABLES.installment,
      joins: `JOIN billingschedule_plan p ON p.id = t.plan_id
        JOIN billingschedule_accrual a ON a.id = t.accrual_id
        JOIN party_account c ON c.id = p.account_id`,
      select:
        () => `t.due_date AS due_on, c.name AS payer, c.id AS account, t.seq AS seq, p.count AS count,
        p.id AS plan, t.amount AS amount, t.amount - ${open} AS paid, ${open} AS open,
        (SELECT NULLIF(k.phone_e164, '') FROM party_contact k WHERE k.id = c.contact_id) AS phone,
        ${status()} AS instalment_status`,
      where: "p.status = 'active' AND t.status = 'accrued'",
      read: (row) => ({
        line: lineLabel(row["seq"] as number, row["count"] as number),
      }),
      search: "c.search",
      name: "t.due_date",
      sorts: { due_on: "t.due_date" },
      filters: {
        status: (value) => inClause(status(), value),
        due: (value) => rangeClause("t.due_date", value),
      },
    }),
    "Taksit değiştirilmez; ödeme planını iptal edip yenisini yazın."
  );
};

/** `billing`: the money that is taken, given back and paid in instalments. */
const paymentsModule = (
  world: PracticeWorld,
  {
    charges: chargeRows,
    instalments,
    money,
  }: {
    readonly charges: PracticeCharges;
    readonly instalments: PracticeInstalments;
    readonly money: PracticeMoney;
  }
): OperationTable => {
  const { bridge, clock, data, hooks, operations, outputs, services } = world;
  const { ledger } = services.party;
  /** The paper of the day is kept as it was given. */
  const receiptOf = ({ id: payment, number }: Movement) => {
    outputs.render({ output: "receipt", record: payment });
    return { id: payment, number };
  };

  hooks.statementSources.set("treasury.movement", (payment, { isReversal }) => {
    // What we paid a supplier or a laboratory stands in its statement too.
    const [row] = services.treasury.movements({ ids: [payment as never] })
      .rows as [MovementListRow];
    const name = MONEY_NAMES[row.kind] as string;
    const number = row.number as string;
    return {
      document: row.kind === "payment" ? "payment" : "collection",
      documentId: row.id,
      number,
      label: takenBack([name, number].filter(Boolean).join(" "), isReversal),
      type: takenBack(name, isReversal),
      description: METHOD_NAMES[row.method as string] as string,
    };
  });
  hooks.statementSources.set(ACCRUAL_TYPE, (accrual, { isReversal }) => {
    const { plan, label } = instalments.labelOf(accrual);
    return {
      document: "instalmentPlan",
      documentId: plan,
      number: "",
      label: takenBack(label, isReversal),
      type: takenBack("Taksit", isReversal),
      description: label,
    };
  });
  hooks.timeline.push({
    kind: "payment",
    label: "Tahsilat",
    find: (clientId, { before, limit }) =>
      (
        data.db
          .prepare(
            `SELECT m.id AS id, m.created_at AS at, m.kind AS kind, m.number AS number
             FROM treasury_movement m JOIN practice_client c ON c.account_id = m.party_account_id
             WHERE c.id = ? AND m.created_at < ? AND m.reversal_of IS NULL AND m.reversed_by IS NULL
               AND m.kind IN ('collection','down_payment','refund')
             ORDER BY m.created_at DESC, m.id DESC LIMIT ?`
          )
          .all(clientId, before, limit) as {
          id: string;
          at: string;
          kind: "collection" | "down_payment" | "refund";
          number: string;
        }[]
      ).map(({ kind, number, ...entry }) => ({
        ...entry,
        kind: "payment",
        title: MONEY_NAMES[kind] as string,
        detail: number,
      })),
  });

  const planDetail = (plan: string) => {
    const standing = services.billingSchedule.getPlanStanding(plan as never, {
      asOf: clock.today(),
    });
    const { accountId, count, note, date, status } =
      services.billingSchedule.getPlan(plan as never);
    return {
      id: plan,
      account: accountId as string,
      date,
      note,
      isCancelled: status === "cancelled",
      total: standing.total,
      paid: standing.paid,
      open: standing.open,
      overdue: standing.overdue,
      lines: standing.lines.map((line) => ({
        id: line.id,
        label: lineLabel(line.seq, count),
        dueOn: line.effectiveDueDate,
        amount: line.amount,
        open: line.open,
        state: line.state,
      })),
      charges: instalments.chargesOf(plan).map(({ id: charge }) => charge),
    };
  };
  const terms = {
    client: id,
    charges: z.array(id).max(200).default([]),
    planItems: z.array(id).max(200).default([]),
    downPayment: z.number().int().min(0).max(100_000_000_000).default(0),
    count: z
      .number()
      .int()
      .min(1, "En az bir taksit yazın.")
      .max(60, "En çok 60 taksit yazılır."),
    firstDue: day,
  };

  return {
    ...bridge(PAYMENT, paymentRecord(world)),
    ...bridge(INSTALMENT, instalmentRecord(world)),
    ...operationTable(operations, "billing", {
      "billing.collect": operation({
        input: z.object({
          account: id,
          amount: kurus,
          method,
          /** The debts it is given for, by their charge; the oldest ones when none is named. */
          charges: z
            .array(z.object({ charge: id, amount: kurus }))
            .max(200)
            .default([]),
          note: optionalText,
          accept: answers,
        }),
        write: true,
        run: ({ charges, ...paying }) => {
          return receiptOf(
            money.collect({
              ...paying,
              debts: charges.flatMap(({ charge, amount }) => {
                const debts = chargeRows.debtsOn(charge, paying.account);
                if (debts.length === 0)
                  throw practiceError(
                    "WRONG_STATUS",
                    "Seçilen ücretlerden birinin borcu yok; listeyi yenileyin."
                  );
                // The last part takes what is over, so too much is refused as it is for one.
                let left = amount;
                return debts.flatMap(({ movement }, index) => {
                  const part =
                    index === debts.length - 1
                      ? left
                      : Math.min(left, movement.openAmount);
                  left -= part;
                  return part === 0
                    ? []
                    : [{ debt: movement.id, amount: part }];
                });
              }),
            })
          );
        },
      }),
      "billing.deposit.take": operation({
        input: z.object({
          client: id,
          amount: kurus,
          method,
          note: optionalText,
        }),
        write: true,
        run: ({ client, note, ...paying }) =>
          receiptOf(
            money.deposit({
              ...paying,
              account: needFile(world, client).account_id,
              note: depositNote(world, client, note),
            })
          ),
      }),
      "billing.payment.open": operation({
        input: z.object({ payment: id }),
        run: ({ payment }) => {
          const row = money.movement(payment);
          const isBack = isGivenBack(row);
          const refundable = isBack ? 0 : money.refundable(payment);
          const paid = ledger
            .allocations(row.partyMovementId as never)
            .map(({ amount, debitId }) => ({ debt: debitId, amount }));
          const unspent =
            refundable - paid.reduce((sum, { amount }) => sum + amount, 0);
          return {
            id: row.id,
            number: row.number,
            kind: isBack ? "refund" : row.kind,
            method: row.method,
            amount: row.amount,
            refundable,
            unspent: unspent > 0 ? unspent : null,
            date: row.date,
            payer: row.partyName,
            account: row.partyAccountId,
            note: row.description,
            isTakenBack: row.reversedBy !== null || row.takenBackBy !== null,
            canTakeBack: money.canTakeBack(payment),
            paid,
          };
        },
      }),
      "billing.collect.reverse": operation({
        input: z.object({ payment: id, reason }),
        write: true,
        run: ({ payment, reason: why }) => {
          refuseWalkIn(world, money.movement(payment).partyAccountId);
          const back = money.takeBack(payment, why);
          // A payment of a closed day goes back with a receipt of its own.
          for (const row of back) if (row.number !== null) receiptOf(row);
          return { movements: back.map((row) => row.id) };
        },
      }),
      "billing.refund": operation({
        input: z.object({
          payment: id,
          amount: kurus,
          method,
          reason,
          accept: answers,
        }),
        write: true,
        run: (input) => {
          refuseWalkIn(world, money.movement(input.payment).partyAccountId);
          return receiptOf(money.refund(input));
        },
      }),
      /** What stands on an account as the client's goes back to where it was paid from. */
      "billing.credit.refund": operation({
        input: z.object({
          account: id,
          amount: kurus,
          note: optionalText,
          accept: answers,
        }),
        write: true,
        run: (input) => ({
          payments: money.giveBack(input).map((row) => receiptOf(row).id),
        }),
      }),
      "billing.plan.preview": operation({
        input: z.object(terms),
        run: instalments.preview,
      }),
      "billing.plan.create": operation({
        input: z.object({
          ...terms,
          method: method.nullable().default(null),
          note: optionalText,
        }),
        write: true,
        run: (input) => {
          const { plan, payment } = instalments.create(input);
          return {
            id: plan.id,
            payment: payment === null ? null : receiptOf(payment).id,
          };
        },
      }),
      "billing.plan.open": operation({
        input: z.object({ plan: id }),
        run: ({ plan }) => planDetail(plan),
      }),
      "billing.plan.cancel": operation({
        input: z.object({ plan: id, reason }),
        write: true,
        run: ({ plan, reason: why }) => {
          instalments.cancel(plan, why);
          return { id: plan };
        },
      }),
    }),
  };
};

export { readOnly, paymentsModule };
