// The reports of a file of many years: the first page of each, grouped and row by row, of its own
// period and of every day, and with a filter that leaves few rows; and the first page of every list,
// which opens with all there is, and the figures under the pages. Runs with `VOLUME=1` only;
// `REPORT_TIMES` names a file for what each took.
import { appendFileSync } from "node:fs";

import {
  practiceReports,
  ALL_RECORDS,
} from "@handijitcom/engine-practice-management";
import { initialValues } from "@handijitcom/report";
import { expect, it } from "vitest";

import { DAY, openPractice, tl } from "../../support/practice";
import type { Practice, Row, Values } from "../../support/practice";
import {
  copier,
  DAYS,
  dayOf,
  keyed,
  moved,
  WORKS,
  WRITTEN,
} from "../../support/years";

/** What a report's first page may take: of its own period, or with a filter that leaves few rows. */
const PAGE_MS = 1000;
/** And of every day there is, with no filter. */
const HISTORY_MS = 3000;
/** And a list, or the figures under a page. */
const LIST_MS = 300;
/** The processor's time, not the clock's: a busy machine does not make a list slow. */
const spent = (): number => {
  const { system, user } = process.cpuUsage();
  return (system + user) / 1000;
};
const ALL = DAYS * WORKS;
/** A file is opened for every ten works. */
const CLIENTS = ALL / 10;
const PRODUCTS = 400;
/** One in so many works is of the one who seldom works. */
const SELDOM = 5000;

/** The client of a work, and what stands for them in another table. */
const whose = (id: string): string =>
  `substr('${id}', 1, 28) || printf('%08d', k % ${String(CLIENTS)} + 1)`;

const fill = (clinic: Practice) => {
  const { add, call } = clinic;
  const raw = clinic.engine().data.db;
  const copy = copier(clinic);
  const one = <T = { id: string }>(sql: string): T =>
    raw.prepare(sql).get() as T;

  const staff = ["Ada", "Ece", "Can", "Efe", "Su", "Nil"].map(
    (name) => clinic.employee(name).id
  );
  const seldom = clinic.employee("Nadir").id;
  const never = clinic.employee("Yeni").id;
  const doctor = staff[0] as string;
  const client = clinic.client("Ayşe Demir");
  const { accountId: account } = clinic.file(client.id);
  const insurer = clinic.institution("Ege Sigorta").id;
  const rival = clinic.institution("Az Sigorta").id;
  const service = add("services.service", {
    name: "Muayene",
    sale_price: tl(1000),
    duration: 30,
  });
  const notice = add("consent.notice", {
    code: "foto",
    title: "Fotoğraf",
    notice_kind: "consent",
    text: "Metin",
  });
  add("consent.notice", {
    code: "kvkk",
    title: "Aydınlatma",
    notice_kind: "notice",
    text: "Metin",
  });
  add("consent.record", {
    client: client.id,
    notice: notice.id,
    decision: "given",
    given_channel: "verbal",
  });
  /** A charge an institution has its share of. */
  const insure = (name: string, institution: string): string => {
    const holder = clinic.client(name).id;
    add("services.coverage-rule", {
      institution,
      share_kind: "percent",
      rate: 7000,
    });
    add("party.coverage", { client: holder, institution });
    return call<Row>("billing.charge.add", {
      client: holder,
      product: service.id,
      price: tl(1000),
      staff: doctor,
    }).id;
  };
  const insured = insure("Nur Ak", insurer);
  add("commission.rule", { name: "Pay", rate: 3000 });

  const visit = call<Row>("calendar.book", {
    client: client.id,
    service: service.id,
    staff: doctor,
    startsAt: `${DAY}T16:00`,
  }).id;
  call("plans.entitlement.grant", {
    client: client.id,
    service: service.id,
    source: "report",
    amount: 10,
    from: DAY,
    to: null,
  });
  const [encounter = ""] = call<{ ids: string[] }>("encounters.open", {
    client: client.id,
    staff: doctor,
    kind: "Muayene",
  }).ids;
  call("encounters.save", {
    encounter,
    version: 1,
    diagnoses: [{ text: "Hipertansiyon", chronicGroup: "Hipertansiyon" }],
  });
  call("encounters.close", { encounter, services: [{ service: service.id }] });
  const charge = call<Row>("billing.charge.add", {
    client: client.id,
    product: service.id,
    price: tl(1000),
    staff: doctor,
  }).id;
  for (const method of ["cash", "card"])
    call("billing.collect", { account, amount: tl(300), method });
  const plan = add("plans.plan", {
    client: client.id,
    title: "Plan",
    plan_kind: "treatment",
    staff: doctor,
  }).id;
  const item = add("plans.item", { plan, service: service.id, quantity: 1 }).id;
  call("plans.present", { plan });
  call("plans.decide", { plan, items: [{ item, decision: "accepted" }] });
  call("followups.add", { client: client.id, dueOn: DAY, detail: "Kontrol" });
  const group = clinic.list("catalog.group").rows[0]?.id;
  const goods = Array.from(
    { length: PRODUCTS },
    (_, at) =>
      add("catalog.product", {
        name: `Aşı ${String(at)}`,
        group,
        track_lots: true,
        critical: at % 100 === 0 ? 90_000_000 : 0,
      }).id
  );
  call("stock.receive", {
    lines: goods.map((product, at) => ({
      product,
      quantity: 10_000_000,
      unitPrice: 11_000,
      lot: `L${String(at)}`,
      // A few run out soon.
      expiresOn: at % 100 === 0 ? "2027-01-10" : "2029-01-10",
    })),
  });
  call("stock.consume", {
    client: client.id,
    product: goods[0] as string,
    quantity: 10_000,
  });
  const month = { startsOn: "2026-12-01", endsOn: "2026-12-31" };
  call("commission.period.compute", month);

  const { contact_id: contact } = one<{ contact_id: string }>(
    `SELECT contact_id FROM practice_client WHERE id = '${client.id}'`
  );
  const pack = one("SELECT id FROM entitlement_package").id;
  const usage = one("SELECT id FROM practice_usage").id;
  const line = one("SELECT id FROM commission_line").id;
  const period = one("SELECT id FROM commission_period").id;
  const measure = add("forms.measure-type", { name: "Kilo", code: "kilo" }).id;
  const worker = `CASE WHEN k % ${String(SELDOM)} = 0 THEN '${seldom}'
    ELSE json_extract('${JSON.stringify(staff)}', '$[' || (k % 6) || ']') END`;
  /** The copies of rows that hang on one another, by the first of them. */
  const of = (id: string): string => `t.id = '${id}'`;

  raw.exec("PRAGMA foreign_keys = OFF; BEGIN");
  const opened = `(k * 7) % ${String(DAYS)} + 1`;
  copy(
    "practice_client",
    of(client.id),
    {
      ...WRITTEN,
      id: keyed("id"),
      contact_id: keyed("contact_id"),
      account_id: keyed("account_id"),
      display_name: "'Kişi ' || k || ' Demir'",
      display_name_sort: "'kişi ' || printf('%08d', k)",
      search: "'kisi ' || k || ' demir'",
      file_no: "'D' || k",
      file_no_key: "'d' || k",
      first_contact_at: "NULL",
    },
    CLIENTS,
    opened
  );
  copy(
    "party_contact",
    of(contact),
    {
      ...WRITTEN,
      id: keyed("id"),
      code: "'K' || k",
      code_key: "'k' || k",
      name: "'Kişi ' || k || ' Demir'",
      name_key: "'kişi ' || k || ' demir'",
      name_sort: "'kişi ' || printf('%08d', k)",
      search: "'kisi ' || k || ' demir'",
    },
    CLIENTS,
    opened
  );
  copy(
    "party_account",
    of(account),
    {
      ...WRITTEN,
      id: keyed("id"),
      contact_id: keyed("contact_id"),
      code: "'H' || k",
      code_key: "'h' || k",
      name: "'Kişi ' || k || ' Demir'",
      search: "'kisi ' || k || ' demir'",
    },
    CLIENTS,
    opened
  );
  copy(
    "privacy_consent",
    `t.contact_id = '${contact}'`,
    {
      ...WRITTEN,
      id: keyed("id"),
      contact_id: keyed("contact_id"),
      decision: "CASE WHEN k % 500 = 0 THEN 'refused' ELSE t.decision END",
      decided_at: moved("decided_at"),
    },
    CLIENTS,
    opened
  );
  const { source } = one<{ source: string }>(
    `SELECT source_id AS source FROM practice_appointment WHERE id = '${visit}'`
  );
  const hour = (column: string): string => `substr(${moved(column)}, 1, 16)`;
  const times = { starts_at: hour("starts_at"), ends_at: hour("ends_at") };
  copy("scheduling_appointment", of(source), {
    ...WRITTEN,
    ...times,
    id: keyed("id"),
    status: "CASE k % 9 WHEN 0 THEN 'no_show' ELSE 'done' END",
  });
  copy("scheduling_allocation", `t.owner_id = '${source}'`, {
    ...times,
    id: keyed("id"),
    owner_id: keyed("owner_id"),
  });
  copy("practice_appointment", of(visit), {
    ...WRITTEN,
    id: keyed("id"),
    source_id: keyed("source_id"),
    client_id: whose(client.id),
  });
  copy("practice_encounter", of(encounter), {
    ...WRITTEN,
    id: keyed("id"),
    client_id: whose(client.id),
    staff_id: worker,
    started_at: moved("started_at"),
    seen_on: dayOf("seen_on"),
    closed_at: moved("closed_at"),
  });
  copy("practice_diagnosis", `t.encounter_id = '${encounter}'`, {
    ...WRITTEN,
    id: keyed("id"),
    encounter_id: keyed("encounter_id"),
    text: "'Tanı ' || (k % 40)",
  });
  raw.exec(`INSERT INTO practice_measurement (id, version, created_at, updated_at, client_id,
      encounter_id, measure_type_id, qualifier, value, measured_on)
    SELECT id, 1, created_at, updated_at, client_id, id, '${measure}', '', 700000, seen_on
    FROM practice_encounter`);
  copy("practice_charge", of(charge), {
    ...WRITTEN,
    id: keyed("id"),
    client_id: whose(client.id),
    payer_account_id: whose(account),
    staff_id: worker,
    charged_on: dayOf("charged_on"),
    source_id: "k",
  });
  const share = (own: string): string =>
    `CASE WHEN k % 3 = 0 THEN t.total * 7 / 10 ELSE ${own} END`;
  copy("practice_charge_day", `t.charge_id = '${charge}'`, {
    ...WRITTEN,
    id: keyed("id"),
    charge_id: keyed("charge_id"),
    changed_on: dayOf("changed_on"),
    staff_id: worker,
    institution_account_id: `CASE WHEN k % ${String(SELDOM)} = 0 THEN '${rival}'
      WHEN k % 3 = 0 THEN '${insurer}' END`,
    institution_share: share("t.institution_share"),
  });
  copy("party_movement", `t.source_id = '${charge}'`, {
    ...WRITTEN,
    id: keyed("id"),
    account_id: whose(account),
    source_id: keyed("source_id"),
    date: dayOf("date"),
    due_date: dayOf("due_date"),
  });
  copy(
    "party_movement",
    `t.source_id = '${insured}' AND t.account_id = '${insurer}'`,
    {
      ...WRITTEN,
      id: keyed("id"),
      source_id: `substr('${charge}', 1, 28) || printf('%08d', k * 3)`,
      date: dayOf("date"),
      due_date: dayOf("due_date"),
    },
    ALL / 3,
    `(k * 3 - 1) / ${String(WORKS)} + 1`
  );
  raw.exec(`INSERT OR IGNORE INTO party_open_item (movement_id, account_id, currency, open_amount, side, date, due_date, kind)
    SELECT id, account_id, currency, amount, side, date, due_date, kind FROM party_movement
    WHERE source_type = 'practice.charge' AND source_id <> '${charge}'
      AND CAST(substr(id, -8) AS INTEGER) % 10 = 0`);
  copy("treasury_movement", "t.party_account_id IS NOT NULL", {
    ...WRITTEN,
    id: keyed("id"),
    number: "t.number || '-' || k",
    date: dayOf("date"),
    party_account_id: whose(account),
    party_name: `'Kişi ' || (k % ${String(CLIENTS)} + 1) || ' Demir'`,
    party_movement_id: "NULL",
  });
  // Few are paid by transfer.
  raw.exec(`UPDATE treasury_movement SET method = 'wire_transfer'
    WHERE rowid % ${String(SELDOM)} = 0`);
  const plans = ALL / 5;
  copy(
    "practice_plan",
    of(plan),
    {
      ...WRITTEN,
      id: keyed("id"),
      client_id: whose(client.id),
      staff_id: worker,
      presented_on: dayOf("presented_on"),
    },
    plans,
    `(k - 1) * 5 / ${String(WORKS)} + 1`
  );
  copy("practice_plan_item", of(item), {
    ...WRITTEN,
    id: keyed("id"),
    plan_id: keyed("plan_id", "(k - 1) / 5 + 1"),
    status: "CASE k % 4 WHEN 0 THEN 'declined' ELSE t.status END",
    reason: "CASE k % 4 WHEN 0 THEN 'Pahalı' ELSE t.reason END",
    remind_on: `CASE k % 4 WHEN 0 THEN '${DAY}' ELSE t.remind_on END`,
  });
  copy("practice_plan_item_decision_day", `t.plan_item_id = '${item}'`, {
    ...WRITTEN,
    id: keyed("id"),
    plan_item_id: keyed("plan_item_id"),
    staff_id: worker,
    changed_on: dayOf("changed_on"),
  });
  raw.exec(`INSERT INTO practice_lab_order (id, version, created_at, updated_at, client_id, plan_item_id,
      lab_account_id, work_type, sent_on, expected_on, returned_on, cost, status)
    SELECT i.id, 1, i.created_at, i.updated_at, p.client_id, i.id, '${rival}', 'Kron', p.presented_on,
      p.presented_on, p.presented_on, 20000,
      CASE WHEN i.rowid % ${String(SELDOM)} = 0 THEN 'cancelled' ELSE 'returned' END
    FROM practice_plan_item i JOIN practice_plan p ON p.id = i.plan_id WHERE i.rowid % 5 = 0`);
  copy(
    "reminder_followup",
    `t.subject_id = '${client.id}' AND t.detail = 'Kontrol'`,
    {
      ...WRITTEN,
      id: keyed("id"),
      subject_id: whose(client.id),
      due_on: dayOf("due_on"),
      next_on: dayOf("next_on"),
    }
  );
  copy(
    "entitlement_package",
    of(pack),
    {
      ...WRITTEN,
      id: keyed("id"),
      owner_id: whose(client.id),
      source_id: "k",
      source_key: "k",
      starts_on: dayOf("starts_on"),
    },
    CLIENTS,
    `(k - 1) * 10 / ${String(WORKS)} + 1`
  );
  const right = {
    ...WRITTEN,
    id: keyed("id"),
    operation_id: keyed("operation_id"),
    occurred_on: dayOf("occurred_on"),
    movement_key: "t.movement_key || k",
  };
  copy(
    "entitlement_movement",
    `t.package_id = '${pack}' AND t.kind = 'grant'`,
    { ...right, package_id: keyed("package_id") },
    CLIENTS,
    `(k - 1) * 10 / ${String(WORKS)} + 1`
  );
  copy(
    "entitlement_movement",
    `t.package_id = '${pack}' AND t.kind = 'consume'`,
    {
      ...right,
      package_id: keyed("package_id", "(k - 1) / 10 + 1"),
      source_id:
        "substr(t.source_id, 1, 28) || printf('%08d', k) || substr(t.source_id, 37)",
    }
  );
  const months = Math.ceil(DAYS / 28);
  copy(
    "commission_period",
    of(period),
    {
      ...WRITTEN,
      id: keyed("id"),
      starts_on: "date(t.starts_on, '-' || k || ' months')",
      ends_on: "date(t.starts_on, '-' || (k - 1) || ' months', '-1 day')",
      label: "strftime('%Y-%m', t.starts_on, '-' || k || ' months')",
      status: "'approved'",
    },
    months
  );
  copy("commission_line", of(line), {
    ...WRITTEN,
    id: keyed("id"),
    period_id: keyed("period_id", `(k - 1) / ${String(WORKS * 28)} + 1`),
    source_id: keyed("source_id"),
    job_id: keyed("job_id"),
    staff_id: worker,
    date: dayOf("date"),
  });
  copy("practice_usage", of(usage), {
    ...WRITTEN,
    id: keyed("id"),
    client_id: whose(client.id),
    used_on: dayOf("used_on"),
  });
  raw.exec("CREATE TEMP TABLE lots AS SELECT id FROM stock_lot");
  copy("stock_movement", `t.source_id = '${usage}'`, {
    ...WRITTEN,
    id: keyed("id"),
    source_id: keyed("source_id"),
    date: dayOf("date"),
    lot_id: `(SELECT id FROM lots WHERE lots.rowid = k % ${String(PRODUCTS)} + 1)`,
  });
  raw.exec("COMMIT; PRAGMA foreign_keys = ON");
  return { seldom, never };
};

type Definition = ReturnType<typeof practiceReports>[number];
type Page = { readonly rows: readonly unknown[]; readonly total?: number };

it("opens every report at once, whatever is asked of it", () => {
  const clinic = openPractice();
  const { never, seldom } = fill(clinic);
  const someone = `Kişi ${String(CLIENTS - 1)}`;
  /** The filters that leave few rows of a report, or none. */
  const FEW: Readonly<Record<string, readonly Values[]>> = {
    "cash-day": [
      { method: "wire_transfer" },
      { account: someone },
      { account: "Kimse Yok" },
    ],
    revenue: [{ staff: seldom }, { staff: never }],
    debtors: [{ search: someone }, { overdue_only: true }],
    commissions: [{ staff: seldom }, { staff: never }],
    "plan-decisions": [{ staff: seldom }, { staff: never }],
    entitlements: [{ state: "Süresi doldu" }, { state: "Bitti" }],
    diagnoses: [{ staff: seldom }, { staff: never }],
    measurements: [{ search: someone }, { search: "Kimse Yok" }],
    stock: [{ is_critical: true }],
    lots: [{ state: "soon" }, { state: "expired" }],
    labwork: [{ status: "cancelled" }, { status: "sent" }],
    consents: [{ state: "refused" }, { state: "withdrawn" }],
  };
  /** A search that leaves nobody out: as long as every day there is. */
  const WIDE: Readonly<Record<string, Values>> = {
    "cash-day": { account: "Kişi" },
    measurements: { search: "Kişi" },
  };
  const slow: string[] = [];
  const empty: string[] = [];
  const ask = (
    report: Definition,
    grouping: string | null,
    name: string,
    filters: Values
  ): void => {
    const ms: number[] = [];
    let page: Page = { rows: [] };
    for (let turn = 0; turn < 3; turn += 1) {
      const from = spent();
      page = clinic.call<Page>("dashboard.report.page", {
        id: report.id,
        request: { filters, grouping },
      });
      ms.push(spent() - from);
    }
    const [, middle = 0] = ms.toSorted((a, b) => a - b);
    const line = `${report.id} (${grouping ?? "satır satır"}, ${name}): ${middle.toFixed(0)} ms, ${String(page.total)}`;
    if (process.env["REPORT_TIMES"] !== undefined)
      appendFileSync(process.env["REPORT_TIMES"], `${line}\n`);
    if (
      middle >
      (name === "her gün" || name.endsWith("herkesi bulan arama")
        ? HISTORY_MS
        : PAGE_MS)
    )
      slow.push(line);
    if (name === "her gün" && page.rows.length === 0) empty.push(line);
  };
  const reports = practiceReports(String);
  // A search begins from who is searched for: it finds what reading every row finds.
  const { db } = clinic.engine().data;
  {
    const { source } = reports.find(
      ({ id }) => id === "measurements"
    ) as Definition;
    const rows = (asked: Values, words: readonly string[]): string => {
      const { params = [], sql } =
        typeof source === "string" ? { sql: source } : source(asked as never);
      return JSON.stringify(
        db
          .prepare(
            `SELECT * FROM (${sql}) r WHERE ${words.map(() => `(' ' || r.search) LIKE ?`).join(" AND ")} ORDER BY r.id`
          )
          .all(...params, ...words.map((word) => `% ${word}%`))
      );
    };
    for (const words of [
      someone.toLowerCase().replace("ş", "s").replace("ı", "i").split(" "),
      ["kisi", "1"],
      ["ayse"],
      ["kimse", "yok"],
    ]) {
      const every = rows({}, words);
      expect(every === "[]").toBe(words[0] === "kimse");
      expect(rows({ search: words.join(" ") }, words) === every).toBe(true);
    }
  }
  for (const report of reports) {
    const first = initialValues(report, DAY) as Values;
    const always = Object.fromEntries(
      Object.entries(first).map(([key, value]) => [
        key,
        typeof value === "object" && value !== null && "from" in value
          ? { ...value, from: "2010-01-01", to: DAY }
          : value,
      ])
    );
    const groupings = [null, ...(report.groupings ?? []).map(({ key }) => key)];
    const wide = WIDE[report.id];
    for (const grouping of groupings) {
      ask(report, grouping, "kendi süresi", first);
      ask(report, grouping, "her gün", always);
      if (wide !== undefined)
        ask(report, grouping, "her gün, herkesi bulan arama", {
          ...always,
          ...wide,
        });
      for (const few of FEW[report.id] ?? []) {
        const [value] = Object.values(few);
        ask(report, grouping, `kendi süresi, ${String(value)}`, {
          ...first,
          ...few,
        });
        ask(report, grouping, `her gün, ${String(value)}`, {
          ...always,
          ...few,
        });
      }
    }
  }

  for (const [channel, input] of [
    ...ALL_RECORDS.map(
      ({ channel: each }) => [`${each}:list`, { limit: 50 }] as const
    ),
    ["treasury.movements", { limit: 50 }],
    ["followups.list", { limit: 50 }],
    ["party.account.debtors", { institutions: false, limit: 50 }],
    ["dashboard.bar", undefined],
  ] as const) {
    const ms = [1, 2, 3].map(() => {
      const from = spent();
      clinic.call(channel, input);
      return spent() - from;
    });
    const [, middle = 0] = ms.toSorted((a, b) => a - b);
    const line = `${channel}: ${middle.toFixed(0)} ms`;
    if (process.env["REPORT_TIMES"] !== undefined)
      appendFileSync(process.env["REPORT_TIMES"], `${line}\n`);
    if (middle > LIST_MS) slow.push(line);
  }

  expect(empty).toEqual([]);
  expect(slow).toEqual([]);
}, 900_000);
