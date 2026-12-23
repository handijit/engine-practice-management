/**
 * The engine's modules (engine document section 2) in their order. A program has a module or it
 * does not, fixed when it is built; nothing in the program switches one.
 */
const MODULE_LIST = [
  "core",
  "shell",
  "party",
  "attachments",
  "consent",
  "forms",
  "diagnoses",
  "staff",
  "services",
  "plans",
  "calendar",
  "encounters",
  "messaging",
  "followups",
  "quotes",
  "billing",
  "commission",
  "stock",
  "labwork",
  "reception",
  "retention",
  "sample",
  "transfer",
  "dashboard",
] as const;

type PracticeModule = (typeof MODULE_LIST)[number];

/** The module a module needs: a program that has the first must have the second. */
const MODULE_NEEDS: Readonly<Record<string, string>> = Object.freeze({
  party: "core",
  attachments: "party",
  consent: "attachments",
  forms: "party",
  diagnoses: "forms",
  staff: "core",
  services: "staff",
  plans: "services",
  calendar: "plans",
  encounters: "calendar",
  messaging: "party",
  followups: "encounters",
  quotes: "plans",
  billing: "encounters",
  commission: "billing",
  stock: "encounters",
  labwork: "billing",
  reception: "billing",
  retention: "consent",
  dashboard: "core",
});

export type { PracticeModule };
export { MODULE_LIST, MODULE_NEEDS };
