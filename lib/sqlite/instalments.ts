import type { Kurus } from "@handijitcom/decimal";
import { BILLING_SCHEDULE_RECORD_TYPES } from "@handijitcom/domain-billing-schedule";
import type { PlanDetail } from "@handijitcom/domain-billing-schedule";
import type { AccountId, MovementId } from "@handijitcom/domain-party";
import type { Movement } from "@handijitcom/domain-treasury";
import {
  practiceError,
  PRACTICE_RECORD_TYPES,
} from "@handijitcom/engine-practice-management";

import type { ChargeRow, PracticeCharges } from "./charges";
import { needFile } from "./client";
import type { PayMethod, PracticeMoney } from "./money";
import type { PracticePlans } from "./plans";
import type { PracticeWorld } from "./world";
import { noteOf } from "./input";

const { planItem: PLAN_ITEM } = PRACTICE_RECORD_TYPES;
const ACCRUAL_TYPE = BILLING_SCHEDULE_RECORD_TYPES.accrual;

type InstalmentTerms = {
  readonly client: string;
  /** What is owed already. */
  readonly charges: readonly string[];
  /** Accepted items of a plan that are not done yet: they are charged with the agreement. */
  readonly planItems: readonly string[];
  readonly downPayment: number;
  readonly count: number;
  readonly firstDue: string;
};

type PracticeInstalments = {
  /** The lines the terms make, and what they add up to. */
  readonly preview: (terms: InstalmentTerms) => {
    readonly total: number;
    readonly lines: readonly {
      readonly label: string;
      readonly dueOn: string;
      readonly amount: number;
    }[];
  };
  readonly create: (
    terms: InstalmentTerms & {
      /** How the down payment is paid now; null: it is owed. */
      readonly method: PayMethod | null;
      readonly note: string;
    }
  ) => { readonly plan: PlanDetail; readonly payment: Movement | null };
  /** Takes back a plan nothing of which is paid: its charges are owed as they were. */
  readonly cancel: (plan: string, reason: string) => void;
  /** The instalment a movement of the ledger is, by the accrual that posted it. */
  readonly labelOf: (accrual: string) => {
    readonly plan: string;
    readonly label: string;
  };
  readonly chargesOf: (plan: string) => readonly ChargeRow[];
};

const lineLabel = (seq: number, count: number): string =>
  seq === 0 ? "Peşinat" : `${String(seq)}/${String(count)}. taksit`;

/**
 * Payment plans (engine document section 5.2, "Borç"): what is open of the chosen charges leaves
 * them and is owed by the instalments instead, so the client owes the same as before.
 */
const createInstalments = (
  { clock, data, services: { billingSchedule, party } }: PracticeWorld,
  {
    charges,
    money,
    plans,
  }: {
    readonly charges: PracticeCharges;
    readonly money: PracticeMoney;
    readonly plans: PracticePlans;
  }
): PracticeInstalments => {
  const { ledger } = party;

  const chargesOf: PracticeInstalments["chargesOf"] = (plan) =>
    (
      data.db
        .prepare(
          `SELECT id FROM practice_charge WHERE plan_id = ? AND status = 'live'
           AND deleted_at IS NULL ORDER BY charged_on, id`
        )
        .all(plan) as { id: string }[]
    ).map(({ id }) => charges.get(id));

  /** What is owed of the chosen work, as it would be charged today. */
  const amountOf = ({
    client,
    charges: chosen,
    planItems,
  }: InstalmentTerms) => {
    const owed = chosen.map((id) => {
      const row = charges.get(id);
      if (row.client_id !== client)
        throw practiceError("INVALID", "Ücret başka bir dosyanın.", "charges");
      const open = row.status === "live" ? charges.openShare(row) : 0;
      if (open === 0)
        throw practiceError(
          "WRONG_STATUS",
          "Seçilen ücretlerden birinin borcu yok; listeyi yenileyin."
        );
      return open;
    });
    const items = planItems.map((id) => {
      const item = plans.item(id);
      const { client_id: of } = plans.plan(item.plan_id);
      if (of !== client)
        throw practiceError(
          "INVALID",
          "Kalem başka bir dosyanın.",
          "planItems"
        );
      if (
        !["accepted", "in_progress"].includes(item.status) ||
        charges.ofSource({ type: PLAN_ITEM, id }).length > 0
      )
        throw practiceError(
          "WRONG_STATUS",
          "Yalnız kabul edilmiş ve ücreti yazılmamış kalem ödeme planına girer."
        );
      return item;
    });
    return { owed: owed.reduce((sum, open) => sum + open, 0), items };
  };

  const chargeItems = (
    client: string,
    items: ReturnType<typeof amountOf>["items"]
  ): readonly string[] =>
    items.map((item) =>
      charges.post({
        client,
        product: item.service_id,
        on: clock.today(),
        quantity: item.quantity,
        price: item.unit_price,
        discount: item.discount,
        source: { type: PLAN_ITEM, id: item.id },
        staff: plans.plan(item.plan_id).staff_id,
      })
    );

  const planOf = (terms: InstalmentTerms, total: number, note = "") => {
    if (terms.downPayment >= total)
      throw practiceError(
        "INVALID",
        "Peşinat toplam borçtan küçük olmalı.",
        "downPayment"
      );
    if (terms.firstDue < clock.today())
      throw practiceError(
        "INVALID",
        "İlk taksit bugünden önce olamaz.",
        "firstDue"
      );
    return {
      accountId: needFile({ data }, terms.client).account_id as AccountId,
      name: `Ödeme planı ${clock.today()}`,
      date: clock.today(),
      total: total as Kurus,
      downPayment: terms.downPayment as Kurus,
      count: terms.count,
      firstDue: terms.firstDue,
      note: noteOf(note),
    };
  };

  return {
    chargesOf,
    preview: (terms) => {
      const { owed, items } = amountOf(terms);
      const total = items.reduce(
        (sum, item) =>
          sum +
          charges.clientShareOf({
            client: terms.client,
            product: item.service_id,
            quantity: item.quantity,
            price: item.unit_price,
            discount: item.discount,
          }),
        owed
      );
      return {
        total,
        lines: billingSchedule
          .previewPlan(planOf(terms, total))
          .map(({ kind, dueDate, amount }, index) => ({
            label: lineLabel(
              kind === "down_payment"
                ? 0
                : index + (terms.downPayment > 0 ? 0 : 1),
              terms.count
            ),
            dueOn: dueDate,
            amount,
          })),
      };
    },
    create: ({ method, note, ...terms }) => {
      const { items } = amountOf(terms);
      const shares = new Map<string, number>([
        ...terms.charges.map(
          (id) => [id, charges.openShare(charges.get(id))] as const
        ),
        // The whole of what is charged for the agreement: a deposit pays the first instalment.
        ...chargeItems(terms.client, items).map(
          (id) => [id, charges.get(id).client_share] as const
        ),
      ]);
      if (shares.size === 0)
        throw practiceError(
          "INVALID",
          "Ödeme planına girecek borcu seçin.",
          "charges"
        );
      const total = [...shares.values()].reduce((sum, share) => sum + share, 0);
      const plan = billingSchedule.createPlan(planOf(terms, total, note));
      for (const [id, share] of shares)
        if (share > 0) charges.plan(id, plan.id, share);
      const debts = data.db
        .prepare(
          `SELECT a.party_movement_id AS debt, i.due_date AS dueOn, i.kind AS kind
           FROM billingschedule_installment i
           JOIN billingschedule_accrual a ON a.id = i.accrual_id
           WHERE i.plan_id = ? AND i.deleted_at IS NULL ORDER BY i.seq`
        )
        .all(plan.id) as { debt: string; dueOn: string; kind: string }[];
      // Its day is the one agreed on: past it the instalment is late, on the account and everywhere.
      for (const { debt, dueOn } of debts)
        // One an advance has paid already waits for no day.
        if (
          (ledger.get(debt as MovementId) as { openAmount: number })
            .openAmount > 0
        )
          ledger.setDue({ movementId: debt as MovementId, dueOn });
      const down = debts.find(({ kind }) => kind === "down_payment");
      const paid =
        method === null || down === undefined
          ? null
          : money.collect({
              account: plan.accountId,
              amount: terms.downPayment,
              method,
              debts: [{ debt: down.debt, amount: terms.downPayment }],
              note: "Peşinat",
            });
      ledger.settle(plan.accountId);
      return {
        plan: billingSchedule.getPlan(plan.id),
        payment: paid,
      };
    },
    cancel: (id, reason) => {
      const plan = billingSchedule.getPlan(id as never);
      billingSchedule.cancelPlan(plan.id, plan.version, reason);
      for (const row of chargesOf(id)) {
        charges.plan(row.id, null);
        // Charged for the agreement alone: the work is not done yet.
        if (
          row.source_type === PLAN_ITEM &&
          plans.item(row.source_id).status !== "done"
        )
          charges.cancel(row.id, reason);
      }
    },
    labelOf: (accrual) => {
      const row = data.db
        .prepare(
          `SELECT p.id AS plan, i.seq AS seq, p.count AS count FROM billingschedule_accrual a
           JOIN billingschedule_installment i ON i.id = a.installment_id
           JOIN billingschedule_plan p ON p.id = i.plan_id WHERE a.id = ?`
        )
        .get(accrual) as { plan: string; seq: number; count: number };
      return { plan: row.plan, label: lineLabel(row.seq, row.count) };
    },
  };
};

export type { InstalmentTerms, PracticeInstalments };
export { ACCRUAL_TYPE, createInstalments, lineLabel };
