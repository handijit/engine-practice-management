import type { DataTable } from "@handijitcom/data";
import type { StatementSource } from "@handijitcom/domain-party";
import type {
  DisposalGroup,
  DisposalMethod,
} from "@handijitcom/domain-privacy";
import type { EventBus } from "@handijitcom/engine-kit";

/** A person's file with the card and the account that pay for it. */
type ClientKeys = {
  readonly clientId: string;
  readonly contactId: string;
  readonly accountId: string;
};

/** What the engine tells its later modules, inside the write's transaction. */
type PracticeEvent =
  /** Two files became one: the later modules' own links move. */
  | {
      readonly type: "practice.client.merged";
      readonly fromId: string;
      readonly toId: string;
    }
  /** A consent was taken back: a later module stops what rested on it. */
  | {
      readonly type: "practice.consent.withdrawn";
      readonly contactId: string;
      readonly topic: string;
    };

/** One line of a client's history, newest first on the page. */
type TimelineEntry = {
  /** Where it opens: a record's id, or an extension of the page. */
  readonly kind: string;
  readonly id: string;
  /** ISO 8601 UTC. */
  readonly at: string;
  readonly title: string;
  readonly detail: string;
};

type TimelineSource = {
  readonly kind: string;
  readonly label: string;
  /** The newest `limit` entries of a file before `before`. */
  readonly find: (
    clientId: string,
    question: { readonly before: string; readonly limit: number }
  ) => readonly TimelineEntry[];
};

/** What stays with a person who leaves, for the handover. */
type StaffWork = {
  readonly key: string;
  readonly label: string;
  readonly count: number;
};

/** What a destruction is about to take: cards, files, and the id of every row that goes. */
type DestroyedFiles = {
  readonly contacts: readonly string[];
  readonly files: readonly string[];
  readonly ids: readonly string[];
  readonly method: DisposalMethod;
};

/**
 * The places a later module or a sector adds to an earlier one (engine document section 2): each
 * a list the earlier module reads when it answers.
 */
type PracticeHooks = {
  readonly events: EventBus<PracticeEvent>;
  readonly timeline: TimelineSource[];
  /** More of a client's summary (the next appointment, the open plan), by key. */
  readonly clientSummary: ((
    clientId: string
  ) => Readonly<Record<string, unknown>>)[];
  readonly staffWork: {
    readonly preview: (staffId: string, leftOn: string) => readonly StaffWork[];
    /** The work follows its file (`targetOf`); what has no file is shared among `targets`. */
    readonly handover: (
      staffId: string,
      targets: readonly string[],
      targetOf: ReadonlyMap<string, string>,
      leftOn: string
    ) => void;
  }[];
  /** Whether a module keeps something of a file: such a file is not removed. */
  readonly fileUses: ((clientId: string, contactId: string) => boolean)[];
  /** What a module keeps of a file, for the person's own request (KVKK art. 11): a sheet each. */
  readonly dossier: ((clientId: string) => readonly DataTable[])[];
  /** How a statement names the movements of a module's documents, by their source type. */
  readonly statementSources: Map<string, StatementSource>;
  /** Why a file must not be destroyed yet (an open plan); null when nothing holds it. */
  readonly disposalHolds: ((clientId: string) => string | null)[];
  /** The rows of other packages that go with a file, or stay without it. */
  readonly disposalGroups: ((
    destroyed: DestroyedFiles
  ) => readonly DisposalGroup[])[];
};

const createHooks = (events: EventBus): PracticeHooks => ({
  events: events as unknown as EventBus<PracticeEvent>,
  timeline: [],
  clientSummary: [],
  staffWork: [],
  fileUses: [],
  dossier: [],
  statementSources: new Map(),
  disposalHolds: [],
  disposalGroups: [],
});

export type {
  ClientKeys,
  DestroyedFiles,
  PracticeEvent,
  PracticeHooks,
  StaffWork,
  TimelineEntry,
  TimelineSource,
};
export { createHooks };
