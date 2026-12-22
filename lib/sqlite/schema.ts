import { defineTable } from "@handijitcom/data";
import type { ColumnSpec, TableDefinition } from "@handijitcom/data";
import {
  COMMON_COLUMNS_SQL,
  liveUniqueIndexSql,
  SEARCH_COLUMN_SQL,
} from "@handijitcom/data/sqlite";
import { settingTable } from "@handijitcom/engine-kit/sqlite";

/** The engine's catalog short name and its tables' prefix (engine document section 1). */
const ENGINE = Object.freeze({ name: "practice", prefix: "practice_" });

const SETTING = settingTable(ENGINE.prefix);

/**
 * One column written once: its SQL (`$` stands for its name) and its declaration for the store.
 * The table's SQL and its `defineTable` declaration are both made from it, so they never differ.
 */
type Column = { readonly sql: string; readonly spec: ColumnSpec };

const text: Column = {
  sql: "TEXT NOT NULL DEFAULT ''",
  spec: { type: "text" },
};
const required: Column = {
  sql: "TEXT NOT NULL CHECK ($ <> '')",
  spec: { type: "text" },
};
const instant: Column = { sql: "TEXT NOT NULL", spec: { type: "instant" } };
const optionalInstant: Column = {
  sql: "TEXT",
  spec: { type: "instant", nullable: true },
};
const day: Column = {
  sql: "TEXT NOT NULL CHECK (length($) = 10)",
  spec: { type: "date" },
};
const optionalDay: Column = {
  sql: "TEXT CHECK (length($) = 10)",
  spec: { type: "date", nullable: true },
};
const list: Column = {
  sql: "TEXT NOT NULL DEFAULT '[]'",
  spec: { type: "json" },
};
const object: Column = {
  sql: "TEXT NOT NULL DEFAULT '{}'",
  spec: { type: "json" },
};
const optionalId: Column = {
  sql: "TEXT",
  spec: { type: "id", nullable: true },
};
const anyId: Column = { sql: "TEXT NOT NULL", spec: { type: "id" } };

/** The folded key of a text column, unique among live rows (its index is in `unique`). */
const key = (of: string): Column => ({
  sql: "TEXT NOT NULL",
  spec: { type: "text", businessKey: of },
});
/** The Turkish sort key of a name (`sortKeyTr`). */
const sortText: Column = { sql: "TEXT NOT NULL", spec: { type: "text" } };
const flag = (): Column => ({
  sql: "INTEGER NOT NULL DEFAULT 0 CHECK ($ IN (0,1))",
  spec: { type: "boolean" },
});
const whole = (check = "$ >= 0", initial?: number): Column => ({
  sql: `INTEGER NOT NULL${initial === undefined ? "" : ` DEFAULT ${initial}`} CHECK (${check})`,
  spec: { type: "integer" },
});
const optionalWhole = (check = "$ >= 0"): Column => ({
  sql: `INTEGER CHECK (${check})`,
  spec: { type: "integer", nullable: true },
});
const scaled = (scale: NonNullable<ColumnSpec["scale"]>): Column => ({
  sql: "INTEGER NOT NULL DEFAULT 0 CHECK ($ >= 0)",
  spec: { type: "integer", scale },
});
const optionalScaled = (scale: NonNullable<ColumnSpec["scale"]>): Column => ({
  sql: "INTEGER CHECK ($ >= 0)",
  spec: { type: "integer", scale, nullable: true },
});
/** A measured value or its limit: a temperature is below zero too. */
const optionalSigned: Column = {
  sql: "INTEGER",
  spec: { type: "integer", scale: "qty4", nullable: true },
};
const quantity: Column = {
  sql: "INTEGER NOT NULL CHECK ($ > 0)",
  spec: { type: "integer", scale: "qty4" },
};
const ref = (table: string): Column => ({
  sql: `TEXT NOT NULL REFERENCES ${table} (id)`,
  spec: { type: "id", references: table },
});
const optionalRef = (table: string): Column => ({
  sql: `TEXT REFERENCES ${table} (id)`,
  spec: { type: "id", references: table, nullable: true },
});
const choice = (values: readonly string[], initial?: string): Column => ({
  sql: `TEXT NOT NULL${initial === undefined ? "" : ` DEFAULT '${initial}'`} CHECK ($ IN (${values.map((value) => `'${value}'`).join(",")}))`,
  spec: { type: "text" },
});
const optionalChoice = (values: readonly string[]): Column => ({
  sql: `TEXT CHECK ($ IN (${values.map((value) => `'${value}'`).join(",")}))`,
  spec: { type: "text", nullable: true },
});

type Table = {
  readonly class?: "main" | "ledger";
  readonly columns: Readonly<Record<string, Column>>;
  readonly search?: readonly string[];
  /** Unique among live rows. */
  readonly unique?: readonly (readonly string[])[];
  readonly index?: readonly (readonly string[])[];
  readonly checks?: readonly string[];
  /** An index of its own condition; `$` stands for the table. */
  readonly raw?: readonly string[];
};

/** Section 3.1's tables in its order, by the module that writes them. */
const TABLES = {
  // party
  client: {
    columns: {
      kind: choice(["person", "animal"]),
      // A person's own card; an animal's owner.
      contact_id: optionalRef("party_contact"),
      display_name: required,
      display_name_sort: sortText,
      file_no: required,
      file_no_key: key("file_no"),
      birth_date: optionalDay,
      sex: optionalChoice(["female", "male", "other", "unknown"]),
      status: choice(["prospect", "active", "passive", "deceased"], "active"),
      source: text,
      first_contact_at: optionalInstant,
      alert_note: text,
      account_id: optionalRef("party_account"),
      primary_staff_id: optionalRef("employee_staff"),
      // The user's own fields (domain-custom-field): each record keeps its own values.
      custom_json: object,
      custom_search: text,
    },
    search: ["display_name", "file_no", "custom_search"],
    unique: [["file_no_key"]],
    index: [["status"], ["contact_id"], ["display_name_sort"]],
    checks: ["kind <> 'person' OR contact_id IS NOT NULL"],
    // One file per person; an owner has as many animals as there are.
    raw: [
      "CREATE UNIQUE INDEX $_person_idx ON $ (contact_id) WHERE kind = 'person' AND deleted_at IS NULL",
    ],
  },
  client_group: {
    columns: {
      kind: choice(["couple", "family", "group"]),
      name: required,
      name_sort: sortText,
    },
    search: ["name"],
  },
  client_group_member: {
    columns: {
      group_id: ref("practice_client_group"),
      client_id: ref("practice_client"),
      joined_on: day,
      left_on: optionalDay,
    },
    unique: [["group_id", "client_id"]],
    index: [["client_id"]],
  },
  coverage: {
    columns: {
      client_id: ref("practice_client"),
      institution_account_id: ref("party_account"),
      policy_no: text,
      valid_from: optionalDay,
      valid_to: optionalDay,
      note: text,
    },
    search: ["policy_no"],
    index: [["client_id"], ["institution_account_id"]],
    checks: [
      "valid_from IS NULL OR valid_to IS NULL OR valid_from <= valid_to",
    ],
  },
  // services
  service: {
    columns: {
      product_id: ref("product_product"),
      duration_min: whole("$ BETWEEN 5 AND 1440"),
      prep_min: whole("$ >= 0", 0),
      resource_needs_json: list,
      consumables_json: list,
      followup_rule_id: optionalId,
      // What the doctor completes on the consent form, by its topic (PROCEDURE_TOPICS).
      consent_json: object,
      checklist_json: list,
      discipline: text,
    },
    unique: [["product_id"]],
  },
  coverage_rule: {
    columns: {
      institution_account_id: ref("party_account"),
      service_id: optionalRef("practice_service"),
      kind: choice(["percent", "fixed", "excluded"]),
      value: optionalWhole(),
    },
    raw: [
      "CREATE UNIQUE INDEX $_scope_idx ON $ (institution_account_id, coalesce(service_id, '')) WHERE deleted_at IS NULL",
    ],
    checks: [
      "(kind = 'excluded') = (value IS NULL)",
      "kind <> 'percent' OR value <= 10000",
    ],
  },
  // An institution's price list: domain-product's list, and whose it is.
  price_list: {
    columns: {
      price_list_id: ref("product_price_list"),
      institution_account_id: ref("party_account"),
    },
    unique: [["price_list_id"]],
    index: [["institution_account_id"]],
  },
  package: {
    columns: {
      product_id: ref("product_product"),
      service_id: ref("practice_service"),
      sessions: whole("$ >= 1"),
      valid_days: optionalWhole("$ >= 1"),
    },
    unique: [["product_id"]],
    index: [["service_id"]],
  },
  // plans
  plan: {
    columns: {
      client_id: ref("practice_client"),
      kind: choice(["treatment", "protocol", "iep", "diet", "therapy"]),
      title: required,
      revision: whole("$ >= 1", 1),
      previous_id: optionalRef("practice_plan"),
      staff_id: optionalRef("employee_staff"),
      status: choice([
        "draft",
        "presented",
        "partially_accepted",
        "accepted",
        "in_progress",
        "completed",
        "declined",
        "superseded",
      ]),
      presented_on: optionalDay,
      decided_on: optionalDay,
      decline_reason: text,
      revision_reason: text,
      valid_to: optionalDay,
    },
    search: ["title"],
    index: [["client_id", "status"], ["staff_id"]],
    checks: [
      "status <> 'declined' OR decline_reason <> ''",
      "revision = 1 OR revision_reason <> ''",
    ],
  },
  plan_item: {
    columns: {
      plan_id: ref("practice_plan"),
      service_id: ref("practice_service"),
      phase: text,
      stage_chain_json: list,
      stage_index: whole("$ >= 0", 0),
      attributes_json: object,
      quantity: whole("$ >= 1", 1),
      unit_price: scaled("kurus"),
      discount: scaled("kurus"),
      status: choice([
        "planned",
        "accepted",
        "declined",
        "postponed",
        "in_progress",
        "done",
        "cancelled",
      ]),
      reason: text,
      remind_on: optionalDay,
      sort_order: whole("$ >= 0", 0),
    },
    index: [["plan_id"], ["status", "remind_on"]],
    checks: [
      "status NOT IN ('declined','postponed') OR (reason <> '' AND remind_on IS NOT NULL)",
    ],
  },
  goal: {
    columns: {
      plan_id: ref("practice_plan"),
      parent_id: optionalRef("practice_goal"),
      level: choice(["long", "short", "target"]),
      text: required,
      criterion: text,
      status: choice(["open", "achieved", "dropped"], "open"),
      progress_pct: whole("$ BETWEEN 0 AND 100", 0),
    },
    index: [["plan_id"]],
  },
  // calendar
  appointment: {
    columns: {
      source_type: choice(["scheduling.appointment", "scheduling.session"]),
      source_id: anyId,
      client_id: optionalRef("practice_client"),
      group_id: optionalRef("practice_client_group"),
      service_id: ref("practice_service"),
      plan_item_id: optionalRef("practice_plan_item"),
      kind: choice(["normal", "home_visit", "overnight"], "normal"),
      address: text,
      confirmed_at: optionalInstant,
      cancel_class: optionalChoice(["on_time", "late"]),
    },
    unique: [["source_type", "source_id"]],
    index: [["client_id"], ["group_id"]],
    checks: [
      "(client_id IS NULL) <> (group_id IS NULL)",
      "kind <> 'home_visit' OR address <> ''",
    ],
  },
  waitlist: {
    columns: {
      client_id: ref("practice_client"),
      service_id: ref("practice_service"),
      staff_id: optionalRef("employee_staff"),
      wanted_from: optionalDay,
      wanted_to: optionalDay,
      preference_json: object,
      status: choice(["open", "offered", "booked", "closed"], "open"),
      appointment_id: optionalRef("practice_appointment"),
      note: text,
    },
    index: [["status", "service_id"], ["client_id"]],
  },
  // encounters
  encounter: {
    columns: {
      client_id: ref("practice_client"),
      group_id: optionalRef("practice_client_group"),
      staff_id: ref("employee_staff"),
      appointment_id: optionalRef("practice_appointment"),
      reception_id: optionalId,
      kind: required,
      discipline: text,
      started_at: instant,
      closed_at: optionalInstant,
      locked_at: optionalInstant,
      complaint: text,
      findings: text,
      private_note: text,
      shareable_summary: text,
      next_control_on: optionalDay,
      status: choice(["open", "closed", "cancelled"]),
    },
    index: [
      ["client_id", "started_at"],
      ["staff_id", "started_at"],
    ],
  },
  encounter_addendum: {
    class: "ledger",
    columns: {
      encounter_id: ref("practice_encounter"),
      text: required,
      reason: {
        sql: "TEXT NOT NULL CHECK (length($) >= 3)",
        spec: { type: "text" },
      },
      staff_id: ref("employee_staff"),
    },
    index: [["encounter_id"]],
  },
  diagnosis: {
    columns: {
      encounter_id: ref("practice_encounter"),
      code_system: choice(["icd10", "free"], "free"),
      code: text,
      text: required,
      rank: choice(["primary", "secondary"], "primary"),
      chronic_group: text,
    },
    index: [["encounter_id"], ["code"]],
  },
  medication: {
    columns: {
      encounter_id: ref("practice_encounter"),
      name: required,
      dose: text,
      usage: text,
      duration: text,
      weight_kg: optionalScaled("qty4"),
      computed_dose_json: {
        sql: "TEXT",
        spec: { type: "json", nullable: true },
      },
    },
    index: [["encounter_id"]],
  },
  // forms
  form_profile: {
    columns: {
      template_id: ref("dynamicform_template"),
      // An encounter is not closed until the form is filled.
      required_at_close: flag(),
      // The scores of a scale: a name and a formula over the form's field codes.
      scores_json: list,
    },
    unique: [["template_id"]],
  },
  diagnosis_code: {
    columns: {
      code_system: required,
      code: required,
      code_key: key("code"),
      text: required,
      chronic_group: text,
    },
    search: ["code", "text"],
    unique: [["code_system", "code_key"]],
  },
  measure_type: {
    columns: {
      code: required,
      code_key: key("code"),
      name: required,
      name_sort: sortText,
      unit: text,
      min_value: optionalSigned,
      max_value: optionalSigned,
      ref_low: optionalSigned,
      ref_high: optionalSigned,
      formula: text,
      qualifier_json: list,
      source: choice(["user", "sector"], "user"),
    },
    search: ["code", "name"],
    unique: [["code_key"]],
  },
  measurement: {
    columns: {
      client_id: ref("practice_client"),
      encounter_id: optionalRef("practice_encounter"),
      measure_type_id: ref("practice_measure_type"),
      qualifier: text,
      value: {
        sql: "INTEGER NOT NULL",
        spec: { type: "integer", scale: "qty4" },
      },
      measured_on: day,
      out_of_range: flag(),
    },
    index: [["client_id", "measure_type_id", "measured_on"], ["encounter_id"]],
  },
  // labwork
  lab_order: {
    columns: {
      client_id: ref("practice_client"),
      plan_item_id: optionalRef("practice_plan_item"),
      lab_account_id: ref("party_account"),
      work_type: required,
      shade: text,
      sent_on: day,
      expected_on: day,
      returned_on: optionalDay,
      cost: scaled("kurus"),
      status: choice(["sent", "returned", "rework", "cancelled"]),
      trial_appointment_id: optionalRef("practice_appointment"),
    },
    index: [["status", "expected_on"], ["client_id"]],
  },
  // reception
  reception: {
    columns: {
      client_id: ref("practice_client"),
      day,
      queue_no: whole("$ >= 1"),
      staff_id: optionalRef("employee_staff"),
      coverage_id: optionalRef("practice_coverage"),
      appointment_id: optionalRef("practice_appointment"),
      status: choice(["waiting", "in_room", "done", "left"]),
      arrived_at: instant,
    },
    unique: [["day", "queue_no"]],
    index: [["client_id"]],
  },
  // billing
  charge: {
    columns: {
      client_id: ref("practice_client"),
      payer_account_id: ref("party_account"),
      institution_account_id: optionalRef("party_account"),
      product_id: ref("product_product"),
      charged_on: day,
      quantity,
      unit_price: scaled("price4"),
      discount: scaled("kurus"),
      vat_rate: scaled("pct2"),
      total: scaled("kurus"),
      institution_share: scaled("kurus"),
      client_share: scaled("kurus"),
      currency: {
        sql: "TEXT NOT NULL DEFAULT 'TRY' CHECK (length($) BETWEEN 3 AND 8)",
        spec: { type: "text" },
      },
      source_type: required,
      source_id: anyId,
      staff_id: optionalRef("employee_staff"),
      external_kind: text,
      external_no: text,
      external_date: optionalDay,
      status: choice(["live", "cancelled"], "live"),
    },
    index: [["client_id", "charged_on"], ["payer_account_id"]],
    checks: ["institution_share + client_share = total"],
    raw: [
      "CREATE UNIQUE INDEX $_source_idx ON $ (source_type, source_id, product_id) WHERE status = 'live' AND deleted_at IS NULL",
    ],
  },
} as const satisfies Readonly<Record<string, Table>>;

/** A table of the engine by its name without the prefix. */
type PracticeTableName = "setting" | keyof typeof TABLES;

/** A table's `CREATE TABLE` with its indexes. */
const sqlOf = (short: string, table: Table): string => {
  const name = `${ENGINE.prefix}${short}`;
  const lines = [
    COMMON_COLUMNS_SQL,
    ...Object.entries(table.columns).map(
      ([column, { sql }]) => `${column} ${sql.replaceAll("$", column)}`
    ),
    ...(table.search === undefined ? [] : [SEARCH_COLUMN_SQL]),
    ...(table.checks ?? []).map((check) => `CHECK (${check})`),
  ];
  // `_u1`, `_u2` for the unique ones, `_i1` for the rest: a name of its columns gets too long.
  const index = (kind: "i" | "u", position: number): string =>
    `${name}_${kind}${position + 1}_idx`;
  return [
    `CREATE TABLE ${name} (\n  ${lines.join(",\n  ")}\n)`,
    ...(table.unique ?? []).map((columns, position) =>
      liveUniqueIndexSql(index("u", position), name, [...columns])
    ),
    ...(table.raw ?? []).map((statement) => statement.replaceAll("$", name)),
    ...(table.index ?? []).map(
      (columns, position) =>
        `CREATE INDEX ${index("i", position)} ON ${name} (${columns.join(", ")})`
    ),
  ]
    .map((statement) => `${statement};`)
    .join("\n");
};

const declared = (short: string, table: Table): TableDefinition =>
  defineTable({
    name: `${ENGINE.prefix}${short}`,
    prefix: ENGINE.prefix,
    class: table.class ?? "main",
    columns: Object.fromEntries(
      Object.entries(table.columns).map(([column, { spec }]) => [column, spec])
    ),
    ...(table.search === undefined ? {} : { search: table.search }),
  });

const ENTRIES: readonly (readonly [string, Table])[] = Object.entries(TABLES);

/**
 * The engine's tables (engine document section 3.1) as one migration step. Until the engine is
 * published this step may change; once a program has shipped, every change is a new step.
 */
const PRACTICE_SCHEMA_V1_SQL = [
  SETTING.step,
  ...ENTRIES.map(([short, table]) => sqlOf(short, table)),
].join("\n\n");

/** The declarations of the tables by their short name, for the store. */
const PRACTICE_TABLE = Object.freeze({
  setting: SETTING.table,
  ...Object.fromEntries(
    ENTRIES.map(([short, table]) => [short, declared(short, table)])
  ),
}) as Readonly<Record<PracticeTableName, TableDefinition>>;

/** The declarations of the tables, for the undo stack, the sample and the backup. */
const PRACTICE_TABLES: readonly TableDefinition[] = Object.freeze(
  Object.values(PRACTICE_TABLE)
);

const SETTING_TABLE = SETTING.table;

export type { PracticeTableName };
export {
  ENGINE,
  PRACTICE_SCHEMA_V1_SQL,
  PRACTICE_TABLE,
  PRACTICE_TABLES,
  SETTING_TABLE,
};
