import { calendarHoursOnSql } from "@handijitcom/domain-scheduling";
import { countedMovementSql, takesBackSql } from "@handijitcom/domain-treasury";
import type { ReportDefinition } from "@handijitcom/report";

import { daysOf, SOURCE_DAYS } from "./common";
import type { Term } from "./common";

/**
 * The days ?1 to ?2 of a column, an open end standing for all. Written as a plain range, for an
 * `OR` would have the whole table read instead of the days by their index.
 */
const within = (column: string): string =>
  `${column} >= COALESCE(?1, '') AND ${column} <= COALESCE(?2, '9999')`;

/** The same for an hour: the last day is still in to its end. */
const hoursWithin = (column: string): string =>
  `${column} >= COALESCE(?1, '') AND ${column} < COALESCE(date(?2, '+1 day'), '9999')`;

/**
 * Everyone who had an appointment in the days ?1 to ?2 and what came of it; each of a group for
 * themselves. The days are asked of the tables that keep them, by their index; the CROSS JOIN holds
 * that order, for the planner would rather walk every appointment there ever was.
 */
const VISITS = `SELECT substr(s.starts_at, 1, 10) AS date, s.resources AS resources,
    CASE s.status WHEN 'done' THEN 'came' WHEN 'arrived' THEN 'came' WHEN 'booked' THEN 'planned'
      WHEN 'cancelled' THEN CASE t.cancel_class WHEN 'late' THEN 'late' ELSE 'cancelled' END
      ELSE s.status END AS outcome
  FROM scheduling_appointment s
  CROSS JOIN practice_appointment t ON t.source_type = 'scheduling.appointment' AND t.source_id = s.id
    AND t.deleted_at IS NULL
  WHERE s.deleted_at IS NULL AND ${hoursWithin("s.starts_at")}
  UNION ALL
  SELECT substr(n.starts_at, 1, 10), n.resources,
    CASE WHEN n.status = 'cancelled' THEN CASE t.cancel_class WHEN 'late' THEN 'late' ELSE 'cancelled' END
      WHEN x.status IN ('absent', 'excused', 'sick') THEN 'no_show'
      WHEN n.status = 'done' OR x.status IN ('present', 'late') THEN 'came' ELSE 'planned' END
  FROM scheduling_session n
  CROSS JOIN practice_appointment t ON t.source_type = 'scheduling.session' AND t.source_id = n.id
    AND t.deleted_at IS NULL
  JOIN practice_client_group_member m ON m.group_id = t.group_id AND m.deleted_at IS NULL
    AND m.joined_on <= substr(n.starts_at, 1, 10)
    AND (m.left_on IS NULL OR m.left_on >= substr(n.starts_at, 1, 10))
  JOIN practice_client f ON f.id = m.client_id
  LEFT JOIN scheduling_attendance x ON x.session_id = n.id AND x.contact_id = f.contact_id
    AND x.deleted_at IS NULL
  WHERE n.deleted_at IS NULL AND ${hoursWithin("n.starts_at")}`;

/** What each day brought (R01). */
const daily = (term: Term): ReportDefinition => ({
  id: "daily",
  group: "dashboard",
  title: "Günlük özet",
  description:
    "Her günün randevuları, gelenler, gelmeyenler, yapılan işin tutarı ve tahsilat.",
  keywords: "gün özet randevu gelen tahsilat ciro",
  source: (values) => ({
    sql: `WITH visit AS (${VISITS}),
        part AS (
          SELECT date, 1 AS visits, outcome = 'came' AS came, outcome = 'no_show' AS missed,
            outcome IN ('cancelled', 'late') AS cancelled, 0 AS walked, 0 AS charged,
            0 AS collected FROM visit
          UNION ALL
          SELECT day, 0, 0, 0, 0, 1, 0, 0 FROM practice_reception
          WHERE deleted_at IS NULL AND appointment_id IS NULL
            AND ${within("day")}
          UNION ALL
          SELECT seen_on, 0, 0, 0, 0, 1, 0, 0 FROM practice_encounter
          WHERE deleted_at IS NULL AND appointment_id IS NULL AND reception_id IS NULL
            -- What was given up on a later day was seen on its own: a day gone by does not change.
            AND (status <> 'cancelled' OR cancelled_on > seen_on) AND ${within("seen_on")}
          UNION ALL
          SELECT changed_on, 0, 0, 0, 0, 0, total, 0 FROM practice_charge_day
          WHERE deleted_at IS NULL AND ${within("changed_on")}
          UNION ALL
          SELECT m.date, 0, 0, 0, 0, 0, 0, m.amount FROM treasury_movement m
          LEFT JOIN treasury_movement o ON o.id = ${takesBackSql("m")}
          WHERE m.party_account_id IS NOT NULL
            AND COALESCE(o.kind, m.kind) IN ('collection', 'down_payment', 'refund')
            AND ${countedMovementSql("m")} AND ${within("m.date")})
      SELECT date AS id, date, SUM(visits) AS visits, SUM(came) AS came, SUM(missed) AS missed,
        SUM(cancelled) AS cancelled, SUM(walked) AS walked, SUM(charged) AS charged, SUM(collected) AS collected
      FROM part GROUP BY date`,
    params: [...daysOf(values)],
  }),
  rowKey: "id",
  columns: [
    { key: "date", label: "Gün", kind: "date", sort: true },
    {
      key: "visits",
      label: term("appointment"),
      kind: "integer",
      total: "sum",
      sort: true,
    },
    { key: "came", label: "Gelen", kind: "integer", total: "sum" },
    {
      key: "walked",
      label: "Randevusuz gelen",
      kind: "integer",
      total: "sum",
    },
    { key: "missed", label: "Gelmeyen", kind: "integer", total: "sum" },
    { key: "cancelled", label: "İptal", kind: "integer", total: "sum" },
    {
      key: "charged",
      label: "Yapılan iş",
      kind: "money",
      total: "sum",
      sort: true,
    },
    {
      key: "collected",
      label: "Tahsilat",
      kind: "money",
      total: "sum",
      sort: true,
    },
  ],
  filters: [SOURCE_DAYS],
  sort: { key: "date", direction: "desc" },
});

/** The days the longest holding there is lasts, by domain-scheduling's index of the lengths. */
const LONGEST_DAYS = `SELECT COALESCE(CAST((SELECT julianday(ends_at) - julianday(starts_at)
  FROM scheduling_allocation ORDER BY julianday(ends_at) - julianday(starts_at) DESC LIMIT 1)
  AS INTEGER), 0) + 1`;

/**
 * How full the staff, the rooms and the devices were against the open hours (R02), as those days
 * were: by the hours of each day, a stay only by its hours within them, and with whoever was there
 * then, though gone or come since.
 */
const occupancy = (term: Term): ReportDefinition => ({
  id: "occupancy",
  group: "calendar",
  title: "Doluluk ve iş yükü",
  description:
    "Kişilerin, odaların ve cihazların dolu süresi; kurumun açık saatlerine göre.",
  keywords: "doluluk boş iş yükü oda cihaz ünit yoğunluk",
  source: (values) => ({
    sql: `WITH RECURSIVE span AS (
        SELECT COALESCE(?1, (SELECT substr(MIN(starts_at), 1, 10) FROM scheduling_allocation)) AS first,
          COALESCE(?2, (SELECT substr(MAX(starts_at), 1, 10) FROM scheduling_allocation)) AS last),
      day AS (
        SELECT first AS date FROM span WHERE first IS NOT NULL
        UNION ALL SELECT date(date, '+1 day') FROM day, span WHERE date < last),
      company AS (SELECT id, hours FROM scheduling_calendar WHERE deleted_at IS NULL
        ORDER BY created_at LIMIT 1),
      open AS (
        SELECT COALESCE(SUM((SELECT SUM((unixepoch('2000-01-01 ' || json_extract(h.value, '$.end'))
            - unixepoch('2000-01-01 ' || json_extract(h.value, '$.start'))) / 60)
          FROM json_each(COALESCE(x.hours, ${calendarHoursOnSql("company", "day.date")})) h)), 0) AS minutes
        FROM day JOIN company
        LEFT JOIN scheduling_calendar_exception x ON x.calendar_id = company.id
          AND x.date = day.date AND x.deleted_at IS NULL),
      busy AS (
        SELECT a.resource_id AS resource, SUM(a.starts_at >= span.first) AS times,
          SUM((unixepoch(MIN(replace(a.ends_at, 'T', ' '), date(span.last, '+1 day')))
            - unixepoch(MAX(replace(a.starts_at, 'T', ' '), span.first))) / 60) AS minutes
        FROM span JOIN scheduling_allocation a ON a.starts_at < date(span.last, '+1 day')
          AND a.starts_at >= date(span.first, '-' || (${LONGEST_DAYS}) || ' days')
        WHERE a.ends_at > span.first GROUP BY a.resource_id)
      SELECT r.id AS id, r.name AS name, r.name_sort AS name_sort,
        CASE WHEN r.subject_type = 'employee.staff' THEN '${term("staff")}'
          ELSE '${term("resource")}' END AS kind,
        CASE WHEN r.subject_type = 'employee.staff' THEN 1 ELSE 2 END AS kind_order,
        COALESCE(busy.times, 0) AS times, COALESCE(busy.minutes, 0) AS busy_minutes,
        open.minutes AS open_minutes,
        CASE WHEN open.minutes = 0 THEN 0
          ELSE COALESCE(busy.minutes, 0) * 10000 / open.minutes END AS filled
      FROM scheduling_resource r JOIN open LEFT JOIN busy ON busy.resource = r.id
      WHERE busy.resource IS NOT NULL OR (report_day(r.created_at) <= COALESCE(?2, '9999')
        AND (r.deleted_at IS NULL OR report_day(r.deleted_at) > COALESCE(?2, '9999')))`,
    params: [...daysOf(values)],
  }),
  rowKey: "id",
  fields: ["name_sort", "kind_order"],
  columns: [
    { key: "kind", label: "Tür", kind: "text", sort: "kind_order" },
    { key: "name", label: "Ad", kind: "text", sort: "name_sort" },
    {
      key: "times",
      label: term("appointment"),
      kind: "integer",
      sort: true,
    },
    { key: "busy_minutes", label: "Dolu (dk)", kind: "integer", sort: true },
    { key: "open_minutes", label: "Açık (dk)", kind: "integer" },
    { key: "filled", label: "Doluluk", kind: "pct", sort: true },
  ],
  filters: [SOURCE_DAYS],
  sort: { key: "filled", direction: "desc" },
});

/**
 * How many did not come or gave the hour up too late, by who would have seen them (R03). What was
 * given up holds no one any more; the appointment itself keeps whom it was with.
 */
const missed = (term: Term): ReportDefinition => ({
  id: "missed",
  group: "calendar",
  title: "Gelmeme ve geç iptal",
  description:
    "Kimin randevularına gelinmedi ya da geç haber verildi, oranıyla.",
  keywords: "gelmedi iptal geç oran devamsızlık",
  source: (values) => ({
    sql: `WITH visit AS (${VISITS}),
        seen AS (
          SELECT v.outcome AS outcome, (SELECT r.subject_id FROM json_each(v.resources) h
            JOIN scheduling_resource r ON r.id = json_extract(h.value, '$.resourceId')
              AND r.subject_type = 'employee.staff' LIMIT 1) AS staff
          FROM visit v),
        counted AS (
          SELECT staff, COUNT(*) AS visits, SUM(outcome = 'came') AS came,
            SUM(outcome = 'no_show') AS missed, SUM(outcome = 'late') AS late,
            SUM(outcome = 'cancelled') AS cancelled FROM seen GROUP BY staff)
      SELECT COALESCE(k.staff, '-') AS id, COALESCE(e.name, 'Belirtilmemiş') AS staff,
        COALESCE(e.name_sort, '') AS staff_sort, k.visits AS visits, k.came AS came,
        k.missed AS missed, k.late AS late, k.cancelled AS cancelled,
        (k.missed + k.late) * 10000 / k.visits AS lost
      FROM counted k LEFT JOIN employee_staff e ON e.id = k.staff`,
    params: [...daysOf(values)],
  }),
  rowKey: "id",
  fields: ["staff_sort"],
  columns: [
    { key: "staff", label: term("staff"), kind: "text", sort: "staff_sort" },
    {
      key: "visits",
      label: term("appointment"),
      kind: "integer",
      total: "sum",
      sort: true,
    },
    { key: "came", label: "Gelen", kind: "integer", total: "sum" },
    {
      key: "missed",
      label: "Gelmeyen",
      kind: "integer",
      total: "sum",
      sort: true,
    },
    {
      key: "late",
      label: "Geç iptal",
      kind: "integer",
      total: "sum",
      sort: true,
    },
    {
      key: "cancelled",
      label: "Zamanında iptal",
      kind: "integer",
      total: "sum",
    },
    { key: "lost", label: "Kayıp oranı", kind: "pct", sort: true },
  ],
  filters: [SOURCE_DAYS],
  sort: { key: "lost", direction: "desc" },
});

export { daily, missed, occupancy };
