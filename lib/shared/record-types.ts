/** The database's file name in a company's folder; main and the data process say it alike. */
const DATABASE_FILE = "veri.db";

/**
 * How the domain packages name the engine's records (`<short name>.<entity>`): the owner of a
 * document or a form, a merge, a destruction.
 */
const PRACTICE_RECORD_TYPES = Object.freeze({
  /** A person's or an animal's file. */
  client: "practice.client",
  encounter: "practice.encounter",
  plan: "practice.plan",
  planItem: "practice.plan_item",
  appointment: "practice.appointment",
  coverage: "practice.coverage",
  charge: "practice.charge",
  refund: "practice.refund",
  usage: "practice.usage",
  goods: "practice.goods",
  labOrder: "practice.lab_order",
  reception: "practice.reception",
  contact: "party.contact",
  account: "party.account",
  staff: "employee.staff",
} as const);

/** What a destroyed person's figures stand under. */
const ANONYMOUS_NAMES = Object.freeze({
  person: "Anonim kişi",
  animal: "Anonim hayvan",
} as const);

export { ANONYMOUS_NAMES, DATABASE_FILE, PRACTICE_RECORD_TYPES };
