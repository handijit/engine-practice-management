import { createStore } from "@handijitcom/data/sqlite";
import { createDailyCounter } from "@handijitcom/engine-kit/sqlite";
import {
  practiceError,
  PRACTICE_RECORD_TYPES,
} from "@handijitcom/engine-practice-management";

import type { PracticeCalendar } from "./calendar";
import { needFile } from "./client";
import type { PracticeRights } from "./rights";
import { PRACTICE_TABLE } from "./schema";
import type { PracticeWorld } from "./world";

const RECEPTION_TYPE = PRACTICE_RECORD_TYPES.reception;

/** `practice_reception` as the engine reads it. */
type ReceptionRow = {
  readonly id: string;
  readonly version: number;
  readonly client_id: string;
  readonly day: string;
  readonly queue_no: number;
  readonly staff_id: string | null;
  readonly coverage_id: string | null;
  readonly appointment_id: string | null;
  readonly status: "done" | "in_room" | "left" | "waiting";
  readonly arrived_at: string;
};
type AskedService = {
  readonly service: string;
  readonly quantity: number;
  /** In kuruş, for one; null for the price list's. */
  readonly price: number | null;
};

type PracticeReception = {
  readonly need: (id: string) => ReceptionRow;
  readonly admit: (what: {
    readonly client: string | null;
    readonly staff: string | null;
    readonly services: readonly AskedService[];
    /** Left out: the policy in force. Null: nobody pays a part of it. */
    readonly coverage?: string | null | undefined;
    readonly appointment: string | null;
  }) => { readonly id: string; readonly queueNo: number };
  /** Gives whoever waits to another of the staff. */
  readonly assign: (id: string, staff: string) => void;
  readonly call: (id: string) => void;
  readonly finish: (id: string) => void;
  /** Went without being seen: what was charged for it is taken back. */
  readonly leave: (id: string, reason: string) => void;
};

/**
 * Who came today and in which order (engine document section 2, `reception`): a number that
 * starts at one each morning, and the charge of what they came for, so it can be paid before the
 * examination. What reception charged, the encounter does not charge again.
 */
const createReception = (
  { clock, data, hooks, services }: PracticeWorld,
  {
    calendar,
    rights,
  }: { readonly calendar: PracticeCalendar; readonly rights: PracticeRights }
): PracticeReception => {
  const { db } = data;
  const table = createStore(data, PRACTICE_TABLE.reception);
  const queue = createDailyCounter(data, {
    key: "practice.queue",
    today: clock.today,
    node: false,
  });
  const policies = db.prepare(
    `SELECT id, client_id AS client, institution_account_id AS institution FROM practice_coverage
     WHERE deleted_at IS NULL AND client_id = ?1
       AND COALESCE(valid_from, ?2) <= ?2 AND COALESCE(valid_to, ?2) >= ?2
     ORDER BY created_at DESC, id DESC`
  );

  const need: PracticeReception["need"] = (id) => {
    const row = table.get(id);
    if (row === undefined)
      throw practiceError("NOT_FOUND", "Kabul bulunamadı.");
    return row as unknown as ReceptionRow;
  };
  const needHere = (id: string): ReceptionRow => {
    const row = need(id);
    if (row.status === "done" || row.status === "left")
      throw practiceError(
        "WRONG_STATUS",
        row.status === "done" ? "Bu kabul bitti." : "Bu kişi ayrılmış."
      );
    return row;
  };
  const setStatus = (
    row: ReceptionRow,
    status: ReceptionRow["status"],
    reason?: string
  ): void => {
    if (row.status !== status)
      table.update(
        row.id,
        row.version,
        { status },
        reason === undefined ? {} : { reason }
      );
  };

  hooks.events.on("practice.encounter.opened", ({ receptionId }) => {
    if (receptionId !== null) setStatus(needHere(receptionId), "in_room");
  });
  hooks.events.on("practice.encounter.closed", ({ receptionId }) => {
    if (receptionId !== null) setStatus(need(receptionId), "done");
  });
  hooks.fileUses.push(
    (clientId) =>
      table.count({ where: "client_id = ?", params: [clientId] }) > 0
  );
  hooks.staffWork.push({
    preview: () => [],
    handover: (staffId) => {
      // Whoever waits for someone who left is given to another at the desk.
      for (const row of table.list({
        where: "staff_id = ? AND status = 'waiting'",
        params: [staffId],
      }))
        table.update(row["id"] as string, row["version"] as number, {
          staff_id: null,
        });
    },
  });

  return {
    need,
    admit: ({ client, staff, services: asked, coverage, appointment }) => {
      const visit = appointment === null ? null : calendar.visit(appointment);
      if (visit !== null && visit.client === null)
        throw practiceError(
          "INVALID",
          "Grup randevusu kabulden geçmez; gelenleri randevudan işaretleyin.",
          "appointment"
        );
      if (client !== null && visit !== null && visit.client !== client)
        throw practiceError(
          "INVALID",
          "Bu randevu seçtiğiniz dosyanın değil; dosyayı yeniden seçin.",
          "client"
        );
      const clientId = visit?.client ?? client;
      if (clientId === null)
        throw practiceError("INVALID", "Dosya seçin.", "client");
      needFile({ data }, clientId);
      const today = clock.today();
      if (
        table.count({
          where:
            "client_id = ? AND day = ? AND status IN ('waiting','in_room')",
          params: [clientId, today],
        }) > 0
      )
        throw practiceError(
          "WRONG_STATUS",
          "Bu dosya bugün zaten kabul edildi.",
          "client"
        );
      const held =
        visit?.resources
          .map(({ resourceId }) =>
            services.scheduling.resources.get(resourceId)
          )
          .find((resource) => resource.kind === "person")?.subjectId ?? null;
      const seenBy = staff ?? held;
      if (seenBy !== null) calendar.resourceOf(seenBy);
      const policy = policies.all(clientId, today) as {
        id: string;
        institution: string;
      }[];
      const chosen =
        coverage === undefined
          ? (policy[0] ?? null)
          : coverage === null
            ? null
            : (policy.find((each) => each.id === coverage) ?? undefined);
      if (chosen === undefined)
        throw practiceError(
          "INVALID",
          "Bu poliçe bugün geçerli değil ya da başka dosyanın.",
          "coverage"
        );
      if (visit !== null && visit.status !== "arrived")
        calendar.arrive(visit.id);
      const { value } = queue.next();
      const id = table.insert({
        client_id: clientId,
        day: today,
        queue_no: value,
        staff_id: seenBy,
        coverage_id: chosen?.id ?? null,
        appointment_id: appointment,
        status: "waiting",
        arrived_at: clock.now(),
      })["id"] as string;
      hooks.events.emit({
        type: "practice.reception.admitted",
        receptionId: id,
        clientId,
        staffId: seenBy,
        institution: chosen?.institution ?? null,
        on: today,
        services: asked.map((each) => ({
          ...each,
          // What was bought before is used when the work is done, not paid again.
          covered: Math.min(
            rights.left(clientId, each.service, today),
            each.quantity
          ),
        })),
      });
      return { id, queueNo: value };
    },
    assign: (id, staff) => {
      calendar.resourceOf(staff);
      const row = needHere(id);
      table.update(id, row.version, { staff_id: staff });
    },
    call: (id) => {
      setStatus(needHere(id), "in_room");
    },
    finish: (id) => {
      setStatus(needHere(id), "done");
    },
    leave: (id, reason) => {
      const row = needHere(id);
      const open = db
        .prepare(
          `SELECT 1 FROM practice_encounter WHERE reception_id = ? AND status = 'open'
             AND deleted_at IS NULL LIMIT 1`
        )
        .get(id);
      if (open !== undefined)
        throw practiceError(
          "WRONG_STATUS",
          "Bu kabulün açık görüşmesi var; önce onu kapatın ya da iptal edin."
        );
      setStatus(row, "left", reason);
      hooks.events.emit({
        type: "practice.reception.left",
        receptionId: id,
        reason,
      });
    },
  };
};

export type { PracticeReception, ReceptionRow };
export { createReception, RECEPTION_TYPE };
