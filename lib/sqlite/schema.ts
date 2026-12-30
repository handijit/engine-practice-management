import type { TableDefinition } from "@handijitcom/data";
import {
  ANIMAL_SPECIES,
  NEUTERED,
} from "@handijitcom/engine-practice-management";
import {
  column,
  defineSchema,
  defineTables,
} from "@handijitcom/engine-kit/sqlite";
import type { SchemaTable } from "@handijitcom/engine-kit/sqlite";

/** The engine's catalog short name and its tables' prefix (engine document section 1). */
const ENGINE = Object.freeze({ name: "practice", prefix: "practice_" });

const {
  anyId,
  choice,
  day,
  flag,
  instant,
  key,
  list,
  object,
  optionalChoice,
  optionalDay,
  optionalId,
  optionalInstant,
  optionalRef,
  optionalSigned,
  optionalWhole,
  quantity,
  ref,
  required,
  scaled,
  signed,
  sortText,
  text,
  whole,
} = column;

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
      // An animal's own, as its chip and its passport name it.
      species: optionalChoice(ANIMAL_SPECIES.map(({ value }) => value)),
      breed: text,
      neutered: optionalChoice(NEUTERED.map(({ value }) => value)),
      color: text,
      microchip: text,
      passport_no: text,
      account_id: optionalRef("party_account"),
      primary_staff_id: optionalRef("employee_staff"),
      // The user's own fields (domain-custom-field): each record keeps its own values.
      custom_json: object,
      custom_search: text,
    },
    search: [
      "display_name",
      "file_no",
      "custom_search",
      "microchip",
      "passport_no",
    ],
    unique: [["file_no_key"]],
    index: [["status"], ["contact_id"], ["display_name_sort"]],
    checks: ["kind <> 'person' OR contact_id IS NOT NULL"],
    // One file per person; an owner has as many animals as there are.
    raw: [
      "CREATE UNIQUE INDEX $_person_idx ON $ (contact_id) WHERE kind = 'person' AND deleted_at IS NULL",
      "CREATE UNIQUE INDEX $_microchip_idx ON $ (microchip) WHERE microchip <> '' AND deleted_at IS NULL",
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
      // The stages an item of a plan with this service goes through, in order.
      stage_chain_json: list,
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
    index: [["client_id", "status"], ["staff_id"], ["presented_on"]],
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
      done_on: optionalDay,
      sort_order: whole("$ >= 0", 0),
    },
    index: [["plan_id"], ["status", "remind_on"], ["done_on"]],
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
      // When each file was last told it is coming, by the file's id.
      reminded_json: object,
      cancel_class: optionalChoice(["on_time", "late"]),
      // Why somebody did not come: `who`, or in a group by the file's id.
      absences_json: object,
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
      // The practice's day it began on: an instant's own day is another one at night.
      seen_on: day,
      closed_at: optionalInstant,
      locked_at: optionalInstant,
      complaint: text,
      findings: text,
      private_note: text,
      shareable_summary: text,
      next_control_on: optionalDay,
      // What was done, as the closing step said it: the reopening gives it back.
      services_json: list,
      status: choice(["open", "closed", "cancelled"]),
    },
    index: [
      ["client_id", "started_at"],
      ["staff_id", "started_at"],
      ["appointment_id"],
      ["seen_on"],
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
    index: [["code_key"]],
  },
  measure_type: {
    columns: {
      code: required,
      code_key: key("code"),
      name: required,
      name_sort: sortText,
      kind: choice(["measure", "lab"], "measure"),
      unit: text,
      min_value: optionalSigned("qty4"),
      max_value: optionalSigned("qty4"),
      ref_low: optionalSigned("qty4"),
      ref_high: optionalSigned("qty4"),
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
      value: signed("qty4"),
      measured_on: day,
      // The range its laboratory wrote beside it; only shown, never compared.
      ref_low: optionalSigned("qty4"),
      ref_high: optionalSigned("qty4"),
    },
    index: [
      ["client_id", "measure_type_id", "measured_on"],
      ["encounter_id"],
      ["measured_on"],
    ],
  },
  // stock
  usage: {
    columns: {
      client_id: ref("practice_client"),
      encounter_id: optionalRef("practice_encounter"),
      product_id: ref("product_product"),
      quantity,
      used_on: day,
      staff_id: optionalRef("employee_staff"),
      status: choice(["live", "reversed"], "live"),
      // Written as the encounter closed: its reopening puts these back, and only these.
      at_close: flag(),
    },
    index: [["client_id"], ["encounter_id"], ["product_id", "used_on"]],
  },
  goods_receipt: {
    columns: {
      supplier_account_id: optionalRef("party_account"),
      received_on: day,
      document_no: text,
      total: scaled("kurus"),
      note: text,
      status: choice(["live", "reversed"], "live"),
    },
    index: [["received_on"], ["supplier_account_id"]],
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
    index: [["status", "expected_on"], ["client_id"], ["sent_on"]],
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
      currency: column.currency,
      source_type: required,
      source_id: anyId,
      staff_id: optionalRef("employee_staff"),
      external_kind: text,
      external_no: text,
      external_date: optionalDay,
      status: choice(["live", "cancelled"], "live"),
      // What of the client's share is paid by the instalments of a payment plan.
      plan_id: optionalRef("billingschedule_plan"),
      planned_share: scaled("kurus"),
    },
    index: [
      ["charged_on"],
      ["client_id", "charged_on"],
      ["payer_account_id"],
      ["plan_id"],
    ],
    checks: [
      "institution_share + client_share = total",
      "planned_share <= client_share",
      "(plan_id IS NULL) = (planned_share = 0)",
    ],
    raw: [
      "CREATE UNIQUE INDEX $_source_idx ON $ (source_type, source_id, product_id) WHERE status = 'live' AND deleted_at IS NULL",
    ],
  },
} as const satisfies Readonly<Record<string, SchemaTable>>;

/** A table of the engine by its name without the prefix. */
type PracticeTableName =
  | "plan_item_decision_day"
  | "setting"
  | keyof typeof DAY_TABLES
  | keyof typeof LATER_TABLES
  | keyof typeof TABLES;

/**
 * The engine's tables (engine document section 3.1) as one migration step. Until the engine is
 * published this step may change; once a program has shipped, every change is a new step.
 */
const SCHEMA = defineSchema(ENGINE.prefix, TABLES);
const PRACTICE_SCHEMA_V1_SQL = SCHEMA.sql;

/** The tables of the second step: a program has shipped with the first. */
const LATER_TABLES = {
  // stock: the VAT in a delivery's prices, a row for each rate, as the supplier's paper has it
  goods_vat: {
    columns: {
      goods_receipt_id: ref("practice_goods_receipt"),
      rate: scaled("pct2"),
      amount: scaled("kurus"),
    },
    unique: [["goods_receipt_id", "rate"]],
  },
  // billing: what each day wrote of a charge; a later change is its difference, on its own day
  charge_day: {
    columns: {
      charge_id: ref("practice_charge"),
      changed_on: day,
      institution_account_id: optionalRef("party_account"),
      quantity: signed("qty4"),
      discount: signed("kurus"),
      institution_share: signed("kurus"),
      client_share: signed("kurus"),
      total: signed("kurus"),
    },
    index: [["changed_on"], ["charge_id"]],
  },
  // billing: whose debt an invoice is of, when it is made out to somebody else
  invoice_payer: {
    columns: {
      document_id: ref("commercialdocument_document"),
      account_id: ref("party_account"),
    },
    unique: [["document_id"]],
    index: [["account_id"]],
  },
} satisfies Readonly<Record<string, SchemaTable>>;
const LATER = defineSchema(ENGINE.prefix, LATER_TABLES);
/** A schema opens with the settings table, which the first step has made. */
const PRACTICE_SCHEMA_V2_SQL = LATER.sql.slice(
  defineSchema(ENGINE.prefix, {}).sql.length
);

/** The tables of a later step: a past day keeps who did its work, and what of a plan was done. */
const DAY_TABLES = {
  charge_day: {
    ...LATER_TABLES.charge_day,
    columns: {
      ...LATER_TABLES.charge_day.columns,
      // Whose work it was that day; another's from the day it is said.
      staff_id: optionalRef("employee_staff"),
    },
  },
  // plans: what each day finished of a plan; what is opened again is taken off on its own day
  plan_item_day: {
    columns: {
      plan_item_id: ref("practice_plan_item"),
      changed_on: day,
      service_id: ref("practice_service"),
      staff_id: optionalRef("employee_staff"),
      // The item's own words as they were that day (which tooth).
      attributes_json: object,
      quantity: signed(),
      amount: signed("kurus"),
    },
    index: [["changed_on"], ["plan_item_id"]],
  },
} satisfies Readonly<Record<string, SchemaTable>>;
const DAYS = defineTables(ENGINE.prefix, DAY_TABLES);

/** What a later step added to a table of the first. */
const WHOLE_DISCOUNT = {
  whole_discount: optionalWhole(),
  whole_rate: optionalWhole(),
};
const GROWN_TABLES = {
  encounter: {
    ...TABLES.encounter,
    columns: {
      ...TABLES.encounter.columns,
      // What was used, as it stood when the encounter was opened again; null: never opened again.
      supplies_json: {
        sql: "TEXT",
        spec: { type: "json", nullable: true },
      },
      // What was taken off the whole of it, as it stood then.
      discount_json: {
        sql: "TEXT",
        spec: { type: "json", nullable: true },
      },
      // The day it was given up on: what was given up later was still seen on its own day.
      cancelled_on: optionalDay,
    },
  },
  charge: {
    ...TABLES.charge,
    columns: {
      ...TABLES.charge.columns,
      // What a package cost before it was given up; null: it was not, or never put back.
      full_total: {
        sql: "INTEGER",
        spec: { type: "integer", nullable: true },
      },
      // What of `discount` was taken off the whole work, and the share it was said as.
      ...WHOLE_DISCOUNT,
    },
  },
  plan: {
    ...TABLES.plan,
    columns: {
      ...TABLES.plan.columns,
      discount_rate: optionalWhole(),
      discount_amount: optionalWhole(),
    },
  },
  plan_item: {
    ...TABLES.plan_item,
    // What of `discount` is the item's part of the plan's own.
    columns: { ...TABLES.plan_item.columns, whole_discount: optionalWhole() },
  },
} satisfies Readonly<Record<string, SchemaTable>>;
const GROWN = defineTables(ENGINE.prefix, GROWN_TABLES);

/** What each day said of a plan's items; a change is its difference, on its own day. */
const DECISION_DAYS = defineTables(ENGINE.prefix, {
  plan_item_decision_day: {
    columns: {
      plan_item_id: ref("practice_plan_item"),
      changed_on: day,
      service_id: ref("practice_service"),
      staff_id: optionalRef("employee_staff"),
      // How the item stood at the end of that day.
      status: TABLES.plan_item.columns.status,
      reason: text,
      offered: signed(),
      offered_amount: signed("kurus"),
      accepted: signed(),
      accepted_amount: signed("kurus"),
      postponed: signed(),
      declined: signed(),
      // Agreed to on a day before, and given up on this one.
      given_up_amount: signed("kurus"),
    },
    index: [["changed_on"], ["plan_item_id"], ["staff_id"], ["service_id"]],
  },
} satisfies Readonly<Record<string, SchemaTable>>);
/** Until the days were kept, all of it was said of the day the plan was shown: it stays there. */
const DECISION_DAYS_SQL = `INSERT INTO practice_plan_item_decision_day (id, version, created_at,
    updated_at, plan_item_id, changed_on, service_id, staff_id, status, reason, offered,
    offered_amount, accepted, accepted_amount, postponed, declined, given_up_amount)
  SELECT i.id, 1, i.updated_at, i.updated_at, i.id, p.presented_on, i.service_id, p.staff_id,
    i.status, i.reason, 1, i.unit_price * i.quantity - i.discount,
    i.status IN ('accepted', 'in_progress', 'done'),
    CASE WHEN i.status IN ('accepted', 'in_progress', 'done')
      THEN i.unit_price * i.quantity - i.discount ELSE 0 END,
    i.status = 'postponed', i.status IN ('declined', 'cancelled'), 0
  FROM practice_plan_item i JOIN practice_plan p ON p.id = i.plan_id AND p.deleted_at IS NULL
    AND p.presented_on IS NOT NULL AND p.status <> 'superseded'
  WHERE i.deleted_at IS NULL`;
/** What is put back as it was: an encounter's supplies, a package's price. */
const PUT_BACK_SQL = `ALTER TABLE practice_encounter ADD COLUMN supplies_json TEXT;
  ALTER TABLE practice_encounter ADD COLUMN discount_json TEXT;
  ALTER TABLE practice_encounter
    ADD COLUMN cancelled_on ${GROWN_TABLES.encounter.columns.cancelled_on.sql.replaceAll("$", "cancelled_on")};
  ALTER TABLE practice_charge ADD COLUMN full_total INTEGER;
  ALTER TABLE practice_charge ADD COLUMN whole_discount INTEGER;
  ALTER TABLE practice_charge ADD COLUMN whole_rate INTEGER;
  ALTER TABLE practice_plan ADD COLUMN discount_rate INTEGER;
  ALTER TABLE practice_plan ADD COLUMN discount_amount INTEGER;
  ALTER TABLE practice_plan_item ADD COLUMN whole_discount INTEGER;
  -- The day a debt had is asked after it is closed too: the package's index has the open ones only.
  CREATE INDEX practice_item_due_idx ON party_item_due (movement_id);
  ${DECISION_DAYS.sql}
  ${DECISION_DAYS_SQL}`;
const { plan_item_day } = DAY_TABLES;

/** Who did what was charged before it was kept with the day: whoever the charge names now. */
const DAY_STAFF_SQL = `ALTER TABLE practice_charge_day
    ADD COLUMN staff_id ${DAY_TABLES.charge_day.columns.staff_id.sql.replaceAll("$", "staff_id")};
  UPDATE practice_charge_day SET staff_id =
    (SELECT c.staff_id FROM practice_charge c WHERE c.id = charge_id);
  ${defineTables(ENGINE.prefix, { plan_item_day }).sql}
  INSERT INTO practice_plan_item_day (id, version, created_at, updated_at, plan_item_id, changed_on,
    service_id, staff_id, attributes_json, quantity, amount)
  SELECT i.id, 1, i.updated_at, i.updated_at, i.id, i.done_on, i.service_id,
    COALESCE((SELECT c.staff_id FROM practice_charge c WHERE c.source_type = 'practice.plan_item'
      AND c.source_id = i.id AND c.status = 'live' AND c.deleted_at IS NULL), p.staff_id),
    i.attributes_json, i.quantity, i.unit_price * i.quantity - i.discount
  FROM practice_plan_item i JOIN practice_plan p ON p.id = i.plan_id
  WHERE i.status = 'done' AND i.done_on IS NOT NULL AND i.deleted_at IS NULL`;

/**
 * What a month's commission looks for by its day or by when it was written, the packages' tables
 * too: without these every opening of the month reads the whole file.
 */
const COMMISSION_INDEX_SQL = `
  CREATE INDEX practice_charge_updated_idx ON practice_charge (updated_at);
  CREATE INDEX practice_charge_origin_idx ON practice_charge (source_type, source_id);
  CREATE INDEX practice_lab_order_item_idx ON practice_lab_order (plan_item_id) WHERE plan_item_id IS NOT NULL;
  CREATE INDEX practice_allocation_day_idx ON party_allocation (date);
  CREATE INDEX practice_allocation_written_idx ON party_allocation (created_at);
  CREATE INDEX practice_document_final_idx ON commercialdocument_document (finalized_at)
    WHERE finalized_at IS NOT NULL;
  CREATE INDEX practice_document_undone_day_idx ON commercialdocument_event (date)
    WHERE kind IN ('cancelled', 'rejected');
  CREATE INDEX practice_document_undone_idx ON commercialdocument_event (created_at)
    WHERE kind IN ('cancelled', 'rejected');
  CREATE INDEX practice_right_day_idx ON entitlement_movement (occurred_on);
  CREATE INDEX practice_right_written_idx ON entitlement_movement (updated_at);`;

/**
 * What a removal, and an import taken back row by row, looks for: whether a row names the person,
 * the service or the measure. The tables a clinic writes in every day are not read whole for it.
 */
const MENTION_INDEX_SQL = (
  [
    ["client", "primary_staff_id"],
    ["charge", "staff_id"],
    ["charge_day", "staff_id"],
    ["plan_item_day", "staff_id"],
    ["usage", "staff_id"],
    ["reception", "staff_id"],
    ["plan_item", "service_id"],
    ["appointment", "service_id"],
    ["measurement", "measure_type_id"],
    ["lab_order", "lab_account_id"],
  ] as const
)
  .map(
    ([table, column]) =>
      `CREATE INDEX practice_${table}_${column.replace(/_id$/u, "")}_idx ON practice_${table} (${column}) WHERE deleted_at IS NULL;`
  )
  .join("\n");

/** The declarations of the tables by their short name, for the store. */
const PRACTICE_TABLE: Readonly<Record<PracticeTableName, TableDefinition>> = {
  ...LATER.table,
  ...DAYS.table,
  ...SCHEMA.table,
  ...GROWN.table,
  ...DECISION_DAYS.table,
};

/** The declarations of the tables, for the undo stack, the sample and the backup. */
const PRACTICE_TABLES: readonly TableDefinition[] = Object.freeze([
  ...SCHEMA.tables.map(
    (table) => GROWN.tables.find(({ name }) => name === table.name) ?? table
  ),
  ...LATER.tables.filter(
    ({ name }) =>
      name !== SCHEMA.table.setting.name && name !== DAYS.table.charge_day.name
  ),
  ...DAYS.tables,
  ...DECISION_DAYS.tables,
]);

/** What was charged before the days were kept: each charge whole on its own day. */
const CHARGE_DAYS_SQL = `INSERT INTO practice_charge_day (id, version, created_at, updated_at,
    charge_id, changed_on, institution_account_id, quantity, discount, institution_share,
    client_share, total)
  SELECT id, 1, created_at, created_at, id, charged_on, institution_account_id, quantity, discount,
    institution_share, client_share, total
  FROM practice_charge WHERE status = 'live' AND deleted_at IS NULL`;

/**
 * The payment plans made before the account was told the days of their instalments: each one still
 * open takes its own day. A debt given a day, or cleared of it, by the user keeps what it has.
 */
const INSTALMENT_DAYS_SQL = `INSERT INTO party_item_due (id, version, created_at, updated_at,
    movement_id, account_id, due_on)
  SELECT i.id, 1, i.created_at, i.updated_at, o.movement_id, o.account_id, i.due_date
  FROM billingschedule_installment i
  JOIN billingschedule_plan p ON p.id = i.plan_id AND p.status = 'active' AND p.deleted_at IS NULL
  JOIN billingschedule_accrual a ON a.id = i.accrual_id AND a.deleted_at IS NULL
  JOIN party_open_item o ON o.movement_id = a.party_movement_id AND o.side = 'debit'
  WHERE i.deleted_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM party_item_due d WHERE d.movement_id = o.movement_id)`;

const SETTING_TABLE = PRACTICE_TABLE.setting;

export type { PracticeTableName };
export {
  CHARGE_DAYS_SQL,
  COMMISSION_INDEX_SQL,
  DAY_STAFF_SQL,
  ENGINE,
  INSTALMENT_DAYS_SQL,
  PUT_BACK_SQL,
  MENTION_INDEX_SQL,
  PRACTICE_SCHEMA_V1_SQL,
  PRACTICE_SCHEMA_V2_SQL,
  PRACTICE_TABLE,
  PRACTICE_TABLES,
  SETTING_TABLE,
};
