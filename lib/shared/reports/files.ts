import { clientNameSql, clientSearchSql } from "../client-sql";
import type { ReportDefinition } from "@handijitcom/report";

import { searchedSql } from "./common";
import type { Term } from "./common";

/**
 * The files with the day each was opened. The day is worked out in script, so the limit is there
 * to have it worked out once a row: without it SQLite asks again to filter, to sort and to show.
 */
const OPENED_FILES = `SELECT id, file_no, display_name, display_name_sort, source, status,
  report_day(COALESCE(first_contact_at, created_at)) AS day
  FROM practice_client WHERE deleted_at IS NULL LIMIT -1`;

/** The files opened in a period, where they came from, and who of them became a client (R04). */
const newClients = (term: Term): ReportDefinition => ({
  id: "new-clients",
  group: "party",
  title: `Yeni ${term("client.plural").toLocaleLowerCase("tr")}`,
  description:
    "Açılan dosyalar ve nereden geldikleri; “Durum” ve “Kayıtlı” bugünkü hâli gösterir.",
  keywords: "yeni kaynak kanal ön kayıt aday dönüşüm",
  source: `SELECT f.id AS id, f.day AS date,
      f.file_no AS file_no, f.display_name AS name, f.display_name_sort AS name_sort,
      CASE f.source WHEN '' THEN 'Yazılmamış' ELSE f.source END AS source_channel,
      CASE f.status WHEN 'active' THEN 'Aktif' WHEN 'prospect' THEN 'Ön kayıt'
        WHEN 'passive' THEN 'Pasif' ELSE 'Vefat etti' END AS status,
      1 AS opened, f.status <> 'prospect' AS became
    FROM (${OPENED_FILES}) f`,
  rowKey: "id",
  columns: [
    { key: "date", label: "Açılış", kind: "date", sort: true },
    { key: "file_no", label: "Dosya no", kind: "code" },
    { key: "name", label: "Ad", kind: "text", sort: "name_sort" },
    { key: "source_channel", label: "Nereden geldi", kind: "text" },
    { key: "status", label: "Durum", kind: "text" },
    { key: "opened", label: "Dosya", kind: "integer", total: "sum" },
    { key: "became", label: "Kayıtlı", kind: "integer", total: "sum" },
  ],
  filters: [
    {
      key: "date",
      label: "Açılış",
      type: "dateRange",
      column: "date",
      default: "month",
    },
  ],
  groupings: [
    {
      key: "source_channel",
      label: "Geliş kanalı başına",
      columns: ["source_channel"],
    },
  ],
  sort: { key: "date", direction: "desc" },
});

/** Who was not told yet, whose answer is on an older text, who took a consent back (R17). */
const consents = (term: Term): ReportDefinition => ({
  id: "consents",
  group: "consent",
  title: "Rıza durumu",
  description:
    "Aydınlatması eksik olanlar, eski metinle bilgilendirilenler ve geri çekilen rızalar.",
  keywords: "kvkk aydınlatma rıza eksik geri çekme",
  source: `SELECT c.id || ':' || n.id AS id, c.name AS name, c.name_sort AS name_sort,
      n.title AS topic, n.kind AS kind,
      CASE WHEN last.decision IS NULL THEN 'missing' WHEN last.decision = 'lapsed' THEN 'missing'
        WHEN last.decision IN ('withdrawn', 'refused') THEN last.decision
        WHEN last.revision < (SELECT MAX(revision) FROM privacy_notice_revision WHERE notice_id = n.id)
          THEN 'older' ELSE 'given' END AS state,
      CASE WHEN last.decision IS NULL OR last.decision = 'lapsed' THEN 'Eksik'
        WHEN last.decision = 'withdrawn' THEN 'Geri çekti'
        WHEN last.decision = 'refused' THEN 'Rıza vermedi'
        WHEN last.revision < (SELECT MAX(revision) FROM privacy_notice_revision WHERE notice_id = n.id)
          THEN 'Eski metin' ELSE 'Tamam' END AS state_label,
      report_day(last.decided_at) AS decided_on
    FROM party_contact c CROSS JOIN privacy_notice n
    LEFT JOIN (SELECT p.contact_id, p.notice_id, p.decision, p.decided_at, r.revision AS revision,
        ROW_NUMBER() OVER (PARTITION BY p.contact_id, p.notice_id ORDER BY p.decided_at DESC, p.id DESC) AS place
      FROM privacy_consent p JOIN privacy_notice_revision r ON r.id = p.revision_id) last
      ON last.contact_id = c.id AND last.notice_id = n.id AND last.place = 1
    WHERE c.deleted_at IS NULL AND n.deleted_at IS NULL
      AND EXISTS (SELECT 1 FROM practice_client f WHERE f.contact_id = c.id
        AND f.deleted_at IS NULL AND f.status IN ('active', 'prospect'))
      AND (last.decision IS NOT NULL OR n.kind = 'notice')`,
  rowKey: "id",
  columns: [
    { key: "name", label: term("client"), kind: "text", sort: "name_sort" },
    { key: "topic", label: "Konu", kind: "text" },
    { key: "state_label", label: "Durum", kind: "text" },
    { key: "decided_on", label: "Gün", kind: "date", sort: true },
  ],
  filters: [
    {
      key: "state",
      label: "Durum",
      type: "choice",
      column: "state",
      options: [
        { value: "missing", label: "Eksik" },
        { value: "older", label: "Eski metin" },
        { value: "withdrawn", label: "Geri çekti" },
        { value: "refused", label: "Rıza vermedi" },
        { value: "given", label: "Tamam" },
      ],
      default: "missing",
    },
  ],
  sort: { key: "name", direction: "asc" },
});

/** What was measured and how it went, each beside the range written for it (R12). */
const measurements = (term: Term): ReportDefinition => ({
  id: "measurements",
  group: "forms",
  title: "Ölçüm gelişimi",
  description: "Ölçülen değerler ve yanlarında yazılan referans aralığı.",
  keywords: "ölçüm tahlil referans gelişim",
  source: ({ search }) => {
    const found = searchedSql(clientSearchSql("f"), search);
    return {
      sql: `SELECT m.id AS id, m.measured_on AS date, ${clientNameSql("f")} AS name,
          f.display_name_sort AS name_sort, ${clientSearchSql("f")} AS search, t.name AS measure,
          t.name_sort AS measure_sort, m.qualifier AS qualifier, m.value AS value, t.unit AS unit,
          m.ref_low AS ref_low, m.ref_high AS ref_high
        FROM ${
          // The few who are searched for lead to their measurements.
          found === null
            ? "practice_measurement m JOIN practice_client f ON f.id = m.client_id"
            : "practice_client f CROSS JOIN practice_measurement m ON m.client_id = f.id"
        } AND f.deleted_at IS NULL
        JOIN practice_measure_type t ON t.id = m.measure_type_id
        WHERE m.deleted_at IS NULL${found === null ? "" : ` AND ${found.sql}`}`,
      params: found?.params ?? [],
    };
  },
  rowKey: "id",
  columns: [
    { key: "date", label: "Gün", kind: "date", sort: true },
    { key: "name", label: term("client"), kind: "text", sort: "name_sort" },
    { key: "measure", label: "Ölçüm", kind: "text", sort: "measure_sort" },
    { key: "qualifier", label: "Yer ya da yön", kind: "text" },
    {
      key: "value",
      label: "Değer",
      kind: "quantity",
      unit: { field: "unit" },
    },
    {
      key: "ref_low",
      label: "Referans alt",
      kind: "quantity",
      unit: { field: "unit" },
    },
    {
      key: "ref_high",
      label: "Referans üst",
      kind: "quantity",
      unit: { field: "unit" },
    },
  ],
  filters: [
    {
      key: "date",
      label: "Gün",
      type: "dateRange",
      column: "date",
      default: "last90",
    },
    { key: "search", label: term("client"), type: "search", column: "search" },
  ],
  sort: { key: "date", direction: "desc" },
});

export { consents, measurements, newClients };
