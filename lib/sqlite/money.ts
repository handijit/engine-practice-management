import type { Kurus } from "@handijitcom/decimal";
import type {
  AccountId,
  AllocationTarget,
  MovementId,
} from "@handijitcom/domain-party";
import type { Movement, MovementListRow } from "@handijitcom/domain-treasury";
import {
  practiceError,
  PRACTICE_RECORD_TYPES,
} from "@handijitcom/engine-practice-management";

import type { PracticeWorld } from "./world";
import { noteOf } from "./input";

const PAY_METHODS = ["cash", "card", "wire_transfer"] as const;
type PayMethod = (typeof PAY_METHODS)[number];

const { refund: REFUND_TYPE } = PRACTICE_RECORD_TYPES;

/** What is paid of one debt. */
type DebtPart = { readonly debt: string; readonly amount: number };

type PracticeMoney = {
  /**
   * Takes money from a client or an institution. It closes the debts it is given for, and what is
   * left of it (all of it when none is named) the oldest one first.
   */
  readonly collect: (input: {
    readonly account: string;
    readonly amount: number;
    readonly method: PayMethod;
    readonly debts?: readonly DebtPart[] | undefined;
    readonly note?: string | undefined;
    /** The questions answered with yes already: more than is owed. */
    readonly accept?: readonly string[] | undefined;
  }) => Movement;
  /** Money taken before there is a debt; it closes the first one that is written. */
  readonly deposit: (input: {
    readonly account: string;
    readonly amount: number;
    readonly method: PayMethod;
    readonly note: string;
  }) => Movement;
  /** Money that came from a client or an institution, or went back to one. */
  readonly movement: (id: string) => MovementListRow;
  /** A receipt as a page shows it, with how it may be taken back. */
  readonly payment: (id: string) => MovementListRow;
  /** What of a receipt can still be given back. */
  readonly refundable: (id: string) => number;
  /** Gives a part of a receipt back: what it had paid is owed again by that much. */
  readonly refund: (input: {
    readonly payment: string;
    readonly amount: number;
    readonly method: PayMethod;
    readonly reason: string;
    readonly accept?: readonly string[] | undefined;
  }) => Movement;
  /** Gives back what stands on an account as theirs, out of where it was paid to. */
  readonly giveBack: (input: {
    readonly account: string;
    readonly amount: number;
    readonly note: string;
    readonly accept?: readonly string[] | undefined;
  }) => readonly Movement[];
  /** Whether the whole of it can still be taken back: once, and with none of it given back. */
  readonly canTakeBack: (id: string) => boolean;
  /** Takes a whole receipt back, one of a closed day with a refund dated today; or a refund. */
  readonly takeBack: (id: string, reason: string) => readonly Movement[];
};

/** Whether it is money that went back: a refund, or the line that took a receipt back. */
const isGivenBack = ({ amount }: Pick<MovementListRow, "amount">): boolean =>
  amount < 0;

/** The money of the practice: domain-treasury's receipts over domain-party's one ledger. */
const createMoney = ({
  clock,
  data,
  services: { party, treasury },
}: Pick<PracticeWorld, "clock" | "data" | "services">): PracticeMoney => {
  const { ledger } = party;

  const movement: PracticeMoney["movement"] = (id) => {
    const [row] = treasury.movements({ ids: [id as never] }).rows;
    if (
      row === undefined ||
      row.partyAccountId === null ||
      !["collection", "down_payment", "refund"].includes(row.kind)
    )
      throw practiceError("NOT_FOUND", "Tahsilat bulunamadı.");
    return row;
  };
  const payment: PracticeMoney["payment"] = (id) => {
    const row = movement(id);
    if (isGivenBack(row))
      throw practiceError("NOT_FOUND", "Tahsilat bulunamadı.");
    return row;
  };
  const refundsOf = (id: string): readonly MovementListRow[] =>
    treasury.movements({
      sourceType: REFUND_TYPE,
      sourceId: id,
      onlyStanding: true,
    }).rows;
  /** What of a receipt went back with the rest of an account's credit. */
  const givenBackOf = data.db.prepare(
    `SELECT COALESCE(SUM(amount), 0) AS amount FROM treasury_movement
     WHERE document_ref_type = 'treasury.refund_of' AND document_ref_id = ?
       AND reversed_by IS NULL AND reversal_of IS NULL`
  );
  const refundable: PracticeMoney["refundable"] = (id) => {
    const row = payment(id);
    return row.reversedBy !== null || row.takenBackBy !== null
      ? 0
      : refundsOf(id).reduce<number>(
          (left, { amount }) => left + amount,
          row.amount + (givenBackOf.get(id) as { amount: number }).amount
        );
  };

  const collect: PracticeMoney["collect"] = ({
    account,
    amount,
    method,
    debts = [],
    note = "",
    accept = [],
  }) => {
    if (debts.reduce((sum, part) => sum + part.amount, 0) > amount)
      throw practiceError(
        "INVALID",
        "Borçlara dağıtılan tutar alınan paradan fazla.",
        "amount"
      );
    const { cash, movement } = ledger.collect({
      accountId: account as AccountId,
      date: clock.today(),
      amount: amount as Kurus,
      cashAccountId: treasury.accountFor({ method }).id,
      method,
      description: note,
      accept,
      allocate:
        debts.length === 0
          ? "oldest"
          : debts.map((part) => ({
              movementId: part.debt as MovementId,
              amount: part.amount as Kurus,
            })),
    });
    if (debts.length > 0) ledger.settle(movement.accountId);
    return treasury.getMovement(cash.sourceId as never);
  };

  const deposit: PracticeMoney["deposit"] = ({
    account,
    amount,
    method,
    note,
  }) => {
    const taken = treasury.recordMovement({
      kind: "down_payment",
      accountId: treasury.accountFor({ method }).id,
      amount: amount as Kurus,
      date: clock.today(),
      method,
      partyAccountId: account as never,
      description: noteOf(note),
    });
    ledger.settle(account as AccountId);
    return taken;
  };

  const isPartlyRefunded = (id: string): boolean =>
    refundable(id) !== payment(id).amount;
  const refund: PracticeMoney["refund"] = ({
    payment: id,
    amount,
    method,
    reason,
    accept = [],
  }) => {
    const row = payment(id);
    if (amount > refundable(id))
      throw practiceError(
        "INVALID",
        "Bu tahsilattan geri verilebilecek tutarı aşıyor.",
        "amount"
      );
    const account = row.partyAccountId as string as AccountId;
    const paid = row.partyMovementId as string as MovementId;
    const given = treasury.recordMovement({
      kind: "refund",
      accountId: treasury.accountFor({ method }).id,
      amount: amount as Kurus,
      date: clock.today(),
      method,
      partyAccountId: row.partyAccountId,
      documentRef: row.number,
      description: reason,
      sourceType: REFUND_TYPE,
      sourceId: id,
      accept,
    });
    // The refund takes its part out of the receipt it gives back: first what the receipt had left
    // over, then what it paid last. That debt is open again.
    const refunded = new Set<string | null>(
      refundsOf(id).map(({ partyMovementId }) => partyMovementId)
    );
    const isRefund = ({ debitId }: { readonly debitId: string }): number =>
      refunded.has(debitId) ? 0 : 1;
    const before = ledger
      .allocations(paid)
      .toSorted((a, b) => isRefund(a) - isRefund(b));
    let left = row.amount - amount;
    const kept: AllocationTarget[] = [];
    for (const { debitId, amount: matched } of before) {
      const part = Math.min(matched, left);
      left -= part;
      if (part > 0) kept.push({ movementId: debitId, amount: part as Kurus });
    }
    const debt = given.partyMovementId as string as MovementId;
    ledger.reallocate(debt, []);
    ledger.reallocate(paid, [
      { movementId: debt, amount: amount as Kurus },
      ...kept,
    ]);
    ledger.settle(account);
    return given;
  };

  return {
    collect,
    deposit,
    movement,
    payment,
    refundable,
    refund,
    giveBack: ({ account, amount, note, accept = [] }) =>
      treasury.refundParty({
        partyAccountId: account as never,
        amount: amount as Kurus,
        description: noteOf(note),
        accept,
      }),
    canTakeBack: (id) => {
      const row = movement(id);
      if (isGivenBack(row)) return row.undo !== null;
      const { reversedBy, takenBackBy } = row;
      return (
        reversedBy === null && takenBackBy === null && !isPartlyRefunded(id)
      );
    },
    takeBack: (id, reason) => {
      const row = movement(id);
      const { partyAccountId } = row;
      if (isGivenBack(row) && row.undo === null)
        throw practiceError(
          "WRONG_STATUS",
          "Bu iade geri alınamıyor; parayı yeniden tahsil edin."
        );
      if (!isGivenBack(row) && isPartlyRefunded(id))
        throw practiceError(
          "WRONG_STATUS",
          "Bu tahsilatın bir kısmı iade edildi; kalanını da iadeyle geri verin."
        );
      const back = treasury.takeBack(id as never, { reason });
      ledger.settle(partyAccountId as string as AccountId);
      return back;
    },
  };
};

export type { DebtPart, PayMethod, PracticeMoney };
export { createMoney, isGivenBack, PAY_METHODS };
