import { createStore } from "@handijitcom/data/sqlite";
import type { AccountId } from "@handijitcom/domain-party";
import {
  practiceError,
  PRACTICE_RECORD_TYPES,
} from "@handijitcom/engine-practice-management";

import type { PracticeCalendar } from "./calendar";
import { needFile } from "./client";
import { PRACTICE_TABLE } from "./schema";
import type { PracticeWorld } from "./world";

const LAB_TYPE = PRACTICE_RECORD_TYPES.labOrder;
/** The works that are still at the laboratory. */
const AWAY = "('sent','rework')";

/** `practice_lab_order` as the engine reads it. */
type LabRow = {
  readonly id: string;
  readonly version: number;
  readonly client_id: string;
  readonly plan_item_id: string | null;
  readonly lab_account_id: string;
  readonly work_type: string;
  readonly shade: string;
  readonly sent_on: string;
  readonly expected_on: string;
  readonly returned_on: string | null;
  readonly cost: number;
  readonly status: "cancelled" | "returned" | "rework" | "sent";
  readonly trial_appointment_id: string | null;
};

type LabWork = {
  readonly need: (id: string) => LabRow;
  readonly send: (what: {
    readonly client: string;
    readonly laboratory: string;
    readonly workType: string;
    readonly shade: string;
    readonly planItem: string | null;
    readonly sentOn: string;
    readonly expectedOn: string;
    readonly trial: string | null;
  }) => string;
  /** What was agreed otherwise while the work is away. */
  readonly change: (
    id: string,
    what: {
      readonly workType?: string | undefined;
      readonly shade?: string | undefined;
      readonly expectedOn?: string | undefined;
      readonly trial?: string | null | undefined;
    }
  ) => void;
  /** The work is back and is owed; asked again, it puts the cost right. */
  readonly giveBack: (id: string, on: string, cost: number) => void;
  /** Goes back to be put right; what it cost stands until it returns. */
  readonly rework: (id: string, expectedOn: string, reason: string) => void;
  readonly cancel: (id: string, reason: string) => void;
};

/**
 * What laboratories make for the clients (engine document section 2, `labwork`): a fitting is not
 * confirmed before its work is back, and what the work cost is owed to the laboratory and taken
 * off the practitioner's share.
 */
const createLabWork = (
  { clock, data, hooks, services }: PracticeWorld,
  calendar: PracticeCalendar
): LabWork => {
  const { ledger } = services.party;
  const { db } = data;
  const table = createStore(data, PRACTICE_TABLE.lab_order);
  const appointments = createStore(data, PRACTICE_TABLE.appointment);

  const need: LabWork["need"] = (id) => {
    const row = table.get(id);
    if (row === undefined)
      throw practiceError("NOT_FOUND", "Laboratuvar işi bulunamadı.");
    return row as unknown as LabRow;
  };
  const needAway = (id: string): LabRow => {
    const row = need(id);
    if (row.status !== "sent" && row.status !== "rework")
      throw practiceError(
        "WRONG_STATUS",
        row.status === "returned"
          ? "Bu iş laboratuvardan döndü."
          : "Bu iş iptal edilmiş."
      );
    return row;
  };
  const checkDays = (sentOn: string, expectedOn: string): void => {
    if (expectedOn < sentOn)
      throw practiceError(
        "INVALID",
        "Beklenen gün gönderimden önce olamaz.",
        "expectedOn"
      );
  };
  /** The fitting is the client's own and still ahead; a promise given for it is taken back. */
  const holdTrial = (trial: string | null, client: string): void => {
    if (trial === null) return;
    const visit = calendar.visit(trial);
    if (visit.client !== client)
      throw practiceError(
        "INVALID",
        "Prova randevusu aynı dosyanın olmalı.",
        "trial"
      );
    if (visit.status !== "planned" && visit.status !== "confirmed")
      throw practiceError(
        "INVALID",
        "Prova için gelecek bir randevu seçin.",
        "trial"
      );
    if (visit.status === "confirmed")
      appointments.update(trial, visit.version, { confirmed_at: null });
  };
  const forget = (row: LabRow, reason: string): void => {
    const debt = ledger.findBySource(LAB_TYPE, row.id);
    if (debt === null) return;
    ledger.reverse(debt.id, { reason, date: clock.today() });
    ledger.settle(debt.accountId);
  };

  const costs = db.prepare(
    `SELECT COALESCE(SUM(o.cost), 0) AS cost FROM practice_lab_order o
     JOIN practice_charge c ON c.source_type = '${PRACTICE_RECORD_TYPES.planItem}'
       AND c.source_id = o.plan_item_id
     WHERE c.id = ? AND o.deleted_at IS NULL AND o.status <> 'cancelled'`
  );
  hooks.workCost.push(
    (chargeId) => (costs.get(chargeId) as { cost: number }).cost
  );
  hooks.fileUses.push(
    (clientId) =>
      table.count({ where: "client_id = ?", params: [clientId] }) > 0
  );
  hooks.disposalHolds.push((clientId) =>
    table.count({
      where: `client_id = ? AND status IN ${AWAY}`,
      params: [clientId],
    }) === 0
      ? null
      : "Laboratuvardan dönmemiş iş var."
  );

  return {
    need,
    send: ({
      client,
      laboratory,
      workType,
      shade,
      planItem,
      sentOn,
      expectedOn,
      trial,
    }) => {
      needFile({ data }, client);
      checkDays(sentOn, expectedOn);
      if (services.party.accounts.get(laboratory as AccountId) === null)
        throw practiceError(
          "NOT_FOUND",
          "Laboratuvar bulunamadı.",
          "laboratory"
        );
      if (planItem !== null) {
        const owner = db
          .prepare(
            `SELECT p.client_id AS client, i.status AS status FROM practice_plan_item i
             JOIN practice_plan p ON p.id = i.plan_id
             WHERE i.id = ? AND i.deleted_at IS NULL`
          )
          .get(planItem) as { client: string } | undefined;
        if (owner?.client !== client)
          throw practiceError(
            "INVALID",
            "Plan kalemi aynı dosyanın olmalı.",
            "planItem"
          );
      }
      holdTrial(trial, client);
      return table.insert({
        client_id: client,
        plan_item_id: planItem,
        lab_account_id: laboratory,
        work_type: workType,
        shade,
        sent_on: sentOn,
        expected_on: expectedOn,
        status: "sent",
        trial_appointment_id: trial,
      })["id"] as string;
    },
    change: (id, { workType, shade, expectedOn, trial }) => {
      const row = needAway(id);
      if (expectedOn !== undefined) checkDays(row.sent_on, expectedOn);
      if (trial !== undefined && trial !== row.trial_appointment_id)
        holdTrial(trial, row.client_id);
      table.update(id, row.version, {
        ...(workType === undefined ? {} : { work_type: workType }),
        ...(shade === undefined ? {} : { shade }),
        ...(expectedOn === undefined ? {} : { expected_on: expectedOn }),
        ...(trial === undefined ? {} : { trial_appointment_id: trial }),
      });
    },
    giveBack: (id, on, cost) => {
      const row = need(id);
      if (row.status === "cancelled")
        throw practiceError("WRONG_STATUS", "Bu iş iptal edilmiş.");
      if (on < row.sent_on || on > clock.today())
        throw practiceError(
          "INVALID",
          "Dönüş, gönderimden bugüne kadar bir gün olmalı.",
          "on"
        );
      table.update(id, row.version, {
        status: "returned",
        returned_on: on,
        cost,
      });
      const posted = ledger.findBySource(LAB_TYPE, id);
      if ((posted?.amount ?? 0) === cost) return;
      forget(row, "Laboratuvar maliyeti düzeltildi.");
      if (cost === 0) return;
      ledger.post({
        accountId: row.lab_account_id as AccountId,
        date: on,
        kind: "charge",
        side: "credit",
        amount: cost as never,
        sourceType: LAB_TYPE,
        sourceId: id,
        description: row.work_type,
      });
      ledger.settle(row.lab_account_id as AccountId);
    },
    rework: (id, expectedOn, reason) => {
      const row = need(id);
      if (row.status !== "returned")
        throw practiceError(
          "WRONG_STATUS",
          "Yalnız laboratuvardan dönmüş iş düzeltmeye gider."
        );
      checkDays(clock.today(), expectedOn);
      table.update(
        id,
        row.version,
        { status: "rework", expected_on: expectedOn, returned_on: null },
        { reason }
      );
    },
    cancel: (id, reason) => {
      const row = need(id);
      if (row.status === "cancelled")
        throw practiceError("WRONG_STATUS", "Bu iş zaten iptal edilmiş.");
      table.update(id, row.version, { status: "cancelled" }, { reason });
      forget(row, reason);
    },
  };
};

export type { LabWork };
export { AWAY, createLabWork, LAB_TYPE };
