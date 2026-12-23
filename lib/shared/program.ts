import { checkProfile } from "@handijitcom/engine-kit";
import type { TermWords, TextRef } from "@handijitcom/engine-kit";

import { ANIMAL_CONSENT_DRAFTS, CONSENT_DRAFTS } from "./consent-texts";
import type { ConsentDraft } from "./consent-texts";
import { followupKindsOf } from "./followups";
import type { SectorFollowupKind } from "./followups";
import { MODULE_LIST, MODULE_NEEDS } from "./modules";
import type { PLAN_KINDS } from "./records/plans";
import { PRODUCT_GROUPS } from "./records/stock";
import { ENGINE_TERMS } from "./terms";

/** The sidebar's items the engine has, Bugün first and Raporlar last. */
const MENU_ITEMS = Object.freeze([
  "today",
  "calendar",
  "reception",
  "clients",
  "plans",
  "labwork",
  "stock",
  "followups",
  "billing",
  "commission",
  "services",
  "staff",
  "institutions",
  "forms",
  "privacy",
  "reports",
] as const);

type MenuItemId = (typeof MENU_ITEMS)[number];

/** The sector's ready words a form offers; what the practice types itself is offered as well. */
type PracticeLists = {
  /** The kinds of encounter; the first is the usual one. */
  readonly encounterKinds: readonly string[];
  /** What is asked of a laboratory (a dental clinic's "Zirkonyum kron"). */
  readonly labWorkTypes: readonly string[];
  readonly labShades: readonly string[];
  /** The parts a plan is done in ("Acil", "Temel", "Estetik"). */
  readonly planPhases: readonly string[];
  /** Why an item of a plan is given up. */
  readonly declineReasons: readonly string[];
  /** What a document of a file may be, beside the papers the services ask for. */
  readonly documentTypes: readonly string[];
  /** The kinds of goods a new file begins with. */
  readonly productGroups: readonly string[];
};
const NO_LISTS: PracticeLists = {
  encounterKinds: ["Görüşme", "Kontrol", "Değerlendirme", "Ev ziyareti"],
  labWorkTypes: [],
  labShades: [],
  planPhases: [],
  declineReasons: [],
  documentTypes: [],
  productGroups: PRODUCT_GROUPS,
};

/** What the first start asks once of a new file (ORTAK section 8): its options pick the ready lists. */
type PracticeSetup = {
  /** The step's name ("Branş paketleri"). */
  readonly label: string;
  readonly description?: string;
  /** Several may be chosen. Default one. */
  readonly isMultiple?: boolean;
  /** Chosen until the user changes them; without them the step cannot be passed. */
  readonly initial?: readonly string[];
  readonly options: readonly {
    readonly value: string;
    readonly label: string;
    readonly description?: string;
  }[];
};

/** What a program's plans are made of. */
type PracticePlansOf = {
  /** The one kind of its plans; null: asked of each. */
  readonly kind: (typeof PLAN_KINDS)[number]["value"] | null;
  /**
   * Priced services the client says yes or no to (a dental clinic's); false when a plan is what
   * the sector writes in it (a diet's meals) and it is simply given to the client.
   */
  readonly isPriced: boolean;
  /** The printout of a plan: the sector's own code, or the engine's. */
  readonly output: string;
};
const PRICED_PLANS: PracticePlansOf = {
  kind: null,
  isPriced: true,
  output: "plan",
};

/** What a program's sector file says (engine document section 8). */
type PracticeProgramSpec = {
  /** The program's id at Han Dijit; it names its licence, backups and update feed. */
  readonly id: string;
  /** The name people see, ASCII. */
  readonly name: string;
  /** The logo's pictogram (`@handijitcom/program-identity`). */
  readonly glyph: string;
  /**
   * Whose files the program keeps: people's (default), or animals' with their owners. It picks the
   * list, the new file's steps and the ready texts.
   */
  readonly clients?: "people" | "animals";
  /** Whether couples, families and groups come to one session (a psychologist's). Default false. */
  readonly hasGroups?: boolean;
  /**
   * Whether what is measured has a tab of its own, second on a file (a dietitian's); default it
   * stands with the forms.
   */
  readonly hasMeasuresTab?: boolean;
  /** Whether medicines are written on a session, with their paper. Default true. */
  readonly hasMedicines?: boolean;
  /** The sidebar, in order; default every item of the engine. */
  readonly menu?: readonly MenuItemId[];
  /** The program's modules; default every module of the engine. */
  readonly modules?: readonly string[];
  /** The sector's words over the engine's. */
  readonly terms?: TermWords;
  /** The ready notice and consent texts; default those of `clients`. */
  readonly consentTexts?: readonly ConsentDraft[];
  /** The sector's ready words; default none. */
  readonly lists?: Partial<PracticeLists>;
  /** The sector's own operations and records' channels: what the page may ask of them. */
  readonly channels?: Readonly<Record<string, "read" | "write">>;
  /** The sector's own printouts by their code, as they are called. */
  readonly outputNames?: Readonly<Record<string, string>>;
  /** The sector's own reasons to call, each a tab of Takip; default none. */
  readonly followups?: readonly SectorFollowupKind[];
  /** What its plans are made of; default priced services of any kind. */
  readonly plans?: Partial<PracticePlansOf>;
  /** The question of the first start; default none. */
  readonly setup?: PracticeSetup;
};

/** A program on the engine: the one object its three processes read. */
type PracticeProgramDefinition = Readonly<
  Required<Omit<PracticeProgramSpec, "lists" | "plans" | "setup">>
> & {
  readonly lists: PracticeLists;
  readonly plans: PracticePlansOf;
  readonly setup: PracticeSetup | null;
  readonly isModuleOn: (module: string) => boolean;
  /** A word of the program; the key itself when it has none. */
  readonly term: (key: string) => string;
  /** The same for the screens: undefined when the program has none. */
  readonly lookup: (key: string) => string | undefined;
  /** A text of a definition as the user reads it: a term said in the program's words. */
  readonly text: (ref: TextRef) => string;
};

/** Builds a program from its sector's definition; a mistake in it is a `TypeError` at start. */
const definePracticeProgram = ({
  id,
  name,
  glyph,
  clients = "people",
  hasGroups = false,
  hasMeasuresTab = false,
  hasMedicines = true,
  menu = MENU_ITEMS,
  modules = MODULE_LIST,
  terms = {},
  consentTexts = clients === "animals" ? ANIMAL_CONSENT_DRAFTS : CONSENT_DRAFTS,
  lists = {},
  channels = {},
  outputNames = {},
  followups = [],
  plans = {},
  setup,
}: PracticeProgramSpec): PracticeProgramDefinition => {
  checkProfile(
    { menu, modules },
    {
      owner: "definePracticeProgram",
      knownItems: MENU_ITEMS,
      knownModules: MODULE_LIST,
      moduleNeeds: MODULE_NEEDS,
    }
  );
  const reasons = followupKindsOf(followups).map((kind) => kind.id);
  const twice = reasons.find((reason, at) => reasons.indexOf(reason) !== at);
  if (twice !== undefined)
    throw new TypeError(
      `definePracticeProgram: two follow-up kinds are called "${twice}"`
    );
  const term = ENGINE_TERMS.of(terms);
  return Object.freeze({
    id,
    name,
    glyph,
    clients,
    hasGroups,
    hasMeasuresTab,
    hasMedicines,
    menu,
    modules,
    consentTexts,
    lists: { ...NO_LISTS, ...lists },
    channels,
    outputNames,
    followups,
    plans: { ...PRICED_PLANS, ...plans },
    setup: setup ?? null,
    terms: ENGINE_TERMS.all(terms),
    isModuleOn: (module: string) => modules.includes(module),
    term,
    lookup: ENGINE_TERMS.lookup(terms),
    text: (ref: TextRef) => (typeof ref === "string" ? ref : term(ref.term)),
  });
};

export type {
  PracticeLists,
  PracticePlansOf,
  MenuItemId,
  PracticeProgramDefinition,
  PracticeProgramSpec,
  PracticeSetup,
};
export { definePracticeProgram, MENU_ITEMS };
