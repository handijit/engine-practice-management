import { clientNameSql } from "../client-sql";
import type { ReportDefinition } from "@handijitcom/report";

import { FOLLOWUP_STATUSES, followupKindsOf } from "../followups";
import type { SectorFollowupKind } from "../followups";
import { PLAN_ITEM_STATUSES } from "../records/plans";
import { MONTH_FILTER, staffFilter, TODAY_FILTER, wordOf } from "./common";
import type { Term } from "./common";

/** What was offered in the plans and what the clients said to it (R05). */
const planDecisions = (term: Term): ReportDefinition => ({
  id: "plan-decisions",
  group: "plans",
  title: `${term("plan")} kabulü`,
  description:
    "Sunulan, kabul edilen, bekletilen ve vazgeçilen kalemler; her biri kendi gününde. Kabul edildikten sonra vazgeçilen iş, vazgeçildiği gün ayrı sütunda yazar; önceki günler değişmez.",
  keywords: "plan teklif kabul red vazgeçme neden oran huni",
  source: `SELECT d.id AS id, d.changed_on AS date, ${clientNameSql("c")} AS client_name,
      c.display_name_sort AS client_sort, p.title AS plan, q.name AS service,
      COALESCE(e.name, '') AS staff, d.staff_id AS staff_id,
      ${wordOf("d.status", PLAN_ITEM_STATUSES)} AS decision, d.reason AS reason,
      d.offered AS offered, d.accepted AS accepted, d.postponed AS postponed,
      d.declined AS declined, d.offered_amount AS amount, d.accepted_amount AS accepted_amount,
      d.given_up_amount AS given_up_amount
    FROM practice_plan_item_decision_day d JOIN practice_plan_item i ON i.id = d.plan_item_id
    JOIN practice_plan p ON p.id = i.plan_id
    JOIN practice_client c ON c.id = p.client_id JOIN product_product q ON q.id = d.service_id
    LEFT JOIN employee_staff e ON e.id = d.staff_id
    WHERE d.deleted_at IS NULL AND (d.offered <> 0 OR d.offered_amount <> 0 OR d.accepted <> 0
      OR d.accepted_amount <> 0 OR d.postponed <> 0 OR d.declined <> 0 OR d.given_up_amount <> 0)`,
  rowKey: "id",
  fields: ["client_sort", "staff_id"],
  columns: [
    { key: "date", label: "Gün", kind: "date", sort: true },
    {
      key: "client_name",
      label: term("client"),
      kind: "text",
      sort: "client_sort",
    },
    { key: "plan", label: term("plan"), kind: "text" },
    { key: "service", label: term("service"), kind: "text" },
    { key: "staff", label: term("staff"), kind: "text" },
    { key: "decision", label: "Karar", kind: "text" },
    { key: "reason", label: "Neden", kind: "text" },
    { key: "offered", label: "Sunulan", kind: "integer", total: "sum" },
    {
      key: "accepted",
      label: "Kabul",
      kind: "integer",
      total: "sum",
      sort: true,
    },
    { key: "postponed", label: "Bekletilen", kind: "integer", total: "sum" },
    { key: "declined", label: "Vazgeçilen", kind: "integer", total: "sum" },
    {
      key: "amount",
      label: "Sunulan tutar",
      kind: "money",
      total: "sum",
      sort: true,
    },
    {
      key: "accepted_amount",
      label: "Kabul edilen tutar",
      kind: "money",
      total: "sum",
      sort: true,
    },
    {
      key: "given_up_amount",
      label: "Sonradan vazgeçilen",
      kind: "money",
      total: "sum",
      sort: true,
    },
  ],
  filters: [MONTH_FILTER, staffFilter(term, "staff_id")],
  groupings: [
    {
      key: "reason",
      label: "Karar ve nedene göre",
      columns: ["decision", "reason"],
    },
    { key: "staff", label: `${term("staff")} başına`, columns: ["staff"] },
    {
      key: "service",
      label: `${term("service")} başına`,
      columns: ["service"],
    },
  ],
  sort: { key: "date", direction: "desc" },
});

/**
 * Whether a movement of a right had happened by the day ?1. A session is used when its encounter is
 * closed; one entered for a day gone by is of that day, but for a closing that comes after a
 * reopening. Only what was written since that day is looked at closer: a long history is not.
 */
const HAD_HAPPENED = `(CASE m.kind WHEN 'grant' THEN MIN(m.occurred_on, k.starts_on)
      ELSE m.occurred_on END <= ?1
    AND (m.kind <> 'consume' OR m.source_type <> 'practice.encounter' OR m.created_at < ?1
      OR report_day(m.created_at) <= ?1
      OR (EXISTS (SELECT 1 FROM practice_encounter e
          WHERE e.id = substr(m.source_id, 1, instr(m.source_id, '|') - 1)
            AND e.seen_on < report_day(e.created_at))
        AND NOT EXISTS (SELECT 1 FROM entitlement_movement z WHERE z.source_type = m.source_type
          AND z.source_id = m.source_id AND z.kind = 'consume' AND z.reversed_by IS NOT NULL
          AND z.created_at < m.created_at))))`;

/**
 * The rights that were bought or given, how much of each is used, and until when (R11), as they
 * stood on the day asked for: what was sold, used or closed after it is not there yet, and what
 * was taken back after it still is. A right written for an earlier day counts from that day. The
 * one deleted and put back is one right, never away. The rights of a file merged since are named by the file that stayed.
 */
const entitlements = (term: Term): ReportDefinition => ({
  id: "entitlements",
  group: "plans",
  title: "Kalan haklar",
  description:
    "Satılan ve verilen seans hakları; kullanılan, kalan ve süresi dolanlar.",
  keywords: "seans hak paket kalan biten süresi",
  source: ({ today }) => ({
    sql: `WITH newest AS (SELECT MAX(id) AS id FROM entitlement_package
          GROUP BY COALESCE(source_key, id)),
      stood AS (
        SELECT m.package_id AS package_id, m.kind AS kind, m.units AS units, m.extend_days AS extend_days
        FROM entitlement_movement m JOIN newest w ON w.id = m.package_id
        JOIN entitlement_package k ON k.id = m.package_id
        LEFT JOIN entitlement_movement r ON r.id = m.reversed_by
        WHERE m.deleted_at IS NULL AND m.reverses_id IS NULL
          AND (r.id IS NULL OR report_day(r.created_at) > ?1)
          AND ${HAD_HAPPENED}),
      held AS (
        SELECT k.id AS id, k.starts_on AS date, k.owner_id AS owner, k.kind AS kind,
          CASE WHEN k.expires_on IS NULL THEN NULL
            ELSE date(k.expires_on, '+' || SUM(m.extend_days) || ' days') END AS expires_on,
          SUM(CASE WHEN m.kind = 'grant' THEN m.units ELSE 0 END) AS granted,
          SUM(CASE WHEN m.kind IN ('consume', 'refund') THEN -m.units ELSE 0 END) AS used,
          SUM(m.units) AS remaining, MAX(m.kind = 'close') AS is_closed
        FROM entitlement_package k JOIN stood m ON m.package_id = k.id
        WHERE k.owner_type = 'practice.client' GROUP BY k.id HAVING MAX(m.kind = 'grant'))
      SELECT h.id AS id, h.date AS date, ${clientNameSql("c")} AS client_name,
        c.display_name_sort AS client_sort, COALESCE(n.name, '') AS service, h.granted AS granted,
        h.used AS used, h.remaining AS remaining, h.expires_on AS expires_on,
        CASE WHEN h.is_closed THEN 'İptal' WHEN h.expires_on < ?1 THEN 'Süresi doldu'
          WHEN h.remaining <= 0 THEN 'Bitti' ELSE 'Kullanılıyor' END AS state
      FROM held h JOIN practice_client c ON c.id = h.owner AND c.deleted_at IS NULL
      LEFT JOIN practice_service s ON s.id = substr(h.kind, 2, 8) || '-' || substr(h.kind, 10, 4)
        || '-' || substr(h.kind, 14, 4) || '-' || substr(h.kind, 18, 4) || '-' || substr(h.kind, 22)
      LEFT JOIN product_product n ON n.id = s.product_id`,
    params: [today as string],
  }),
  rowKey: "id",
  fields: ["client_sort"],
  columns: [
    { key: "date", label: "Başlangıç", kind: "date", sort: true },
    {
      key: "client_name",
      label: term("client"),
      kind: "text",
      sort: "client_sort",
    },
    { key: "service", label: term("service"), kind: "text" },
    { key: "granted", label: "Hak", kind: "integer", total: "sum" },
    { key: "used", label: "Kullanılan", kind: "integer", total: "sum" },
    {
      key: "remaining",
      label: "Kalan",
      kind: "integer",
      total: "sum",
      sort: true,
    },
    { key: "expires_on", label: "Son gün", kind: "date", sort: true },
    { key: "state", label: "Durum", kind: "text" },
  ],
  filters: [
    {
      key: "state",
      label: "Durum",
      type: "choice",
      column: "state",
      options: ["Kullanılıyor", "Bitti", "Süresi doldu", "İptal"].map(
        (value) => ({ value, label: value })
      ),
      default: "Kullanılıyor",
    },
    TODAY_FILTER,
  ],
  groupings: [
    {
      key: "service",
      label: `${term("service")} başına`,
      columns: ["service"],
    },
  ],
  sort: { key: "remaining", direction: "asc" },
});

/** What came of the calls (R06). */
const followups = (
  term: Term,
  own: readonly SectorFollowupKind[]
): ReportDefinition => ({
  id: "followups",
  group: "followups",
  title: "Takip sonuçları",
  description:
    "Takibe düşenlerden kaçı arandı, kaçına randevu verildi, kaçı geldi.",
  keywords: "takip arama dönüşüm randevu geri gelen",
  source: `SELECT f.id AS id, f.due_on AS date, ${clientNameSql("c")} AS client_name,
      c.display_name_sort AS client_sort, f.detail AS detail,
      ${wordOf(
        "f.trigger_code",
        followupKindsOf(own).map(({ id, label }) => ({
          value: id,
          label: typeof label === "string" ? label : term(label.term),
        }))
      )} AS kind,
      ${wordOf("f.status", FOLLOWUP_STATUSES)} AS state, 1 AS listed,
      f.attempts > 0 OR f.last_outcome IS NOT NULL AS called, f.status = 'booked' AS booked,
      COALESCE((SELECT s.status IN ('arrived', 'done') FROM practice_appointment a
        JOIN scheduling_appointment s ON a.source_type = 'scheduling.appointment' AND s.id = a.source_id
        WHERE a.id = f.booking_id), 0) AS came
    FROM reminder_followup f JOIN practice_client c ON c.id = f.subject_id
    WHERE f.deleted_at IS NULL`,
  rowKey: "id",
  fields: ["client_sort"],
  columns: [
    { key: "kind", label: "Liste", kind: "text" },
    { key: "date", label: "Gün", kind: "date", sort: true },
    {
      key: "client_name",
      label: term("client"),
      kind: "text",
      sort: "client_sort",
    },
    { key: "detail", label: "Neden", kind: "text" },
    { key: "state", label: "Durum", kind: "text" },
    {
      key: "listed",
      label: "Takibe düşen",
      kind: "integer",
      total: "sum",
      sort: true,
    },
    { key: "called", label: "Aranan", kind: "integer", total: "sum" },
    {
      key: "booked",
      label: "Randevu verilen",
      kind: "integer",
      total: "sum",
      sort: true,
    },
    { key: "came", label: "Gelen", kind: "integer", total: "sum", sort: true },
  ],
  filters: [MONTH_FILTER],
  groupings: [{ key: "kind", label: "Listeye göre", columns: ["kind"] }],
  defaultGrouping: "kind",
  sort: { key: "listed", direction: "desc" },
});

/** What was found, and how often (R13). */
const diagnoses = (term: Term): ReportDefinition => ({
  id: "diagnoses",
  group: "encounters",
  title: "Tanı dağılımı",
  description: "Yazılan tanılar ve kaç kez yazıldıkları.",
  keywords: "tanı dağılım kronik icd",
  source: `SELECT d.id AS id, e.seen_on AS date, ${clientNameSql("c")} AS client_name,
      c.display_name_sort AS client_sort, d.code AS code, d.text AS diagnosis,
      d.chronic_group AS chronic_group, s.name AS staff, e.staff_id AS staff_id, 1 AS times
    FROM practice_diagnosis d JOIN practice_encounter e ON e.id = d.encounter_id
      AND e.deleted_at IS NULL AND e.status <> 'cancelled'
    JOIN practice_client c ON c.id = e.client_id JOIN employee_staff s ON s.id = e.staff_id
    WHERE d.deleted_at IS NULL`,
  rowKey: "id",
  fields: ["client_sort", "staff_id"],
  columns: [
    { key: "date", label: "Gün", kind: "date", sort: true },
    {
      key: "client_name",
      label: term("client"),
      kind: "text",
      sort: "client_sort",
    },
    { key: "code", label: "Kod", kind: "code" },
    { key: "diagnosis", label: "Tanı", kind: "text" },
    { key: "chronic_group", label: "Kronik grup", kind: "text" },
    { key: "staff", label: term("staff"), kind: "text" },
    {
      key: "times",
      label: "Sayı",
      kind: "integer",
      total: "sum",
      sort: true,
    },
  ],
  filters: [MONTH_FILTER, staffFilter(term, "staff_id")],
  groupings: [
    {
      key: "diagnosis",
      label: "Tanıya göre",
      columns: ["code", "diagnosis"],
    },
    {
      key: "chronic_group",
      label: "Kronik gruba göre",
      columns: ["chronic_group"],
    },
  ],
  defaultGrouping: "diagnosis",
  sort: { key: "times", direction: "desc" },
});

export { diagnoses, entitlements, followups, planDecisions };
