export { PracticeProgram } from "./react/program";
export type { PracticeProgramProps } from "./react/program";
export type { ClientsTab, Route } from "./react/routes";
export type {
  ClientTab,
  EncounterAction,
  EncounterTab,
  PlanTab,
  PracticeSlots,
  SectorPage,
} from "./react/slots";
/** A table of the sector's, edited in its cells as the engine's are; what no one types is `closed`. */
export { closed, RecordTable, rowActions } from "./react/cells";
/** What a sector's own dialogs choose a record with, as the engine's do. */
export type { Named } from "./react/kit";
export { AlertNote } from "./react/alert-note";
export { CancelDialog } from "./react/dialogs/cancel";
export { MoneyField, RecordChoice, WordField } from "./react/kit";
/** The places' nights, for a sector that keeps somebody overnight. */
export { StayBoard } from "./react/pages/StayBoard";
/** What stands beside a list, and the papers of a file, for a sector's own tabs. */
export { DetailDrawer, Facts } from "./react/drawer";
export type { DrawerAct, Fact } from "./react/drawer";
export { entityOf, useDocuments } from "./react/documents";
/** A menu page of the sector's own, its lists by tab as the engine's pages have them. */
export { ListScreen, listTab } from "./react/list";
export type { ListTab, PanelTab } from "./react/list";
/** Repeated hours of one file, for a sector that gives a right to spread (a report's sessions). */
export { SeriesDialog } from "./react/dialogs/series";
export type { WithinRight } from "./react/dialogs/series";
