export type { WholeDiscount } from "./shared/discount";
export { discountOf, spreadDiscount } from "./shared/discount";
export { PRACTICE_BRIDGE_CHANNELS } from "./shared/bridge";
export {
  PRACTICE_CHANNELS,
  PRACTICE_OPERATIONS,
  PRACTICE_OUTPUT_CHANNELS,
} from "./shared/channels";
export {
  ANIMAL_CONSENT_DRAFTS,
  blanksOf,
  CONSENT_DRAFTS,
  fillMarks,
  HEALTH_DATA_CODE,
  NOTICE_CODE,
  TEXT_MARKS,
} from "./shared/consent-texts";
export type { ConsentDraft } from "./shared/consent-texts";
export { PROCEDURE_TOPICS, RISKS } from "./shared/procedure-consent";
export type { ProcedureTopic } from "./shared/procedure-consent";
export { barFigure, barReason, DEFAULT_BAR } from "./shared/bar";
export type { BarFigure, BarFigureId, BarKind } from "./shared/bar";
export { practiceError } from "./shared/errors";
export {
  DEFAULT_VAT_RATE,
  MESSAGE_TEXTS,
  messageTextsOf,
  SETTING_DEFAULTS,
  settingDefaultsOf,
  SETUP_SETTING,
} from "./shared/messages";
export { chartDomain } from "./shared/chart-domain";
export { clientNameSql, clientSearchSql } from "./shared/client-sql";
export { MODULE_LIST, MODULE_NEEDS } from "./shared/modules";
export type { PracticeModule } from "./shared/modules";
export { OUTPUT_NAMES } from "./shared/outputs";
export { DOCUMENT_RULES } from "./shared/print/document-rules";
export {
  APPOINTMENT_CARD,
  APPOINTMENT_CARD_ROLL,
  CALL_LIST,
  DAY_LIST,
  INFO_NOTE,
  INFO_NOTE_SMALL,
  PLAN_PAPER,
  SCALE_SUMMARY,
  PRESCRIPTION_NOTE,
  SESSION_SHEET,
  CLIENT_CARD,
  CONSENT,
  DISPOSAL_REPORT,
  FORM,
  HANDOVER,
  INSTITUTION_STATEMENT,
  LAB_FORM,
  NOTICE,
  PROCEDURE_CONSENT,
  QUEUE_SLIP,
} from "./shared/print/templates";
export { definePracticeProgram, MENU_ITEMS } from "./shared/program";
export type {
  MenuItemId,
  PracticeLists,
  PracticeProgramDefinition,
  PracticeProgramSpec,
  PracticeSetup,
} from "./shared/program";
export {
  ANONYMOUS_NAMES,
  DATABASE_FILE,
  PRACTICE_RECORD_TYPES,
} from "./shared/record-types";
export {
  ALL_RECORDS,
  recordsOf,
  isExported,
  isImported,
  isKept,
  RECORDS,
  SERVICE_RECORDS,
} from "./shared/records";
export {
  ANIMAL,
  ANIMAL_SEXES,
  ANIMAL_SPECIES,
  CLIENT,
  CLIENT_STATUSES,
  COVERAGE,
  DOSSIER,
  GROUP,
  GROUP_KINDS,
  INSTITUTION,
  INSTITUTION_KINDS,
  NEUTERED,
  OWNER,
  RELATION,
  RELATION_KINDS,
  SEXES,
} from "./shared/records/party";
export {
  APPOINTMENT,
  APPOINTMENT_KINDS,
  APPOINTMENT_STATUSES,
  RESOURCE,
  RESOURCE_KINDS,
  WAITLIST,
  WAITLIST_STATUSES,
} from "./shared/records/calendar";
export { ENCOUNTER, ENCOUNTER_STATUSES } from "./shared/records/encounters";
export {
  FOLLOWUP_KINDS,
  FOLLOWUP_STATUSES,
  FOLLOWUP_TABS,
  isFollowupKindOf,
  followupKindsOf,
  MANUAL_FOLLOWUP,
  STEP_KINDS,
} from "./shared/followups";
export type {
  SectorFollowupKind,
  StepKind,
  ValueKind,
} from "./shared/followups";
export {
  CHARGE,
  CHARGE_SOURCES,
  CHARGE_STATUSES,
  EXPENSE_KIND,
  EXTERNAL_KINDS,
  INSTALMENT,
  INSTALMENT_STATUSES,
  PAY_METHOD_OPTIONS,
  PAYMENT,
  PAYMENT_KINDS,
  PAYMENT_STATUSES,
} from "./shared/records/billing";
export { lowerText } from "./shared/lower-text";
export { omit } from "./shared/omit";
export { unitText } from "./shared/unit-text";
export {
  COMMISSION_WORDS,
  PRACTICE_COMMISSION_TEXTS,
} from "./shared/commission";
export { COMMISSION_BASES, COMMISSION_RULE } from "./shared/records/commission";
export {
  GOODS_RECEIPT,
  LOT,
  LOT_STATUSES,
  PRODUCT,
  PRODUCT_GROUP,
  PRODUCT_GROUPS,
  USAGE,
} from "./shared/records/stock";
export { LAB_ORDER, LAB_STATUSES } from "./shared/records/labwork";
export {
  RECEPTION_STATUSES,
  RECEPTION_VISIT,
} from "./shared/records/reception";
export { INVOICE, QUOTE, QUOTE_DECISIONS } from "./shared/records/invoices";
export { FOLLOWUP_RULE, measureField } from "./shared/records/followups";
export {
  CONSENT_CHANNELS,
  CONSENT_NOTICE,
  CONSENT_RECORD,
  CONSENT_STATES,
} from "./shared/records/consent";
export {
  DIAGNOSIS_CODE,
  FORM_KINDS,
  FORM_TEMPLATE,
  MEASURE_CODE,
  MEASURE_KINDS,
  MEASURE_TYPE,
} from "./shared/records/forms";
export {
  GOAL,
  GOAL_LEVELS,
  GOAL_STATUSES,
  PLAN,
  PLAN_ITEM,
  PLAN_ITEM_STATUSES,
  PLAN_KINDS,
  PLAN_STATUSES,
} from "./shared/records/plans";
export {
  DISPOSAL_METHODS,
  DISPOSAL_SUBJECTS,
  RETENTION_RULE,
  RETENTION_UNITS,
} from "./shared/records/retention";
export {
  COVERAGE_KINDS,
  COVERAGE_RULE,
  PACKAGE,
  PRICE_LIST,
  SERVICE,
} from "./shared/records/services";
export { EMPLOYEE, SKILL, WEEKDAYS } from "./shared/records/staff";
export { goalTree } from "./shared/goal-tree";
export type { PlacedGoal } from "./shared/goal-tree";
export { isInTotal, phasesOf } from "./shared/plan-phases";
export type { PlanPhase } from "./shared/plan-phases";
export { practiceReports, REPORT_GROUPS } from "./shared/reports";
export { ENGINE_TERMS } from "./shared/terms";
