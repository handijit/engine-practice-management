import type { TextRef } from "@handijitcom/engine-kit";

/** Why somebody is called again (engine document section 3.2), in the words of Takip. */
type FollowupKind = {
  readonly id: string;
  readonly label: TextRef;
  /** What its rule is measured in, as its form asks. */
  readonly rule: TextRef;
  /** The measure of a new file. */
  readonly value: number;
};

/** The kinds with one measure: the program looks for whom they find. */
const FOLLOWUP_KINDS = Object.freeze([
  {
    id: "control",
    label: { term: "control.time" },
    rule: { term: "control.rule" },
    value: 3,
  },
  {
    id: "plan_item_postponed",
    label: "Yarım plan",
    rule: "Hatırlatma gününden kaç gün önce",
    value: 0,
  },
  {
    id: "no_visit",
    label: "Uzun süredir gelmeyen",
    rule: "Son gelişinden kaç gün sonra",
    value: 180,
  },
  {
    id: "document_expiry",
    label: "Belge bitişi",
    rule: "Belgenin bitişinden kaç gün önce",
    value: 30,
  },
  {
    id: "entitlement_low",
    label: "Hakkı azalan",
    rule: "Kaç seans kalınca",
    value: 2,
  },
  {
    id: "absence",
    label: "Devamsızlık",
    rule: "Üst üste kaç kez gelmeyince",
    value: 2,
  },
] as const satisfies readonly FollowupKind[]);

/** The kinds a practice writes its own rules of: days after something was done. */
const STEP_KINDS = Object.freeze([
  { id: "service_done", label: "Yapılan hizmetten sonra" },
  { id: "diagnosis_group", label: "Tanı grubuna göre" },
] as const);

/** One that a person wrote by hand, for a reason of their own. */
const MANUAL_FOLLOWUP = Object.freeze({ id: "manual", label: "Elle eklenen" });

/** A reason of the sector's own: it writes the calls itself and closes them when they are answered. */
type SectorFollowupKind = {
  /** Unlike every id of the engine's. */
  readonly id: string;
  /** Its tab of Takip and its word in the lists ("Aşı zamanı"). */
  readonly label: string;
  /** Whether an hour given near its day answers the call. Default false. */
  readonly isAnsweredByBooking?: boolean;
};

/** Every reason a program's calls may have, in the order of its lists. */
const followupKindsOf = (
  own: readonly SectorFollowupKind[]
): readonly { readonly id: string; readonly label: TextRef }[] => [
  ...FOLLOWUP_KINDS,
  ...STEP_KINDS,
  ...own,
  MANUAL_FOLLOWUP,
];

type ValueKind = (typeof FOLLOWUP_KINDS)[number]["id"];
type StepKind = (typeof STEP_KINDS)[number]["id"];

const FOLLOWUP_STATUSES = Object.freeze([
  { value: "open", label: "Aranacak" },
  { value: "contacted", label: "Arandı" },
  { value: "retry", label: "Tekrar ara" },
  { value: "booked", label: "Randevu verildi" },
  { value: "dismissed", label: "İstemiyor" },
  { value: "closed", label: "Kapandı" },
] as const);

/** The tabs of Takip and what each lists; a kind without a tab is in "Tümü". */
const FOLLOWUP_TABS = Object.freeze([
  {
    id: "control",
    label: { term: "control.time" },
    kinds: ["control", "service_done", "diagnosis_group"],
  },
  { id: "plan", label: "Yarım plan", kinds: ["plan_item_postponed"] },
  { id: "lapsed", label: "Uzun süredir gelmeyen", kinds: ["no_visit"] },
  { id: "documents", label: "Belge bitişi", kinds: ["document_expiry"] },
] as const);

/**
 * Whether a reason belongs to a program: only a plan of priced items is left half done, and only
 * where diagnoses are written is anybody called by theirs.
 */
const isFollowupKindOf = (
  {
    isModuleOn,
    plans,
  }: {
    readonly isModuleOn: (module: string) => boolean;
    readonly plans: { readonly isPriced: boolean };
  },
  kind: string
): boolean =>
  kind === "plan_item_postponed"
    ? plans.isPriced
    : kind !== "diagnosis_group" || isModuleOn("diagnoses");

export type { SectorFollowupKind, StepKind, ValueKind };
export {
  FOLLOWUP_KINDS,
  FOLLOWUP_STATUSES,
  FOLLOWUP_TABS,
  followupKindsOf,
  isFollowupKindOf,
  MANUAL_FOLLOWUP,
  STEP_KINDS,
};
