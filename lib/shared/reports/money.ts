import { clientNameSql } from "../client-sql";
import type { ReportDefinition } from "@handijitcom/report";

import { LAB_STATUSES } from "../records/labwork";
import { LOT_STATUSES } from "../records/stock";
import { MONTH_FILTER, staffFilter, wordOf } from "./common";
import type { Term } from "./common";

/** What the work was worth, by what was done and who did it (R07); a change is the day's it was made. */
const revenue = (term: Term): ReportDefinition => ({
  id: "revenue",
  group: "billing",
  title: "Yapılan iş ve ciro",
  description: `Ücretler, ${term("service").toLocaleLowerCase("tr")} ve ${term("staff").toLocaleLowerCase("tr")} başına.`,
  keywords: "ciro gelir hizmet uzman ücret satış",
  source: `SELECT d.id AS id, d.changed_on AS date, ${clientNameSql("c")} AS client_name,
      c.display_name_sort AS client_sort, p.name AS service, COALESCE(e.name, '') AS staff,
      d.staff_id AS staff_id, d.quantity AS quantity, d.discount AS discount,
      d.institution_share AS institution_share, d.client_share AS client_share, d.total AS total
    FROM practice_charge_day d JOIN practice_charge x ON x.id = d.charge_id JOIN practice_client c ON c.id = x.client_id
    JOIN product_product p ON p.id = x.product_id
    LEFT JOIN employee_staff e ON e.id = d.staff_id
    WHERE d.deleted_at IS NULL
      AND (d.quantity <> 0 OR d.discount <> 0 OR d.institution_share <> 0 OR d.total <> 0)`,
  rowKey: "id",
  fields: ["client_sort", "staff_id"],
  columns: [
    { key: "date", label: "Tarih", kind: "date", sort: true },
    {
      key: "client_name",
      label: term("client"),
      kind: "text",
      sort: "client_sort",
    },
    { key: "service", label: `${term("service")} ya da ürün`, kind: "text" },
    { key: "staff", label: term("staff"), kind: "text" },
    {
      key: "quantity",
      label: "Adet",
      kind: "quantity",
      decimals: 0,
      total: "sum",
      sort: true,
    },
    { key: "discount", label: "İskonto", kind: "money", total: "sum" },
    {
      key: "institution_share",
      label: "Kurum payı",
      kind: "money",
      total: "sum",
    },
    {
      key: "client_share",
      label: `${term("client")} payı`,
      kind: "money",
      total: "sum",
    },
    { key: "total", label: "Tutar", kind: "money", total: "sum", sort: true },
  ],
  filters: [MONTH_FILTER, staffFilter(term, "staff_id")],
  groupings: [
    {
      key: "service",
      label: `${term("service")} başına`,
      columns: ["service"],
    },
    { key: "staff", label: `${term("staff")} başına`, columns: ["staff"] },
    {
      key: "both",
      label: `${term("staff")} ve ${term("service").toLocaleLowerCase("tr")} başına`,
      columns: ["staff", "service"],
    },
  ],
  defaultGrouping: "service",
  sort: { key: "total", direction: "desc" },
});

/** What the institutions owe of the work, and how much of it is still open (R09). */
const institutions = (term: Term): ReportDefinition => ({
  id: "institutions",
  group: "billing",
  title: "Kurum alacağı",
  description: "Kurumların payına düşen tutar ve bugün hâlâ ödenmemiş olanı.",
  keywords: "kurum sigorta alacak anlaşmalı dönem",
  source: `SELECT d.id AS id, d.changed_on AS date, a.name AS institution,
      k.name_sort AS institution_sort, ${clientNameSql("c")} AS client_name,
      c.display_name_sort AS client_sort, p.name AS service, d.total AS total,
      d.institution_share AS share,
      -- What is still open is one amount, beside the first day of the charge.
      CASE WHEN d.changed_on = (SELECT f.changed_on FROM practice_charge_day f WHERE f.charge_id = d.charge_id
          AND f.institution_account_id = d.institution_account_id AND f.institution_share <> 0
        ORDER BY f.changed_on LIMIT 1) THEN COALESCE((SELECT SUM(o.open_amount) FROM party_movement m
        JOIN party_open_item o ON o.movement_id = m.id WHERE m.source_type = 'practice.charge'
          AND m.source_id = x.id AND m.account_id = d.institution_account_id AND m.side = 'debit'), 0) ELSE 0 END AS open
    -- Whose work it was is nothing to the institution: a day says one line of a charge.
    FROM (SELECT MIN(id) AS id, charge_id, changed_on, institution_account_id, SUM(quantity) AS quantity,
        SUM(discount) AS discount, SUM(institution_share) AS institution_share, SUM(total) AS total
      FROM practice_charge_day WHERE deleted_at IS NULL AND institution_account_id IS NOT NULL
      GROUP BY changed_on, charge_id, institution_account_id) d
    JOIN practice_charge x ON x.id = d.charge_id
    JOIN party_account a ON a.id = d.institution_account_id
    JOIN party_contact k ON k.id = a.contact_id
    JOIN practice_client c ON c.id = x.client_id JOIN product_product p ON p.id = x.product_id
    WHERE d.quantity <> 0 OR d.discount <> 0 OR d.institution_share <> 0 OR d.total <> 0`,
  rowKey: "id",
  fields: ["institution_sort", "client_sort"],
  columns: [
    { key: "date", label: "Tarih", kind: "date", sort: true },
    {
      key: "institution",
      label: term("institution"),
      kind: "text",
      sort: "institution_sort",
    },
    {
      key: "client_name",
      label: term("client"),
      kind: "text",
      sort: "client_sort",
    },
    { key: "service", label: term("service"), kind: "text" },
    { key: "total", label: "Tutar", kind: "money", total: "sum" },
    {
      key: "share",
      label: "Kurum payı",
      kind: "money",
      total: "sum",
      sort: true,
    },
    {
      key: "open",
      label: "Bugün açık",
      kind: "money",
      total: "sum",
      sort: true,
    },
  ],
  filters: [MONTH_FILTER],
  groupings: [
    {
      key: "institution",
      label: `${term("institution")} başına`,
      columns: ["institution"],
    },
  ],
  defaultGrouping: "institution",
  sort: { key: "share", direction: "desc" },
});

/** What each earned in the periods that were computed (R14). */
const commissions = (
  term: Term,
  /** Where the months are computed: a page of the menu, or under Personel. */
  hasPage: boolean
): ReportDefinition => ({
  id: "commissions",
  group: "commission",
  title: "Hakediş",
  description: `${hasPage ? "Hakediş sayfasında" : "Personel › Hakediş dönemleri’nde"} hesaplanan ayların satırları, kişi başına toplamıyla.`,
  keywords: "hakediş prim pay hekim uzman",
  source: `SELECT l.id AS id, l.date AS date, p.label AS period, p.starts_on AS period_sort,
      e.name AS staff, e.name_sort AS staff_sort, l.staff_id AS staff_id,
      COALESCE(r.name, '') AS rule, l.base_amount AS base, l.amount AS amount,
      ${wordOf("p.status", [
        { value: "open", label: "Açık" },
        { value: "computed", label: "Hesaplandı" },
        { value: "in_approval", label: "Hesaplandı" },
        { value: "approved", label: "Onaylandı" },
        { value: "paid", label: "Ödendi" },
      ])} AS state
    FROM commission_line l JOIN commission_period p ON p.id = l.period_id AND p.deleted_at IS NULL
    JOIN employee_staff e ON e.id = l.staff_id LEFT JOIN commission_rule r ON r.id = l.rule_id
    WHERE l.deleted_at IS NULL AND l.state = 'normal'`,
  rowKey: "id",
  fields: ["period_sort", "staff_sort", "staff_id"],
  columns: [
    { key: "date", label: "Tarih", kind: "date", sort: true },
    { key: "period", label: "Dönem", kind: "text", sort: "period_sort" },
    { key: "staff", label: term("staff"), kind: "text", sort: "staff_sort" },
    { key: "rule", label: "Kural", kind: "text" },
    { key: "state", label: "Durum", kind: "text" },
    { key: "base", label: "İşin tutarı", kind: "money", total: "sum" },
    {
      key: "amount",
      label: "Hakediş",
      kind: "money",
      total: "sum",
      sort: true,
    },
  ],
  filters: [
    { ...MONTH_FILTER, default: "year" } as typeof MONTH_FILTER,
    staffFilter(term, "staff_id"),
  ],
  groupings: [
    {
      key: "period",
      label: "Dönem ve kişi başına",
      columns: ["period", "staff"],
    },
    { key: "staff", label: `${term("staff")} başına`, columns: ["staff"] },
  ],
  defaultGrouping: "period",
  sort: { key: "amount", direction: "desc" },
});

/** What is on hand, what it cost and what is running out (R15). */
const stock = (term: Term): ReportDefinition => ({
  id: "stock",
  group: "stock",
  title: "Stok durumu",
  description: "Eldeki ürünler, maliyeti ve kritik seviyenin altındakiler.",
  keywords: "stok kritik seviye eldeki değer",
  source: `SELECT q.id AS id, q.name AS name, q.name_sort AS name_sort,
      COALESCE(g.name, '') AS product_group, u.symbol AS unit, COALESCE(t.quantity, 0) AS quantity,
      z.min_qty AS critical, COALESCE(t.quantity, 0) < z.min_qty AS is_critical,
      COALESCE(t.value, 0) AS amount
    FROM product_product q JOIN product_variant v ON v.product_id = q.id AND v.deleted_at IS NULL
    LEFT JOIN product_group g ON g.id = q.group_id
    LEFT JOIN product_unit u ON u.id = q.base_unit_id
    LEFT JOIN stock_item_total t ON t.variant_id = v.id
    LEFT JOIN (SELECT variant_id, MAX(min_qty) AS min_qty FROM stock_item_policy
      WHERE deleted_at IS NULL GROUP BY variant_id) z ON z.variant_id = v.id
    WHERE q.deleted_at IS NULL AND q.track_stock = 1`,
  rowKey: "id",
  fields: ["name_sort", "unit"],
  columns: [
    { key: "name", label: term("product"), kind: "text", sort: "name_sort" },
    { key: "product_group", label: "Tür", kind: "text" },
    {
      key: "quantity",
      label: "Stok",
      kind: "quantity",
      unit: { field: "unit" },
      sort: true,
    },
    {
      key: "critical",
      label: "Kritik seviye",
      kind: "quantity",
      unit: { field: "unit" },
    },
    {
      key: "amount",
      label: "Maliyet tutarı",
      kind: "money",
      total: "sum",
      sort: true,
    },
  ],
  filters: [
    {
      key: "is_critical",
      label: "Kritik seviyenin altında",
      type: "boolean",
      column: "is_critical",
    },
  ],
  sort: { key: "name", direction: "asc" },
});

/** The lots by their last day, as they are today, and to whom each went: a recall is answered from here (R15). */
const lots = (term: Term): ReportDefinition => ({
  id: "lots",
  group: "stock",
  title: "Lot ve son kullanma",
  description:
    "Lotların son kullanma günü, eldeki miktarı ve kime kullanıldığı.",
  keywords: "lot skt son kullanma geri çağırma",
  source: `SELECT l.id AS id, q.name AS name, q.name_sort AS name_sort, l.lot_no AS lot_no,
        l.expires_on AS expires_on, u.symbol AS unit,
        COALESCE((SELECT SUM(b.quantity) FROM stock_balance b WHERE b.lot_key = l.id AND b.lot_key <> ''), 0) AS quantity,
        CASE WHEN l.expires_on < n.day THEN 'expired' WHEN l.expires_on <= date(n.day, '+30 days') THEN 'soon'
          WHEN l.expires_on <= date(n.day, '+90 days') THEN 'later' ELSE 'ok' END AS state,
        ${wordOf(
          `CASE WHEN l.expires_on < n.day THEN 'expired' WHEN l.expires_on <= date(n.day, '+30 days') THEN 'soon'
          WHEN l.expires_on <= date(n.day, '+90 days') THEN 'later' ELSE 'ok' END`,
          LOT_STATUSES
        )} AS state_label,
        COALESCE((SELECT GROUP_CONCAT(DISTINCT c.display_name) FROM stock_movement m
          JOIN practice_usage w ON w.id = m.source_id AND w.status = 'live'
          JOIN practice_client c ON c.id = w.client_id
          WHERE m.lot_id = l.id AND m.source_type = 'practice.usage'), '') AS given_to
      FROM stock_lot l JOIN product_product q ON q.id = l.product_id
      CROSS JOIN (SELECT practice_today() AS day) n
      LEFT JOIN product_unit u ON u.id = q.base_unit_id WHERE l.deleted_at IS NULL`,
  rowKey: "id",
  fields: ["name_sort", "unit", "state"],
  columns: [
    { key: "name", label: term("product"), kind: "text", sort: "name_sort" },
    { key: "lot_no", label: "Lot no", kind: "code" },
    { key: "expires_on", label: "Son kullanma", kind: "date", sort: true },
    { key: "state_label", label: "Durum", kind: "text" },
    {
      key: "quantity",
      label: "Stok",
      kind: "quantity",
      unit: { field: "unit" },
      sort: true,
    },
    { key: "given_to", label: "Kime kullanıldı", kind: "text" },
  ],
  filters: [
    {
      key: "state",
      label: "Durum",
      type: "choice",
      column: "state",
      options: LOT_STATUSES,
    },
  ],
  sort: { key: "expires_on", direction: "asc" },
});

/** What the laboratories have today, what is late and what it cost (R16). */
const labwork = (term: Term): ReportDefinition => ({
  id: "labwork",
  group: "labwork",
  title: "Laboratuvar işleri",
  description: "Gönderilen işler, gecikme günü ve maliyeti.",
  keywords: "laboratuvar iş gecikme protez maliyet",
  source: `SELECT o.id AS id, o.sent_on AS date, ${clientNameSql("c")} AS client_name,
        c.display_name_sort AS client_sort, a.name AS laboratory, o.work_type AS work_type,
        o.expected_on AS expected_on, o.returned_on AS returned_on,
        CASE WHEN COALESCE(o.returned_on, n.day) > o.expected_on AND o.status <> 'cancelled'
          THEN CAST(julianday(COALESCE(o.returned_on, n.day)) - julianday(o.expected_on) AS INTEGER)
          ELSE 0 END AS late_days,
        ${wordOf("o.status", LAB_STATUSES)} AS state, o.status AS status, o.cost AS cost, 1 AS works
      FROM practice_lab_order o JOIN practice_client c ON c.id = o.client_id
      JOIN party_account a ON a.id = o.lab_account_id
      CROSS JOIN (SELECT practice_today() AS day) n WHERE o.deleted_at IS NULL`,
  rowKey: "id",
  fields: ["client_sort", "status"],
  columns: [
    { key: "date", label: "Gönderim", kind: "date", sort: true },
    {
      key: "client_name",
      label: term("client"),
      kind: "text",
      sort: "client_sort",
    },
    { key: "laboratory", label: "Laboratuvar", kind: "text" },
    { key: "work_type", label: "İş", kind: "text" },
    { key: "expected_on", label: "Beklenen", kind: "date", sort: true },
    { key: "returned_on", label: "Dönüş", kind: "date" },
    { key: "works", label: "İş sayısı", kind: "integer", total: "sum" },
    {
      key: "late_days",
      label: "Gecikme (gün)",
      kind: "integer",
      aggregate: "max",
      sort: true,
    },
    { key: "state", label: "Durum", kind: "text" },
    { key: "cost", label: "Maliyet", kind: "money", total: "sum", sort: true },
  ],
  filters: [
    MONTH_FILTER,
    {
      key: "status",
      label: "Durum",
      type: "choice",
      column: "status",
      options: LAB_STATUSES,
    },
  ],
  groupings: [
    {
      key: "laboratory",
      label: "Laboratuvar başına",
      columns: ["laboratory"],
    },
  ],
  sort: { key: "late_days", direction: "desc" },
});

export { commissions, institutions, labwork, lots, revenue, stock };
