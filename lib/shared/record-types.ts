/** The database's file name in a company's folder; main and the data process say it alike. */
const DATABASE_FILE = "veri.db";

/**
 * How the domain packages name the engine's records (`<short name>.<entity>`): the owner of a
 * document or a form, a merge, a destruction.
 */
const PRACTICE_RECORD_TYPES = Object.freeze({
  /** A person's or an animal's file. */
  client: "practice.client",
  contact: "party.contact",
  account: "party.account",
} as const);

export { DATABASE_FILE, PRACTICE_RECORD_TYPES };
