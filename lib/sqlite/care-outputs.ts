import { discountName } from "@handijitcom/app-kit";
import type { Pct2 } from "@handijitcom/decimal";
import type { ContactId } from "@handijitcom/domain-party";
import { instantToZonedTime } from "@handijitcom/date";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import {
  APPOINTMENT_CARD,
  APPOINTMENT_CARD_ROLL,
  CALL_LIST,
  DAY_LIST,
  GOAL,
  GOAL_LEVELS,
  goalTree,
  INFO_NOTE,
  INFO_NOTE_SMALL,
  OUTPUT_NAMES,
  phasesOf,
  PLAN_ITEM,
  PLAN_ITEM_STATUSES,
  PLAN_PAPER,
  practiceError,
  PRESCRIPTION_NOTE,
  SESSION_SHEET,
} from "@handijitcom/engine-practice-management";
import { z } from "zod";

import type { PracticeCalendar } from "./calendar";
import { animalDetail, needFile, weightOf } from "./client";
import type { Weight } from "./client";
import type { EncounterRow, PracticeEncounters } from "./encounters";
import { everyRow } from "./every-row";
import { day } from "./input";
import { read } from "./outputs";
import type { PracticePlans } from "./plans";
import type { PracticeWorld } from "./world";
import { fileNameOf, phoneText, staffNameOf } from "./names";

/** "05.01.2027 10:00", as a paper says a wall time. */
const wallText = (at: string): string =>
  `${at.slice(8, 10)}.${at.slice(5, 7)}.${at.slice(0, 4)} ${at.slice(11, 16)}`;
const labelIn = (
  options: readonly { readonly value: string; readonly label: string }[],
  value: unknown
): string =>
  (options.find((option) => option.value === value) as { label: string }).label;

type DayLine = {
  readonly startsAt: string;
  readonly endsAt: string;
  readonly who: string;
  readonly serviceName: string;
  readonly staffName: string;
  readonly status: string;
  readonly note: string;
};
type CallLine = {
  readonly name: string;
  readonly recipient: { readonly phone: string | null };
  readonly kindLabel: string;
  readonly detail: string;
  readonly nextOn: string;
};

/** The papers of the work: what a client takes home, and the lists the staff works from. */
const registerCareOutputs = (
  world: PracticeWorld,
  {
    calendar,
    encounters,
    plans,
  }: {
    readonly calendar: PracticeCalendar;
    readonly encounters: PracticeEncounters;
    readonly plans: PracticePlans;
  },
  operations: OperationTable
): void => {
  const { clock, data, outputs, program, record, services } = world;
  /** Reads an operation of the engine: a list is printed as its page shows it. */
  const ask = <T>(channel: string, input: unknown): T => {
    const answer = operations[channel]?.(input) as
      | { readonly ok: true; readonly value: T }
      | { readonly ok: false; readonly message: string };
    if (!answer.ok) throw practiceError("INVALID", answer.message);
    return answer.value;
  };
  const staffName = (staffId: string | null): string =>
    staffNameOf(world, staffId) ?? "";
  const nameOfService = (serviceId: string): string =>
    (
      data.db
        .prepare("SELECT name FROM product_product WHERE id = ?")
        .get(serviceId) as { name: string }
    ).name;
  const upper = (term: string): string =>
    program.term(term).toLocaleUpperCase("tr");
  const labels = {
    clientLabel: upper("client"),
    staffLabel: upper("staff"),
    staffTitle: program.term("staff"),
  };
  const document = (code: string, subtitle = "") => ({
    title: OUTPUT_NAMES[code] as string,
    subtitle,
  });

  const weightText = (weight: Weight | null): string =>
    weight === null
      ? ""
      : `${(weight.value / 10_000).toLocaleString("tr-TR")} ${weight.unit}`;

  // --- The visit -------------------------------------------------------------------------------
  /** An encounter as a paper may say it: the private note is never read here. */
  const visitOf = (encounterId: string) => {
    const row = encounters.need(encounterId);
    const file = needFile(world, row.client_id);
    return {
      row,
      file,
      ...labels,
      person: file.display_name,
      isPerson: file.kind === "person",
      owner:
        file.kind === "person"
          ? ""
          : (
              services.party.contacts.get(file.contact_id as never) as {
                name: string;
              }
            ).name,
      animal: animalDetail(file),
      weight: file.kind === "person" ? "" : weightText(weightOf(world, row)),
      on: row.seen_on,
      staff: staffName(row.staff_id),
      summary: row.shareable_summary,
      medications: data.db
        .prepare(
          `SELECT name, dose, usage, duration FROM practice_medication
           WHERE encounter_id = ? AND deleted_at IS NULL ORDER BY created_at, id`
        )
        .all(encounterId) as readonly Readonly<Record<string, string>>[],
    };
  };
  const titled = (code: string) => (encounterId: string) =>
    `${OUTPUT_NAMES[code] as string} · ${needFile(world, encounters.need(encounterId).client_id).display_name}`;

  outputs.register({
    code: "prescription-note",
    layouts: { A5: PRESCRIPTION_NOTE },
    title: titled("prescription-note"),
    data: (encounterId, company) => {
      const { row, file, ...visit } = visitOf(encounterId);
      if (visit.medications.length === 0)
        throw practiceError("INVALID", "Yazılmış ilaç yok.");
      return {
        company,
        document: document("prescription-note", file.file_no),
        ...visit,
        encounter: row.id,
      };
    },
  });

  const nextOf = data.db.prepare(
    `SELECT s.starts_at AS at FROM practice_appointment t
     JOIN scheduling_appointment s ON t.source_type = 'scheduling.appointment' AND s.id = t.source_id
     WHERE t.client_id = ? AND t.deleted_at IS NULL AND s.status = 'booked' AND s.starts_at >= ?
     ORDER BY s.starts_at LIMIT 1`
  );
  outputs.register({
    code: "info-note",
    layouts: { A4: INFO_NOTE, A5: INFO_NOTE_SMALL },
    title: titled("info-note"),
    data: (encounterId, company) => {
      const { row, file, ...visit } = visitOf(encounterId);
      const next = nextOf.get(file.id, calendar.nowWall()) as
        { at: string } | undefined;
      if (
        visit.summary === "" &&
        visit.medications.length === 0 &&
        row.next_control_on === null &&
        next === undefined
      )
        throw practiceError(
          "INVALID",
          "Paylaşılacak özet boş; önce özeti yazın."
        );
      return {
        company,
        document: document("info-note", file.file_no),
        ...visit,
        phone: phoneText(company.phone),
        controlDay: program.term("control.day"),
        nextControlOn: row.next_control_on,
        nextAt: next === undefined ? "" : wallText(next.at),
      };
    },
  });

  // --- The sessions ----------------------------------------------------------------------------
  const sessionOf = (row: EncounterRow) => {
    const start = instantToZonedTime(new Date(row.started_at)).time;
    const closed =
      row.closed_at === null
        ? null
        : instantToZonedTime(new Date(row.closed_at));
    // One finished on another day was not going on until then: only its start is known.
    const end =
      closed?.date === row.seen_on && closed.time > start ? closed.time : "";
    return {
      on: row.seen_on,
      hours: [start, end]
        .filter((time) => time !== "")
        .map((time) => time.slice(0, 5))
        .join(" – "),
      what:
        encounters
          .servicesOf(row)
          .map(({ quantity, service }) =>
            quantity === 1
              ? nameOfService(service)
              : `${nameOfService(service)} × ${String(quantity)}`
          )
          .join(", ") || row.kind,
      staff: staffName(row.staff_id),
    };
  };
  const period = z.object({ from: day, to: day }).partial();
  outputs.register({
    code: "session-sheet",
    layouts: { A4: SESSION_SHEET },
    /** An encounter's own sheet, or a file's sessions from a day to another. */
    data: (recordId, company, params) => {
      const { from = "", to = "9999" } = read(period, params);
      const one = data.db
        .prepare("SELECT * FROM practice_encounter WHERE id = ?")
        .get(recordId) as EncounterRow | undefined;
      const rows =
        one === undefined
          ? (data.db
              .prepare(
                `SELECT * FROM practice_encounter WHERE client_id = ? AND deleted_at IS NULL
                   AND status = 'closed' AND seen_on >= ? AND seen_on <= ? ORDER BY started_at, id`
              )
              .all(
                needFile(world, recordId).id,
                from,
                to
              ) as unknown as EncounterRow[])
          : [one];
      if (rows.length === 0)
        throw practiceError("NOT_FOUND", "Bu günlerde yapılmış seans yok.");
      const file = needFile(world, one?.client_id ?? recordId);
      return {
        company,
        document: {
          title: program.outputNames["session-sheet"] as string,
          subtitle: "",
        },
        ...labels,
        person: file.display_name,
        fileNo: file.file_no,
        countLabel: upper("encounter"),
        // An animal's sheet is signed by whom it belongs to.
        signerLabel:
          file.kind === "person"
            ? `${labels.clientLabel} YA DA VELİSİ`
            : upper("owner"),
        count: String(rows.length),
        sessions: rows.map(sessionOf),
        summary: one?.shareable_summary ?? "",
        staff: one === undefined ? "" : staffName(one.staff_id),
      };
    },
  });

  // --- The plan --------------------------------------------------------------------------------
  outputs.register({
    code: "plan",
    layouts: { A4: PLAN_PAPER },
    title: (planId) => plans.plan(planId).title,
    data: (planId, company) => {
      const plan = plans.plan(planId);
      const file = needFile(world, plan.client_id);
      const query = {
        search: "",
        filters: { plan: [planId] },
        sort: null as never,
        offset: 0,
        limit: 500,
      };
      const items = record(PLAN_ITEM.id).list({
        ...query,
        sort: PLAN_ITEM.list.defaultSort,
      }).rows;
      const goals = record(GOAL.id).list({
        ...query,
        sort: GOAL.list.defaultSort,
      }).rows;
      if (items.length === 0 && goals.length === 0)
        throw practiceError(
          "INVALID",
          "Plan boş; önce kalem ya da hedef ekleyin."
        );
      const subtotal = items.reduce(
        (sum, item) => sum + (item["total"] as number),
        0
      );
      const discount = items.reduce(
        (sum, item) => sum + (item["whole_discount"] as number),
        0
      );
      const { discount_rate: rate } = plan;
      return {
        company,
        document: {
          title: plan.title,
          subtitle: plan.revision === 1 ? "" : `Sürüm ${String(plan.revision)}`,
        },
        ...labels,
        areaLabel: program.term("planArea"),
        person: fileNameOf(world, file.id),
        phone: phoneText(
          services.party.contacts.get(file.contact_id as ContactId)?.phoneE164
        ),
        fileNo: file.file_no,
        // The day it was shown; one still being prepared is of the day it is printed.
        on: plan.presented_on ?? clock.today(),
        staff: staffName(plan.staff_id),
        hasAreas: items.some(
          (item) => Boolean(item["area"]) || Boolean(item["detail"])
        ),
        hasItems: items.length > 0,
        phases: phasesOf(items, program.lists.planPhases).map(
          ({ name, items: of }) => ({
            name: name.toLocaleUpperCase("tr"),
            items: of.map((item) => ({
              name: nameOfService(item["service"] as string),
              area: [item["area"], item["detail"]].filter(Boolean).join(", "),
              quantity: String(item["quantity"]),
              status: labelIn(PLAN_ITEM_STATUSES, item["item_status"]),
              total: item["total"],
            })),
          })
        ),
        subtotal,
        discount,
        discountName: discountName(
          rate === null ? null : { rate: rate as Pct2 }
        ),
        total: subtotal - discount,
        goals: goalTree(goals).map(({ goal }) => ({
          level: labelIn(GOAL_LEVELS, goal["level"]),
          text: goal["text"],
          criterion: goal["criterion"],
          progress: String(goal["progress"]),
        })),
      };
    },
  });

  // --- The calendar ----------------------------------------------------------------------------
  outputs.register({
    code: "appointment-card",
    layouts: { A5: APPOINTMENT_CARD, "receipt-80": APPOINTMENT_CARD_ROLL },
    data: (appointmentId, company) => {
      const visit = calendar.visit(appointmentId);
      if (visit.client === null)
        throw practiceError(
          "INVALID",
          "Grup randevusu tek kişi için basılmaz; günü ve saati grup listesinden verin."
        );
      const staff = visit.resources
        .map(({ resourceId }) => services.scheduling.resources.get(resourceId))
        .find(({ kind }) => kind === "person");
      return {
        company,
        document: document("appointment-card"),
        person: needFile(world, visit.client).display_name,
        at: wallText(visit.startsAt),
        service: nameOfService(visit.service),
        staff: staff?.name ?? "",
        address: company.address ?? "",
        phone: phoneText(company.phone),
      };
    },
  });
  outputs.register({
    code: "day-list",
    layouts: { A4: DAY_LIST },
    /** The record is the day itself; `staff` leaves one person's. */
    data: (on, company, { staff }) => {
      const { rows } = ask<{ rows: readonly (DayLine & { staff: string })[] }>(
        "calendar.day",
        { from: on }
      );
      const chosen = rows.filter(
        (row) =>
          row.status !== "cancelled" && (staff == null || row.staff === staff)
      );
      const people = [...new Set(chosen.map(({ staffName: name }) => name))];
      return {
        company,
        document: document("day-list", wallText(`${on}T00:00`).slice(0, 10)),
        sections:
          people.length === 0
            ? [{ title: "RANDEVU YOK", columns: [], rows: [] }]
            : people.map((name) => ({
                title: (name || "Belirtilmemiş").toLocaleUpperCase("tr"),
                columns: [
                  "Saat",
                  program.term("client"),
                  program.term("service"),
                  "Not",
                ],
                rows: chosen
                  .filter((row) => row.staffName === name)
                  .map((row) => ({
                    cells: [
                      `${row.startsAt.slice(11, 16)} – ${row.endsAt.slice(11, 16)}`,
                      row.who,
                      row.serviceName,
                      row.note,
                    ],
                  })),
              })),
      };
    },
  });

  // --- The calls -------------------------------------------------------------------------------
  const calls = z.object({
    kinds: z.array(z.string()).optional(),
    staff: z.string().nullable().optional(),
  });
  outputs.register({
    code: "call-list",
    layouts: { A4: CALL_LIST },
    /** Whom to call by today, as Takip lists them; the record is the day it is printed on. */
    data: (_on, company, params) => {
      const asked = read(calls, params);
      const rows = everyRow(
        (page) =>
          ask<{ rows: readonly CallLine[] }>("followups.list", {
            ...asked,
            ...page,
          }).rows
      );
      return {
        company,
        document: document(
          "call-list",
          wallText(`${clock.today()}T00:00`).slice(0, 10)
        ),
        sections: [
          {
            title: `ARANACAK ${String(rows.length)} KİŞİ`,
            columns: ["Ad", "Telefon", "Neden", "Gün", "Sonuç"],
            rows: rows.map((row) => ({
              cells: [
                row.name,
                phoneText(row.recipient.phone),
                [row.kindLabel, row.detail].filter(Boolean).join(" · "),
                wallText(`${row.nextOn}T00:00`).slice(0, 10),
                "",
              ],
            })),
          },
        ],
      };
    },
  });
};

export { registerCareOutputs };
