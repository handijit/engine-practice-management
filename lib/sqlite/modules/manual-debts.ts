import type { AccountId, Movement } from "@handijitcom/domain-party";
import type { Kurus } from "@handijitcom/decimal";
import { newId } from "@handijitcom/data";
import { EngineError } from "@handijitcom/engine-kit";
import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { practiceError } from "@handijitcom/engine-practice-management";
import { z } from "zod";

import { takenBack } from "../account";
import { answers, day, id } from "../input";
import { lira } from "../lira";
import type { PracticeWorld } from "../world";

const DEBT_TYPE = "practice.debt";
const SAID = {
  amount: z.number().int().min(1, "Tutarı yazın.").max(100_000_000_000),
  date: day.optional(),
  description: z.string().trim().max(300).default(""),
};
/** The debt as whoever takes a change back left it; null when that deleted it. */
const LEFT = z
  .object({ ...SAID, date: day })
  .nullable()
  .optional();

/**
 * `party.charge`: a debt written by hand (Borç yaz). Nobody did anything for it: the till, the
 * stock, the turnover and the VAT know nothing of it. The ledger's own row is its only record.
 */
const manualDebtsModule = (world: PracticeWorld): OperationTable => {
  const { clock, data, hooks, operations, services } = world;
  const { ledger } = services.party;
  /** The row it stands on now, or stood on last. */
  const lastRow = data.db.prepare(
    `SELECT id, account_id AS account FROM party_movement
     WHERE source_type = '${DEBT_TYPE}' AND source_id = ? AND reversal_of IS NULL
     ORDER BY reversed_by IS NOT NULL, created_at DESC, id DESC LIMIT 1`
  );
  const need = (charge: string) => {
    const last = lastRow.get(charge) as
      { readonly id: string; readonly account: AccountId } | undefined;
    if (last === undefined)
      throw practiceError("NOT_FOUND", "Borç bulunamadı.");
    const row = ledger.get(last.id as never) as Movement;
    return { row, isLive: row.reversedBy === null };
  };
  /** What was collected of it stays theirs, which is asked before less is owed than was paid. */
  const askCollected = (
    charge: string,
    amount: number,
    accept: readonly string[]
  ): void => {
    const { isLive, row } = need(charge);
    const paid = isLive ? row.amount - row.openAmount : 0;
    if (paid <= amount || accept.includes("collected")) return;
    throw new EngineError(
      `Bu borcun ${lira(paid)} kadarı tahsil edilmiş. ${lira(paid - amount)} hesabında alacak olarak kalsın mı?`,
      "BLOCKED",
      { details: { accept: "collected" } }
    );
  };
  const write = (
    charge: string,
    accountId: AccountId,
    {
      amount,
      date,
      description,
    }: {
      readonly amount: number;
      readonly date: string;
      readonly description: string;
    }
  ): void => {
    if (date > clock.today())
      throw practiceError("INVALID", "Borç ileri bir güne yazılmaz.", "date");
    ledger.setSourceDebt({
      accountId,
      sourceType: DEBT_TYPE,
      sourceId: charge,
      amount: amount as Kurus,
      date,
      description,
      // What was owed on the days before stays; the difference is today's.
      reversedOn: clock.today(),
    });
    ledger.settle(accountId);
  };
  const dayOf = ({ countsFrom, date }: Movement): string => countsFrom ?? date;
  /** What was written of it, for “Geri al” to write again. */
  const saidOf = (charge: string, row: Movement) => ({
    charge,
    amount: row.amount,
    date: dayOf(row),
    description: row.description,
  });

  /** An old “Geri al” does not write over what was written since. */
  const needAsLeft = (charge: string, left: z.infer<typeof LEFT>): void => {
    if (left === undefined) return;
    const { isLive, row } = need(charge);
    const isAsLeft =
      left === null
        ? !isLive
        : isLive &&
          row.amount === left.amount &&
          dayOf(row) === left.date &&
          row.description === left.description;
    if (!isAsLeft)
      throw practiceError(
        "CONFLICT",
        "Bu borç sonradan değişti; geri alınmadı."
      );
  };

  hooks.statementSources.set(DEBT_TYPE, (charge, { isReversal }) => {
    const { description } = need(charge).row;
    return {
      document: "debt",
      documentId: charge,
      number: "",
      label: takenBack(
        description === "" ? "Borç" : `Borç · ${description}`,
        isReversal
      ),
      type: takenBack("Borç", isReversal),
      description,
    };
  });

  return operationTable(operations, "party", {
    "party.charge": operation({
      input: z.object({ account: id, ...SAID }),
      write: true,
      run: ({ account, date = clock.today(), ...said }) => {
        const charge = newId();
        write(charge, account as AccountId, { ...said, date });
        return { id: charge };
      },
    }),
    "party.charge.open": operation({
      input: z.object({ charge: id }),
      run: ({ charge }) => {
        const { isLive, row } = need(charge);
        return {
          ...saidOf(charge, row),
          account: row.accountId,
          open: isLive ? row.openAmount : 0,
          isCancelled: !isLive,
        };
      },
    }),
    /** Corrects it; one that was deleted stands again, which is how a deletion is taken back. */
    "party.charge.change": operation({
      input: z.object({ charge: id, ...SAID, left: LEFT, accept: answers }),
      write: true,
      run: ({ accept, amount, charge, date, description, left }) => {
        needAsLeft(charge, left);
        const { row } = need(charge);
        askCollected(charge, amount, accept);
        write(charge, row.accountId, {
          amount,
          description,
          date: date ?? dayOf(row),
        });
        return saidOf(charge, row);
      },
    }),
    "party.charge.reverse": operation({
      input: z.object({ charge: id, left: LEFT, accept: answers }),
      write: true,
      run: ({ accept, charge, left }) => {
        needAsLeft(charge, left);
        const { isLive, row } = need(charge);
        if (!isLive) throw practiceError("WRONG_STATUS", "Bu borç silinmiş.");
        askCollected(charge, 0, accept);
        write(charge, row.accountId, {
          amount: 0,
          description: row.description,
          date: dayOf(row),
        });
        return saidOf(charge, row);
      },
    }),
  });
};

export { DEBT_TYPE, manualDebtsModule };
