import {
  clientNameSql,
  clientSearchSql,
} from "@handijitcom/engine-practice-management";
import { isServiceError } from "@handijitcom/data";
import { createStore } from "@handijitcom/data/sqlite";
import {
  addDays,
  addMonths,
  getIsoWeekday,
  instantToZonedTime,
  zonedTimeToInstant,
} from "@handijitcom/date";
import type { WorkingCalendar } from "@handijitcom/domain-scheduling";
import { SCHEDULING_TABLES } from "@handijitcom/domain-scheduling/sqlite";
import type { EngineError } from "@handijitcom/engine-kit";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  allOf,
  inClause,
  operation,
  operationTable,
  tableRecord,
  tableView,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import {
  APPOINTMENT,
  APPOINTMENT_STATUSES,
  practiceError,
  PRACTICE_RECORD_TYPES,
  RESOURCE,
  RESOURCE_KINDS,
  WAITLIST,
} from "@handijitcom/engine-practice-management";
import { occurrencesBetween } from "@handijitcom/recurrence";
import { z } from "zod";

import {
  APPOINTMENT_TYPE,
  ENDS_AT,
  MAX_STAY_DAYS,
  SESSION_TYPE,
  sessionEnd,
  STARTS_AT,
  STATUS_SQL,
  VISIT_JOINS,
} from "../calendar";
import type { Booking, PracticeCalendar, Visit } from "../calendar";
import { cancelling } from "../cancelled-money";
import type { CancelWork } from "../cancelled-money";
import { needFile } from "../client";
import { DECEASED } from "../followups";
import { ALL_DAY_CALENDAR, companyCalendar } from "../company-calendar";
import { day, id, nothing } from "../input";
import { PRACTICE_TABLE } from "../schema";
import { undoable } from "../undoable";
import { fileNameOf, namesOf, staffNameOf } from "../names";
import type { PracticePlans } from "../plans";
import type { PracticeRights } from "../rights";
import type { PracticeWorld } from "../world";

const wallTime = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Gün ve saat seçin.");
const timeOfDay = z.string().regex(/^\d{2}:\d{2}$/, "Saat yazın.");
/** The company's wall time of an instant, as the calendar writes it. */
const wallOf = (instant: string): string => {
  const { date, time } = instantToZonedTime(new Date(instant));
  return `${date}T${time.slice(0, 5)}`;
};
const optionalId = id.nullable().optional();
const minutes = z.number().int().min(5).max(1440).nullable().optional();
const override = z
  .string()
  .trim()
  .min(1, "Nedenini yazın.")
  .max(300)
  .nullable()
  .optional();
const holds = {
  staff: optionalId,
  resources: z.array(id).max(10).optional(),
};

const NIGHT_AND_DAY = Object.fromEntries(
  [1, 2, 3, 4, 5, 6, 7].map((weekday) => [
    String(weekday),
    [{ start: "00:00", end: "00:00" }],
  ])
);
/** How far ahead a make-up hour is looked for. */
const MAKEUP_DAYS = 14;
/** A question about a stretch of days asks for no more than this. */
/** Six weeks: a month is drawn with the days around it. */
const MAX_BOARD_DAYS = 42;

const kindList = RESOURCE_KINDS.map(({ value }) => `'${value}'`).join(",");
const STAFF_OF = `(SELECT r.subject_id FROM scheduling_allocation h
  JOIN scheduling_resource r ON r.id = h.resource_id AND r.subject_type = '${PRACTICE_RECORD_TYPES.staff}'
  WHERE h.owner_type = t.source_type AND h.owner_id = t.source_id LIMIT 1)`;
const PHONE = `(SELECT NULLIF(k.phone_e164, '') FROM party_contact k WHERE k.id = c.contact_id)`;
const WHO = `COALESCE(${clientNameSql("c")}, g.name)`;

const appointmentRecord = ({ data }: PracticeWorld): RecordService => {
  const refuse = (): never => {
    throw practiceError(
      "WRONG_STATUS",
      "Randevu Takvim'den verilir, taşınır ve iptal edilir."
    );
  };
  return {
    ...tableRecord(data, {
      table: PRACTICE_TABLE.appointment,
      joins: `${VISIT_JOINS}
        LEFT JOIN practice_client c ON c.id = t.client_id
        LEFT JOIN practice_client_group g ON g.id = t.group_id`,
      select: `substr(${STARTS_AT}, 1, 10) AS date, substr(${STARTS_AT}, 12) AS time,
        ${WHO} AS who, ${PHONE} AS phone, t.client_id AS client, t.group_id AS "group",
        ${STAFF_OF} AS staff, t.service_id AS service, t.kind AS appointment_kind,
        t.cancel_class AS cancel_class, ${STATUS_SQL} AS appointment_status${namesOf({ staff: STAFF_OF, service: "t.service_id" })}`,
      search: `COALESCE(${clientSearchSql("c")}, '')`,
      name: STARTS_AT,
      sorts: { date: STARTS_AT },
      filters: {
        client: "t.client_id",
        staff: (value) => {
          const chosen = inClause("r.subject_id", value);
          return {
            sql: `t.source_id IN (SELECT h.owner_id FROM scheduling_allocation h
              JOIN scheduling_resource r ON r.id = h.resource_id WHERE ${chosen.sql})`,
            params: chosen.params,
          };
        },
        status: (value) => inClause(STATUS_SQL, value),
        // The day is asked of the tables that keep it: they are indexed by it.
        date: (value) => {
          const { from = null, to = null } = value as {
            from?: string | null;
            to?: string | null;
          };
          const range = allOf([
            {
              sql: from === null ? "" : "starts_at >= ?",
              params: from === null ? [] : [from],
            },
            {
              sql: to === null ? "" : "starts_at < ?",
              params: to === null ? [] : [addDays(to, 1)],
            },
          ]);
          return {
            sql: `t.source_id IN (SELECT id FROM scheduling_appointment WHERE deleted_at IS NULL AND ${range.sql}
              UNION ALL SELECT id FROM scheduling_session WHERE deleted_at IS NULL AND ${range.sql})`,
            params: [...range.params, ...range.params],
          };
        },
      },
      write: refuse,
    }),
    remove: refuse,
    restore: refuse,
  };
};

const resourceRecord = ({
  data,
  services: { scheduling },
}: PracticeWorld): RecordService => {
  const { calendar, resources } = scheduling;
  const allDay = (): WorkingCalendar =>
    calendar.list().find(({ name }) => name === ALL_DAY_CALENDAR) ??
    calendar.save({
      name: ALL_DAY_CALENDAR,
      hours: NIGHT_AND_DAY,
      forResources: true,
      observeHolidays: false,
    });
  const view = tableView(data, {
    table: SCHEDULING_TABLES.resource,
    where: `t.kind IN (${kindList})`,
    select: `t.name AS name, t.kind AS resource_kind,
      COALESCE(json_extract(t.attributes, '$.capacity'), 1) AS capacity,
      t.calendar_id IS NOT NULL AS all_day, t.status = 'in_service' AS in_service`,
    booleans: ["all_day", "in_service"],
    search: "practice_fold(t.name)",
    filters: { kind: "t.kind" },
  });
  return {
    ...view,
    save: ({ id: resourceId, version, values }, previous) => {
      const row = { ...previous, ...values };
      if (
        resources
          .list()
          .some(
            ({ id: other, name }) =>
              other !== resourceId &&
              name.toLocaleLowerCase("tr") ===
                (row["name"] as string).toLocaleLowerCase("tr")
          )
      )
        throw practiceError(
          "CONFLICT",
          "Bu ad kullanılıyor; başka bir ad yazın.",
          "name"
        );
      return resources.save({
        ...(resourceId === null
          ? {}
          : { id: resourceId, version: version as number }),
        kind: row["resource_kind"] as string,
        name: row["name"] as string,
        status: row["in_service"] === false ? "broken" : "in_service",
        attributes: { capacity: row["capacity"] },
        calendarId: row["all_day"] === true ? allDay().id : null,
      }).id;
    },
    remove: ({ id: resourceId, version }) => {
      if (
        data.db
          .prepare(
            "SELECT 1 FROM scheduling_allocation WHERE resource_id = ? LIMIT 1"
          )
          .get(resourceId) !== undefined
      )
        throw practiceError(
          "BLOCKED",
          "Randevusu olan oda ya da cihaz silinmez; “Kullanımda” işaretini kaldırın."
        );
      resources.remove(resourceId, version);
    },
  };
};

const waitlistRecord = (world: PracticeWorld): RecordService =>
  tableRecord(world.data, {
    table: PRACTICE_TABLE.waitlist,
    joins: "JOIN practice_client c ON c.id = t.client_id",
    select: `t.client_id AS client, ${PHONE} AS phone, t.service_id AS service, t.staff_id AS staff,
      t.wanted_from AS wanted_from, t.wanted_to AS wanted_to, t.note AS note,
      json_extract(t.preference_json, '$.after') AS after,
      json_extract(t.preference_json, '$.before') AS before,
      t.preference_json AS preference_json, t.status AS waitlist_status,
      t.appointment_id AS appointment${namesOf({ client: "t.client_id", staff: "t.staff_id", service: "t.service_id" })}`,
    read: (row) => ({
      weekdays: preferenceOf(row).weekdays.map((weekday) => ({ day: weekday })),
    }),
    search: clientSearchSql("c"),
    name: "t.created_at",
    sorts: { wanted_from: "COALESCE(t.wanted_from, '')" },
    filters: { status: "t.status", client: "t.client_id", staff: "t.staff_id" },
    write: ({ value, previous }) => {
      needFile(world, value("client") as string);
      const from = value("wanted_from") as string | null;
      const to = value("wanted_to") as string | null;
      if (from !== null && to !== null && to < from)
        throw practiceError(
          "INVALID",
          "Bitiş başlangıçtan önce olamaz.",
          "wanted_to"
        );
      const after = value("after") as string | null;
      const before = value("before") as string | null;
      if (after !== null && before !== null && before <= after)
        throw practiceError(
          "INVALID",
          "Bitiş saati başlangıçtan sonra olmalı.",
          "before"
        );
      return {
        client_id: value("client"),
        service_id: value("service"),
        staff_id: value("staff"),
        wanted_from: from,
        wanted_to: to,
        note: value("note") ?? "",
        preference_json: {
          weekdays: [
            ...new Set(
              ((value("weekdays") ?? []) as readonly { day: string }[]).map(
                ({ day: weekday }) => weekday
              )
            ),
          ],
          after,
          before,
        },
        ...(previous === null ? { status: "open" } : {}),
      };
    },
  });

type Preference = {
  readonly weekdays: readonly string[];
  readonly after: string | null;
  readonly before: string | null;
};
const preferenceOf = (row: Readonly<Record<string, unknown>>): Preference => ({
  weekdays: [],
  after: null,
  before: null,
  ...(JSON.parse(row["preference_json"] as string) as Partial<Preference>),
});

/** `calendar`: the hours that are given, and to whom. */
const calendarModule = (
  world: PracticeWorld,
  {
    calendar,
    cancelWork,
    plans,
    rights,
  }: {
    readonly calendar: PracticeCalendar;
    readonly cancelWork: CancelWork;
    readonly plans: PracticePlans;
    readonly rights: PracticeRights;
  }
): OperationTable => {
  const {
    bridge,
    clock,
    data,
    hooks,
    operations,
    program,
    services,
    settings,
  } = world;
  const { plan, scheduling } = services;
  const waiting = createStore(data, PRACTICE_TABLE.waitlist);
  const all = <Row>(sql: string, ...params: (string | number)[]): Row[] =>
    data.db.prepare(sql).all(...params) as Row[];

  const company = (): WorkingCalendar => companyCalendar(scheduling);
  data.transaction(company);

  // --- Reads ---------------------------------------------------------------------------------
  type Line = {
    readonly id: string;
    readonly startsAt: string;
    readonly endsAt: string;
    readonly client: string | null;
    readonly group: string | null;
    readonly who: string;
    readonly service: string;
    readonly serviceName: string;
    readonly kind: string;
    readonly status: string;
    readonly staff: string | null;
    readonly note: string | null;
  };
  /** Appointments with a condition over the tables that keep the time (`x`), in their order. */
  const lines = (
    where: string,
    params: readonly (string | number)[],
    {
      of = "1 = 1",
      ofParams = [],
      order = "ASC",
      limit = 100_000,
    }: {
      readonly of?: string;
      readonly ofParams?: readonly (string | number)[];
      readonly order?: "ASC" | "DESC";
      readonly limit?: number;
    } = {}
  ): Line[] =>
    all<Line>(
      `WITH x (type, id) AS (
         SELECT '${APPOINTMENT_TYPE}', x.id FROM scheduling_appointment x
           WHERE x.deleted_at IS NULL AND ${where}
         UNION ALL SELECT '${SESSION_TYPE}', x.id FROM scheduling_session x
           WHERE x.deleted_at IS NULL AND ${where.replaceAll("x.ends_at", sessionEnd("x"))})
       SELECT t.id AS id, ${STARTS_AT} AS startsAt, ${ENDS_AT} AS endsAt,
         t.client_id AS client, t.group_id AS "group", ${WHO} AS who,
         t.service_id AS service, p.name AS serviceName, t.kind AS kind, ${STATUS_SQL} AS status,
         ${STAFF_OF} AS staff, COALESCE(s.note, n.note) AS note
       -- CROSS JOIN: the days asked are read first, by their index, never all the years.
       FROM x CROSS JOIN practice_appointment t ON t.source_type = x.type AND t.source_id = x.id
         AND t.deleted_at IS NULL
       ${VISIT_JOINS}
       LEFT JOIN practice_client c ON c.id = t.client_id
       LEFT JOIN practice_client_group g ON g.id = t.group_id
       JOIN product_product p ON p.id = t.service_id
       WHERE ${of} ORDER BY 2 ${order}, t.id LIMIT ?`,
      ...params,
      ...params,
      ...ofParams,
      limit
    );
  const between = (from: string, to: string): Line[] =>
    lines("x.starts_at >= ? AND x.starts_at < ?", [from, addDays(to, 1)]);
  /** Of one file, alone or with its group; the file's own rows are few. */
  const ofClient = (
    clientId: string,
    condition: string,
    params: readonly (string | number)[],
    order: "ASC" | "DESC",
    limit: number
  ): Line[] =>
    lines(
      `x.id IN (SELECT source_id FROM practice_appointment WHERE deleted_at IS NULL
          AND (client_id = ? OR group_id IN (SELECT group_id FROM practice_client_group_member
            WHERE client_id = ? AND deleted_at IS NULL)))
        AND ${condition}`,
      [clientId, clientId, ...params],
      { order, limit }
    );
  /** How many hours of a service a file was given in a month and has not used yet. */
  const promisedIn = (
    clientId: string,
    service: string,
    month: string
  ): number =>
    ofClient(
      clientId,
      "x.status IN ('booked','planned','arrived') AND substr(x.starts_at, 1, 7) = ?",
      [month],
      "ASC",
      100
    ).filter((line) => line.service === service).length;
  const nameOfStaff = (staffId: string | null): string | null =>
    staffNameOf(world, staffId);
  const labelOf = (status: string): string =>
    (
      APPOINTMENT_STATUSES.find(({ value }) => value === status) as {
        label: string;
      }
    ).label;

  /** The stretches of the day a column does not work in, inside the practice's hours. */
  const awayOf = (resource: string, from: string, to: string) => {
    const open = new Map(
      scheduling.availability
        .openHours({ resourceId: resource, from, to })
        .map(({ date, hours }) => [date, hours])
    );
    return scheduling.calendar.days({ from, to }).flatMap(({ date, hours }) =>
      hours.flatMap(({ start, end }) => {
        const gaps: { startsAt: string; endsAt: string }[] = [];
        let at = start;
        for (const own of (open.get(date) as typeof hours).filter(
          (each) => each.end > start && each.start < end
        )) {
          if (own.start > at)
            gaps.push({
              startsAt: `${date}T${at}`,
              endsAt: `${date}T${own.start}`,
            });
          at = own.end;
        }
        if (at < end)
          gaps.push({ startsAt: `${date}T${at}`, endsAt: `${date}T${end}` });
        return gaps.map((gap) => ({ resource, ...gap }));
      })
    );
  };

  /** The hours of the same person and the same work that are given after one. */
  const after = ({ client, service, startsAt }: Visit): readonly string[] =>
    client === null
      ? []
      : (
          data.db
            .prepare(
              `SELECT t.id FROM practice_appointment t
               JOIN scheduling_appointment s ON s.id = t.source_id AND s.status = 'booked'
               WHERE t.client_id = ? AND t.service_id = ? AND t.deleted_at IS NULL
                 AND s.starts_at > ? ORDER BY s.starts_at, t.id`
            )
            .all(client, service, startsAt) as { id: string }[]
        ).map((row) => row.id);
  const detail = (appointmentId: string) => {
    const found = calendar.visit(appointmentId);
    const held = found.resources.map(({ resourceId }) =>
      scheduling.resources.get(resourceId)
    );
    const marks = new Map(
      found.isGroup
        ? scheduling.attendance
            .list(found.sourceId)
            .map(({ contactId, status }) => [contactId, status])
        : []
    );
    const file = found.client === null ? null : needFile(world, found.client);
    return {
      ...found,
      /** How many hours of the same work are given after this one. */
      after: after(found).length,
      // Nobody has failed to come to an hour that is still ahead.
      isStarted: found.startsAt <= calendar.nowWall(),
      statusLabel: labelOf(found.status),
      who:
        found.client !== null
          ? fileNameOf(world, found.client)
          : (
              data.db
                .prepare("SELECT name FROM practice_client_group WHERE id = ?")
                .get(found.group) as { name: string }
            ).name,
      fileNo: file?.file_no ?? null,
      serviceName: (
        data.db
          .prepare("SELECT name FROM product_product WHERE id = ?")
          .get(found.service) as { name: string }
      ).name,
      holds: held.map(({ id: resourceId, kind, name, subjectId }) => ({
        id: resourceId,
        kind,
        name,
        staff: kind === "person" ? subjectId : null,
      })),
      members:
        found.group === null
          ? []
          : calendar.membersOf(found.group).map(({ client, contact }) => ({
              client,
              name: fileNameOf(world, client),
              mark: marks.get(contact) ?? "enrolled",
            })),
    };
  };

  // --- What the calendar gives the others ------------------------------------------------------
  hooks.timeline.push({
    kind: "appointment",
    get label() {
      return program.term("appointment");
    },
    // The time a person came at is a wall time; the history is read by it.
    find: (clientId, { before, limit }) =>
      ofClient(
        clientId,
        "x.starts_at < ?",
        [wallOf(before)],
        "DESC",
        limit
      ).map((line) => ({
        kind: "appointment",
        id: line.id,
        at: new Date(
          zonedTimeToInstant(
            line.startsAt.slice(0, 10),
            line.startsAt.slice(11)
          )
        ).toISOString(),
        title: line.serviceName,
        detail: labelOf(line.status),
      })),
  });
  hooks.clientSummary.push((clientId) => {
    const coming = ofClient(
      clientId,
      "x.status IN ('booked','planned','arrived') AND x.starts_at >= ?",
      [clock.today()],
      "ASC",
      5
    );
    return {
      appointments: coming.map((line) => ({
        ...line,
        staffName: nameOfStaff(line.staff),
      })),
      noShows: (
        data.db
          .prepare(
            `SELECT COUNT(*) AS count FROM practice_appointment t
             JOIN scheduling_appointment s ON s.id = t.source_id AND s.status = 'no_show'
             WHERE t.client_id = ? AND t.deleted_at IS NULL`
          )
          .get(clientId) as { count: number }
      ).count,
    };
  });
  /** What a person of the staff has promised from a day on. */
  const promisedBy = (staffId: string, from: string): Line[] => {
    const column = plan.ofPerson(staffId) as { id: string };
    return lines(
      `x.status IN ('booked','planned') AND x.starts_at >= ? AND x.id IN
        (SELECT owner_id FROM scheduling_allocation WHERE resource_id = ?)`,
      [from, column.id]
    );
  };
  hooks.staffWork.push({
    preview: (staffId, leftOn) => [
      {
        key: "appointments",
        label: `Gelecek ${program.term("appointment.plural").toLocaleLowerCase("tr")}`,
        count: promisedBy(staffId, leftOn).length,
      },
    ],
    handover: (staffId, targets, targetOf, leftOn) => {
      const going = plan.ofPerson(staffId)?.id;
      promisedBy(staffId, leftOn).forEach((line, index) => {
        const target =
          targetOf.get(line.client ?? "") ??
          (targets[index % targets.length] as string);
        const found = calendar.visit(line.id);
        calendar.move(line.id, {
          startsAt: found.startsAt,
          staff: target,
          resources: found.resources
            .map(({ resourceId }) => resourceId as string)
            .filter(
              (resourceId) =>
                resourceId !== going &&
                resourceId !== calendar.resourceOf(target)
            ),
          // Two hours that meet are the new person's to sort out; none is lost.
          override: `${program.term("staff")} ayrıldı; işleri devredildi.`,
        });
      });
    },
  });
  hooks.dossier.push((clientId) => [
    {
      name: program.term("appointment.plural"),
      columns: [
        { header: "Tarih", kind: "datetime" },
        { header: program.term("service"), width: 30 },
        { header: program.term("staff"), width: 24 },
        { header: "Durum" },
      ],
      rows: ofClient(clientId, "1 = 1", [], "ASC", 10_000).map((line) => [
        new Date(`${line.startsAt}:00Z`),
        line.serviceName,
        nameOfStaff(line.staff),
        labelOf(line.status),
      ]),
    },
  ]);
  hooks.disposalGroups.push(({ contacts, files }) => {
    const idsOf = (sql: string, ids: readonly string[]): string[] =>
      all<{ id: string }>(sql, JSON.stringify(ids)).map((row) => row.id);
    return [
      {
        table: SCHEDULING_TABLES.appointment,
        ids: idsOf(
          `SELECT id FROM scheduling_appointment WHERE subject_type = '${PRACTICE_RECORD_TYPES.client}'
            AND subject_id IN (SELECT value FROM json_each(?))`,
          files
        ),
        action: "delete",
      },
      {
        table: SCHEDULING_TABLES.attendance,
        ids: idsOf(
          "SELECT id FROM scheduling_attendance WHERE contact_id IN (SELECT value FROM json_each(?))",
          contacts
        ),
        action: "delete",
      },
    ];
  });

  /** The requests an hour that came free would suit, the oldest first. */
  const suitable = (
    startsAt: string,
    staff: string | null,
    service: string | null
  ) =>
    waiting
      .list({
        where: "status IN ('open','offered')",
        params: [],
        orderBy: "created_at, id",
      })
      .filter((row) => {
        const on = startsAt.slice(0, 10);
        const time = startsAt.slice(11);
        const { weekdays, after, before } = preferenceOf(row);
        return (
          (service === null || row["service_id"] === service) &&
          (staff === null ||
            row["staff_id"] === null ||
            row["staff_id"] === staff) &&
          ((row["wanted_from"] as string | null) ?? on) <= on &&
          ((row["wanted_to"] as string | null) ?? on) >= on &&
          (weekdays.length === 0 ||
            weekdays.includes(String(getIsoWeekday(on)))) &&
          (after === null || time >= after) &&
          (before === null || time < before)
        );
      })
      .map((row) => ({
        id: row["id"] as string,
        client: row["client_id"] as string,
        name: fileNameOf(world, row["client_id"] as string),
        note: row["note"] as string,
        status: row["status"] as string,
      }));

  /** Books what it can and tells why the others were left; nothing is written half. */
  const attempt = (
    startsAt: string,
    write: () => string
  ): { startsAt: string; id: string | null; message: string } => {
    try {
      return { startsAt, id: data.transaction(write), message: "" };
    } catch (error) {
      const { code, message } = error as EngineError;
      if (code !== "CONFLICT") throw error;
      return { startsAt, id: null, message };
    }
  };

  const isUnheld = ({ appointment, resources, staff }: Booking): boolean =>
    appointment == null && staff == null && (resources ?? []).length === 0;
  /** "Fark etmez" with an hour written by hand: whoever is free then, their usual one first. */
  const bookAnyone = (booking: Booking): string => {
    const usual =
      booking.client == null
        ? null
        : (
            data.db
              .prepare(
                "SELECT primary_staff_id AS id FROM practice_client WHERE id = ?"
              )
              .get(needFile(world, booking.client).id) as { id: string | null }
          ).id;
    const people = services.employee.staff
      .list({ status: "active" })
      .rows.map((each) => each.id as string)
      .sort((a, b) => Number(b === usual) - Number(a === usual));
    const who = program.term("staff").toLocaleLowerCase("tr");
    if (people.length === 0)
      throw practiceError(
        "INVALID",
        `Randevuyu kim yapacak? Önce bir ${who} ekleyin.`,
        "staff"
      );
    const refusals: EngineError[] = [];
    for (const staff of people)
      try {
        return data.transaction(() => calendar.book({ ...booking, staff }));
      } catch (error) {
        const refusal = error as EngineError;
        if (refusal.code !== "CONFLICT") throw error;
        refusals.push(refusal);
      }
    // One person's reason can be written past; of several, one is chosen first.
    if (people.length === 1) throw refusals[0] as EngineError;
    throw practiceError(
      "INVALID",
      `Bu saatte boş ${who} yok; başka bir saat ya da ${who} seçin.`,
      "staff"
    );
  };

  /** Whether a client's money may be waiting for another hour of theirs. */
  const hasAnother = (client: string, but: string): boolean =>
    data.db
      .prepare(
        `SELECT 1 FROM practice_appointment t
         JOIN scheduling_appointment s ON s.id = t.source_id
         WHERE t.client_id = ? AND t.id <> ? AND t.deleted_at IS NULL
           AND s.status = 'booked' AND s.starts_at >= ? LIMIT 1`
      )
      .get(client, but, clock.today()) !== undefined;

  /** What stands so was charged: a stay's nights, and an hour nobody came to when that has a fee. */
  const isOwed = ({ kind, status }: Visit): boolean =>
    (kind === "overnight" && status === "done") ||
    (status === "no_show" && settings.read("calendar.noShowFee") !== 0);

  hooks.events.on("practice.client.deceased", ({ clientId }) => {
    for (const { id, status } of calendar.ahead(clientId))
      if (status === "planned" || status === "confirmed")
        calendar.cancel(id, { reason: DECEASED, by: "practice" });
  });
  hooks.events.on("practice.client.living", ({ clientId }) => {
    for (const { cancelReason, id, status } of calendar.ahead(clientId))
      if (status === "cancelled" && cancelReason === DECEASED)
        try {
          data.transaction(() => {
            calendar.restore(id);
          });
        } catch (refusal) {
          // Its hour was given to somebody else since.
          if (!isServiceError(refusal)) throw refusal;
        }
  });

  return {
    ...bridge(APPOINTMENT, appointmentRecord(world)),
    ...bridge(RESOURCE, resourceRecord(world)),
    ...bridge(WAITLIST, waitlistRecord(world)),
    ...operationTable(operations, "calendar", {
      "calendar.board": operation({
        input: z
          .object({
            from: day,
            to: day,
            axis: z.enum(["staff", "place"]).default("staff"),
          })
          .refine(
            ({ from, to }) => from <= to && addDays(from, MAX_BOARD_DAYS) > to,
            { message: "En çok altı hafta gösterilir.", path: ["to"] }
          ),
        run: ({ from, to, axis }) => {
          const board = scheduling.plan.board({ from, to });
          const oldest = addDays(from, -MAX_STAY_DAYS);
          const rows = new Map(
            // A stay that began before the first day still fills its cage.
            lines("x.starts_at >= ? AND x.starts_at < ? AND x.ends_at > ?", [
              oldest,
              addDays(to, 1),
              from,
            ]).map((line) => [line.id, line])
          );
          const holdings = all<{
            appointment: string;
            resource: string;
          }>(
            `SELECT t.id AS appointment, h.resource_id AS resource
             FROM scheduling_allocation h JOIN practice_appointment t
               ON t.source_type = h.owner_type AND t.source_id = h.owner_id AND t.deleted_at IS NULL
             WHERE h.starts_at >= ? AND h.starts_at < ? AND h.ends_at > ?`,
            oldest,
            addDays(to, 1),
            from
          );
          const used = new Set(holdings.map(({ resource }) => resource));
          const columns = board.resources.filter(
            ({ id: column, kind, status }) =>
              (kind === "person") === (axis === "staff") &&
              (status === "in_service" || used.has(column))
          );
          const shown = new Set<string>(columns.map((column) => column.id));
          const days = scheduling.calendar.days({ from, to });
          const hours = days.flatMap((each) => each.hours);
          return {
            columns: columns.map(({ id: column, name, kind, subjectId }) => ({
              id: column,
              name,
              kind,
              staff: kind === "person" ? subjectId : null,
            })),
            blocks: [
              ...holdings,
              // Who did not come holds nothing any more, and is still seen where they were awaited.
              ...[...rows.values()]
                .filter(({ status }) => status === "no_show")
                .flatMap((line) =>
                  calendar.visit(line.id).resources.map(({ resourceId }) => ({
                    appointment: line.id,
                    resource: resourceId as string,
                  }))
                ),
            ].flatMap(({ appointment, resource }) => {
              const line = rows.get(appointment);
              return line === undefined || !shown.has(resource)
                ? []
                : [{ ...line, resource }];
            }),
            away: columns.flatMap(({ id: column }) => awayOf(column, from, to)),
            slotMinutes: settings.read("calendar.slotMinutes") as number,
            opensAt: hours.map(({ start }) => start).sort()[0] ?? null,
            closesAt:
              hours
                .map(({ end }) => end)
                .sort()
                .at(-1) ?? null,
            closed: days
              .filter((each) => each.hours.length === 0)
              .map(({ date }) => date),
          };
        },
      }),
      "calendar.day": operation({
        input: z.object({ from: day, to: day.optional() }),
        run: ({ from, to = from }) => ({
          rows: between(from, to).map((line) => ({
            ...line,
            staffName: nameOfStaff(line.staff),
          })),
        }),
      }),
      "calendar.open": operation({
        input: z.object({ appointment: id }),
        run: ({ appointment }) => detail(appointment),
      }),
      /** What Randevu ver opens with: the file's last one, else what is given most often lately. */
      "calendar.usualService": operation({
        input: z.object({
          client: optionalId,
          kind: z.enum(["overnight", "visit"]).default("visit"),
        }),
        run: ({ client, kind }) => {
          // A night in a cage is not what somebody comes to be seen for, nor the other way round.
          const same = kind === "overnight" ? "=" : "<>";
          const usual = (sql: string, ...params: string[]) =>
            all<{ id: string; name: string }>(
              `SELECT p.id AS id, p.name AS name FROM (${sql}) a
               JOIN product_product p ON p.id = a.service_id AND p.deleted_at IS NULL LIMIT 1`,
              ...params
            )[0];
          return {
            service:
              (client == null
                ? undefined
                : usual(
                    `SELECT service_id FROM practice_appointment
                     WHERE client_id = ? AND kind ${same} 'overnight' AND deleted_at IS NULL
                     ORDER BY id DESC LIMIT 1`,
                    client
                  )) ??
              usual(
                `SELECT service_id, COUNT(*) AS times FROM (SELECT service_id FROM practice_appointment
                   WHERE kind ${same} 'overnight' AND deleted_at IS NULL ORDER BY id DESC LIMIT 200)
                 GROUP BY service_id ORDER BY times DESC, service_id`
              ) ??
              null,
          };
        },
      }),
      "calendar.slots.suggest": operation({
        input: z.object({
          service: id,
          from: day,
          to: day,
          client: optionalId,
          minutes,
          kinds: z
            .array(z.enum(RESOURCE_KINDS.map(({ value }) => value)))
            .max(3)
            .optional(),
          limit: z.number().int().min(1).max(50).optional(),
          appointment: optionalId,
          ...holds,
        }),
        run: (question) => ({
          slots: calendar.suggest(question).map((slot) => ({
            startsAt: slot.startsAt,
            endsAt: slot.endsAt,
            preferred: slot.preferred,
            holds: slot.steps.flatMap(({ resources }) =>
              resources.map(({ resourceId }) => {
                const { kind, name, subjectId } =
                  scheduling.resources.get(resourceId);
                return {
                  id: resourceId,
                  name,
                  staff: kind === "person" ? subjectId : null,
                };
              })
            ),
          })),
        }),
      }),
      "calendar.book": operation({
        input: z.object({
          appointment: optionalId,
          client: optionalId,
          group: optionalId,
          service: id,
          planItem: optionalId,
          startsAt: wallTime,
          endsAt: wallTime.nullable().optional(),
          minutes,
          kind: z.enum(["normal", "home_visit", "overnight"]).optional(),
          address: z.string().max(300).optional(),
          note: z.string().max(1000).optional(),
          waitlist: optionalId,
          followup: optionalId,
          /** What of a plan was agreed to on the spot: the answer and the hour are one write. */
          accepts: z
            .object({ plan: id, items: z.array(id).min(1).max(500) })
            .nullable()
            .optional(),
          override,
          ...holds,
        }),
        undo: "Randevu yazıldı",
        run: ({ accepts, ...booking }) => {
          if (accepts != null)
            plans.decide(
              accepts.plan,
              accepts.items.map((item) => ({ item, decision: "accepted" }))
            );
          return {
            id: isUnheld(booking)
              ? bookAnyone(booking)
              : calendar.book(booking),
          };
        },
      }),
      /** Repeats an appointment by a rule, or gives a plan's items an hour each. */
      "calendar.bookSeries": operation({
        input: z
          .object({
            client: optionalId,
            group: optionalId,
            service: optionalId,
            /** Items of an accepted plan, one appointment each, in their order. */
            planItems: z.array(id).max(60).optional(),
            from: day,
            time: timeOfDay,
            weekdays: z
              .array(z.number().int().min(1).max(7))
              .max(7)
              .default([]),
            /** Every how many weeks. */
            interval: z.number().int().min(1).max(12).default(1),
            count: z.number().int().min(1).max(120).optional(),
            until: day.optional(),
            /** No more in a month than the file still has a right to, those already given counted. */
            withinRights: z.boolean().default(false),
            minutes,
            note: z.string().max(1000).optional(),
            ...holds,
          })
          .refine(
            ({ count, planItems, until }) =>
              count !== undefined ||
              until !== undefined ||
              planItems !== undefined,
            { message: "Kaç randevu olacağını yazın.", path: ["count"] }
          )
          .refine(
            ({ client, withinRights }) => !withinRights || client != null,
            {
              message: "Dosyayı seçin.",
              path: ["client"],
            }
          ),
        undo: "Randevular yazıldı",
        run: ({
          planItems,
          from,
          time,
          weekdays,
          interval,
          count = planItems?.length ?? 120,
          until,
          withinRights,
          service,
          ...booking
        }) => {
          const last = until ?? addMonths(from, 36);
          const days = occurrencesBetween(
            {
              schema: 1,
              frequency: "weekly",
              interval,
              start: from,
              time,
              ...(weekdays.length === 0
                ? {}
                : { weekdays: weekdays as (1 | 2 | 3 | 4 | 5 | 6 | 7)[] }),
              end: { count },
            },
            from,
            last
          );
          const results = days.flatMap(({ date }, index) => {
            const planItem = planItems?.[index];
            const chosen =
              planItem === undefined
                ? service
                : (
                    data.db
                      .prepare(
                        "SELECT service_id AS id FROM practice_plan_item WHERE id = ?"
                      )
                      .get(planItem) as { id: string } | undefined
                  )?.id;
            if (typeof chosen !== "string")
              throw practiceError("INVALID", "Hizmet seçin.", "service");
            const client = booking.client as string;
            if (
              withinRights &&
              rights.left(client, chosen, date) <=
                promisedIn(client, chosen, date.slice(0, 7))
            )
              return [];
            const startsAt = `${date}T${time}`;
            return [
              attempt(startsAt, () =>
                calendar.book({
                  ...booking,
                  service: chosen,
                  planItem: planItem ?? null,
                  startsAt,
                })
              ),
            ];
          });
          return {
            booked: results.filter((result) => result.id !== null),
            clashes: results.filter((result) => result.id === null),
          };
        },
      }),
      /** One service for many files, each at the next free hour (a school's screening). */
      "calendar.bookBatch": operation({
        input: z.object({
          clients: z.array(id).min(1, "Dosya seçin.").max(300),
          service: id,
          from: day,
          to: day,
          minutes,
          ...holds,
        }),
        undo: "Randevular yazıldı",
        run: ({ clients, ...question }) => {
          const booked: { id: string; client: string; startsAt: string }[] = [];
          const left: string[] = [];
          for (const client of clients) {
            const [slot] = calendar.suggest({ ...question, client, limit: 1 });
            if (slot === undefined) {
              left.push(client);
              continue;
            }
            const [first] = (slot.steps[0] as (typeof slot.steps)[number])
              .resources;
            const { subjectId } = scheduling.resources.get(
              (first as { resourceId: string }).resourceId
            );
            booked.push({
              id: calendar.book({
                client,
                service: question.service,
                minutes: question.minutes,
                staff: subjectId,
                resources: question.resources,
                startsAt: slot.startsAt,
              }),
              client,
              startsAt: slot.startsAt,
            });
          }
          return { booked, left };
        },
      }),
      "calendar.move": operation({
        input: z.object({
          appointment: id,
          startsAt: wallTime,
          endsAt: wallTime.nullable().optional(),
          override,
          ...holds,
        }),
        undo: "Randevu taşındı",
        run: ({ appointment, ...to }) => {
          calendar.move(appointment, to);
          return { id: appointment };
        },
      }),
      "calendar.confirm": operation({
        input: z.object({ appointment: id }),
        undo: "Randevu onaylandı",
        run: ({ appointment }) => {
          calendar.confirm(appointment);
          return { id: appointment };
        },
      }),
      "calendar.arrive": operation({
        input: z.object({ appointment: id, client: optionalId }),
        write: true,
        run: ({ appointment, client }) =>
          undoable(
            operations,
            "Geldi",
            // Whoever of a group was marked absent no longer owes it.
            calendar.visit(appointment).isGroup &&
              settings.read("calendar.noShowFee") !== 0,
            () => {
              calendar.arrive(appointment, client);
              return { id: appointment };
            }
          ),
      }),
      "calendar.finish": operation({
        input: z.object({ appointment: id }),
        undo: "Yapıldı",
        run: ({ appointment }) => {
          calendar.finish(appointment);
          return { id: appointment };
        },
      }),
      "calendar.leave": operation({
        input: z.object({
          appointment: id,
          nights: z.number().int().min(1).max(MAX_STAY_DAYS),
        }),
        // Its nights are owed from now on; “calendar.reopen” takes them back.
        write: true,
        run: ({ appointment, nights }) => {
          calendar.leave(appointment, nights);
          return { id: appointment };
        },
      }),
      "calendar.noShow": operation({
        input: z.object({
          appointment: id,
          client: optionalId,
          reason: z.string().trim().max(120).default(""),
        }),
        write: true,
        run: ({ appointment, client, reason }) =>
          undoable(
            operations,
            "Gelmedi",
            settings.read("calendar.noShowFee") !== 0,
            () => {
              calendar.noShow(appointment, client, reason);
              return { id: appointment };
            }
          ),
      }),
      "calendar.reopen": operation({
        input: z.object({ appointment: id }),
        write: true,
        run: ({ appointment }) =>
          undoable(
            operations,
            "Durum geri alındı",
            isOwed(calendar.visit(appointment)),
            () => {
              calendar.reopen(appointment);
              return { id: appointment };
            }
          ),
      }),
      "calendar.cancel": operation({
        input: z.object({
          appointment: id,
          by: z.enum(["client", "practice"]),
          /** The hours of the same work after it are given up too. */
          isRest: z.boolean().default(false),
          ...cancelling,
        }),
        write: true,
        run: ({ appointment, by, isRest, ...said }) => {
          const found = calendar.visit(appointment);
          const rest = isRest ? after(found) : [];
          const work = () => {
            for (const next of rest)
              calendar.cancel(next, { reason: said.reason, by });
            return calendar.cancel(appointment, { reason: said.reason, by });
          };
          const cancelClass = undoable(
            operations,
            rest.length === 0
              ? "Randevu iptal edildi"
              : "Randevular iptal edildi",
            said.money === "give_back" ||
              (by === "client" &&
                settings.read("calendar.lateCancelFee") !== 0),
            () =>
              found.client === null || hasAnother(found.client, appointment)
                ? work()
                : cancelWork(
                    needFile(world, found.client).account_id,
                    said,
                    work,
                    // A deposit waited for this hour.
                    true
                  )
          );
          const line = detail(appointment);
          const staff = line.holds.find((held) => held.staff !== null)?.staff;
          const isActive =
            staff != null &&
            services.employee.staff.get(staff as never)?.status === "active";
          const today = clock.today();
          return {
            cancelClass,
            /** Hours the missed appointment could be made up in. */
            makeup: calendar
              .suggest({
                service: found.service,
                client: found.client,
                staff: isActive ? staff : null,
                from: today,
                to: addDays(today, MAKEUP_DAYS),
                limit: 5,
              })
              .map(({ startsAt, endsAt }) => ({ startsAt, endsAt })),
            /** Who waits for the hour that came free. */
            waiting: suitable(found.startsAt, staff ?? null, found.service),
          };
        },
      }),
      /** An hour that was never meant to be: it is gone, not cancelled. */
      "calendar.remove": operation({
        input: z.object({ appointment: id }),
        write: true,
        run: ({ appointment }) => {
          const found = calendar.visit(appointment);
          return undoable(
            operations,
            "Randevu silindi",
            isOwed(found) ||
              (found.cancelClass === "late" &&
                settings.read("calendar.lateCancelFee") !== 0),
            () => {
              calendar.remove(appointment);
              return { id: appointment };
            }
          );
        },
      }),
      "calendar.restore": operation({
        input: z.object({ appointment: id }),
        write: true,
        run: ({ appointment }) => {
          calendar.restore(appointment);
          return { id: appointment };
        },
      }),
      "calendar.waitlist.candidates": operation({
        input: z.object({
          startsAt: wallTime,
          staff: optionalId,
          service: optionalId,
        }),
        run: ({ startsAt, staff = null, service = null }) => ({
          rows: suitable(startsAt, staff, service),
        }),
      }),
      "calendar.waitlist.offer": operation({
        input: z.object({ waitlist: id }),
        undo: "Saat önerildi",
        run: ({ waitlist }) => {
          const row = waiting.require(waitlist);
          if (row["status"] === "booked" || row["status"] === "closed")
            throw practiceError("WRONG_STATUS", "Bu istek kapanmış.");
          waiting.update(waitlist, row["version"] as number, {
            status: "offered",
          });
          return { id: waitlist };
        },
      }),
      "calendar.waitlist.close": operation({
        input: z.object({ waitlist: id }),
        undo: "İstek kapatıldı",
        run: ({ waitlist }) => {
          const row = waiting.require(waitlist);
          waiting.update(waitlist, row["version"] as number, {
            status: "closed",
          });
          return { id: waitlist };
        },
      }),
      "calendar.hours.get": operation({
        input: nothing,
        run: () => {
          const own = company();
          return {
            hours: Object.entries(own.hours).flatMap(([weekday, ranges]) =>
              ranges.map(({ start, end }) => ({ day: weekday, start, end }))
            ),
            closedDays: scheduling.calendar
              .exceptions(own.id)
              .filter(({ date }) => date >= clock.today())
              .map(({ id: exception, version, date, hours, name }) => ({
                id: exception,
                version,
                date,
                name,
                start: hours[0]?.start ?? null,
                end: hours[0]?.end ?? null,
              })),
          };
        },
      }),
      "calendar.hours.save": operation({
        input: z.object({
          hours: z
            .array(
              z
                .object({
                  day: z.enum(["1", "2", "3", "4", "5", "6", "7"]),
                  start: timeOfDay,
                  end: timeOfDay,
                })
                .refine(
                  ({ start, end }) => start < end,
                  "Bitiş başlangıçtan sonra olmalı."
                )
            )
            .min(1, "En az bir gün için saat yazın."),
        }),
        undo: "Çalışma saatleri kaydedildi",
        run: ({ hours }) => {
          const { id: own, version, name } = company();
          scheduling.calendar.save({
            id: own,
            version,
            name,
            observeHolidays: false,
            hours: Object.fromEntries(
              [...new Set(hours.map((row) => row.day))].map((weekday) => [
                weekday,
                hours
                  .filter((row) => row.day === weekday)
                  .map(({ start, end }) => ({ start, end })),
              ])
            ),
          });
          return { id: own };
        },
      }),
      "calendar.closedDays.save": operation({
        input: z.object({
          date: day,
          name: z.string().trim().min(1, "Nedenini yazın.").max(80),
          start: timeOfDay.nullable().default(null),
          end: timeOfDay.nullable().default(null),
        }),
        undo: "Kapalı gün yazıldı",
        run: ({ date, name, start, end }) => ({
          id: scheduling.calendar.saveException({
            calendarId: company().id,
            date,
            name,
            hours: start === null || end === null ? [] : [{ start, end }],
          }).id,
          appointments: between(date, date).filter(
            ({ status }) => status === "planned" || status === "confirmed"
          ).length,
        }),
      }),
      "calendar.closedDays.remove": operation({
        input: z.object({ id, version: z.number().int() }),
        undo: "Kapalı gün silindi",
        run: ({ id: exception, version }) => {
          scheduling.calendar.removeException(exception, version);
          return { id: exception };
        },
      }),
    }),
    ...operationTable(operations, "staff", {
      "staff.absence.list": operation({
        input: z.object({ staff: id }),
        run: ({ staff }) => {
          const column = plan.ofPerson(staff) as { id: string };
          return {
            rows: scheduling.availability
              .list({ resourceId: column.id, from: clock.today() })
              .filter((row) => row.date !== null && !row.available)
              .sort((a, b) =>
                (a.date as string).localeCompare(b.date as string)
              ),
          };
        },
      }),
      "staff.absence.add": operation({
        input: z.object({
          staff: id,
          from: day,
          to: day,
          start: timeOfDay.nullable().default(null),
          end: timeOfDay.nullable().default(null),
          note: z.string().max(200).nullable().default(null),
        }),
        undo: "İzin yazıldı",
        run: ({ staff, ...away }) => {
          calendar.resourceOf(staff);
          return {
            appointments: plan.markAbsent({ personId: staff, ...away }).affected
              .length,
          };
        },
      }),
      // Written again whole, so what the day held is looked at as a new one's is.
      "staff.absence.save": operation({
        input: z.object({
          staff: id,
          id,
          version: z.number().int(),
          date: day,
          start: timeOfDay.nullable(),
          end: timeOfDay.nullable(),
          note: z.string().max(200).nullable(),
        }),
        undo: "İzin değişti",
        run: ({ staff, id: row, version, date, ...away }) => {
          calendar.resourceOf(staff);
          scheduling.availability.remove(row, version);
          return {
            appointments: plan.markAbsent({
              personId: staff,
              from: date,
              to: date,
              ...away,
            }).affected.length,
          };
        },
      }),
      "staff.absence.remove": operation({
        input: z.object({ id, version: z.number().int() }),
        undo: "İzin silindi",
        run: ({ id: row, version }) => {
          scheduling.availability.remove(row, version);
          return { id: row };
        },
      }),
    }),
  };
};

export { calendarModule };
