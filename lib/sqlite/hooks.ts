import type { Discount } from "@handijitcom/app-kit";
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

/** The list's price of the day a work was charged, in kuruş, and whose list it was. */
type ListedPrice = {
  readonly price: number;
  readonly institution: string | null;
};

/** What was agreed of a charge by hand: a part left out is as the lists and the rules say. */
type ChargeTerms = {
  /** In kuruş, off the whole line. */
  readonly discount?: number;
  /** Who pays a part of it; null: nobody does. */
  readonly institution?: string | null;
  /** The day it is to be paid; null: no day. */
  readonly dueOn?: string | null;
  /** For one of those an institution gave, in kuruş. */
  readonly givenPrice?: number;
  /** What it was charged at from the list: a list that changed since is not for this work. */
  readonly listed?: ListedPrice;
};

/** What the engine tells its later modules, inside the write's transaction. */
type PracticeEvent =
  /** Two files became one: the later modules' own links move. */
  | {
      readonly type: "practice.client.merged";
      readonly fromId: string;
      readonly toId: string;
    }
  /** A file was written deceased, or that was a mistake and is taken back. */
  | {
      readonly type: "practice.client.deceased" | "practice.client.living";
      readonly clientId: string;
    }
  /** A consent was taken back: a later module stops what rested on it. */
  | {
      readonly type: "practice.consent.withdrawn";
      readonly contactId: string;
      readonly topic: string;
    }
  /** A person said what they want of a plan's items. */
  | {
      readonly type: "practice.plan.decided";
      readonly planId: string;
      readonly clientId: string;
      readonly items: readonly {
        readonly itemId: string;
        /** Undecided: what was said before is taken back. */
        readonly decision: "accepted" | "declined" | "postponed" | "undecided";
      }[];
    }
  /** The last stage of a plan's item is done. */
  | {
      readonly type: "practice.plan_item.done";
      readonly itemId: string;
      readonly clientId: string;
      readonly staffId: string | null;
      readonly on: string;
    }
  /** A plan's newer version was opened: what a sector wrote in the old one is copied to it. */
  | {
      readonly type: "practice.plan.revised";
      readonly fromId: string;
      readonly toId: string;
      readonly clientId: string;
    }
  /** Sessions were sold together; the price is in kuruş. */
  | {
      readonly type: "practice.package.sold";
      readonly saleId: string;
      readonly clientId: string;
      readonly packageId: string;
      readonly price: number;
      readonly on: string;
      readonly dueOn: string | null;
    }
  /** A package given up is the client's again, at what it cost. */
  | {
      readonly type: "practice.package.restored";
      readonly saleId: string;
      readonly used: number;
      readonly granted: number;
    }
  /** Before a sold package is taken back: its instalments go first. */
  | {
      readonly type: "practice.package.cancelling";
      readonly saleId: string;
      readonly reason: string;
    }
  /** A sold package was taken back with this many of its sessions used. */
  | {
      readonly type: "practice.package.cancelled";
      readonly saleId: string;
      readonly clientId: string;
      readonly used: number;
      readonly granted: number;
      readonly reason: string;
    }
  | {
      readonly type: "practice.plan_item.undone";
      readonly itemId: string;
      readonly clientId: string;
    }
  | {
      readonly type: "practice.appointment.booked";
      readonly appointmentId: string;
      readonly clientIds: readonly string[];
      readonly startsAt: string;
      /** The row of Takip it was given from. */
      readonly followup: string | null;
    }
  | {
      readonly type: "practice.appointment.moved";
      readonly appointmentId: string;
      readonly from: string;
      readonly to: string;
    }
  | {
      readonly type: "practice.appointment.arrived";
      readonly appointmentId: string;
    }
  /** Given up, in time or too late (the setting's hours say which). */
  | {
      readonly type: "practice.appointment.cancelled";
      readonly appointmentId: string;
      readonly clientIds: readonly string[];
      readonly cancelClass: "late" | "on_time";
      readonly on: string;
    }
  /** It was given to the wrong person: the right one has it now. */
  | {
      readonly type: "practice.appointment.reassigned";
      readonly appointmentId: string;
      readonly from: string;
      readonly to: string;
      readonly startsAt: string;
    }
  /** A cancelled appointment stands again, at its own hour. */
  | {
      readonly type: "practice.appointment.restored";
      readonly appointmentId: string;
      readonly clientIds: readonly string[];
      readonly startsAt: string;
    }
  | {
      readonly type: "practice.appointment.no_show";
      readonly appointmentId: string;
      readonly clientId: string;
      readonly on: string;
    }
  | {
      readonly type: "practice.appointment.no_show_undone";
      readonly appointmentId: string;
      /** Who of a group came after all; null for one person's appointment. */
      readonly member: string | null;
    }
  /** An overnight stay is over: its nights are charged. */
  | {
      readonly type: "practice.stay.ended";
      readonly appointmentId: string;
      readonly clientId: string;
      readonly service: string;
      readonly nights: number;
      readonly on: string;
    }
  /** It was not over after all. */
  | {
      readonly type: "practice.stay.reopened";
      readonly appointmentId: string;
    }
  | {
      readonly type: "practice.encounter.opened";
      readonly encounterId: string;
      readonly receptionId: string | null;
    }
  /** Someone came: what they came for is charged at the desk. */
  | {
      readonly type: "practice.reception.admitted";
      readonly receptionId: string;
      readonly clientId: string;
      readonly staffId: string | null;
      /** Who pays a part of it; null: nobody. */
      readonly institution: string | null;
      readonly on: string;
      readonly services: readonly {
        readonly service: string;
        readonly quantity: number;
        readonly price: number | null;
        /** How many a right of the file will cover: they are not charged. */
        readonly covered: number;
      }[];
    }
  | {
      readonly type: "practice.reception.left";
      readonly receptionId: string;
      readonly reason: string;
    }
  /** An encounter is over: what was done is charged, what was used leaves the stock. */
  | {
      readonly type: "practice.encounter.closed";
      readonly encounterId: string;
      readonly clientId: string;
      readonly staffId: string;
      readonly receptionId: string | null;
      /** The day it was held: its prices, its policy and its rights are of that day. */
      readonly on: string;
      /** The day its work is written on, what is owed and what was used. */
      readonly chargedOn: string;
      readonly services: readonly {
        readonly service: string;
        readonly quantity: number;
        /** In kuruş, for one; null for the price list's. */
        readonly price: number | null;
        readonly planItem: string | null;
        /** How many of them a right of the file covered: the client is not charged. */
        readonly covered: number;
        /** How many of the covered an institution gave: they are charged to it. */
        readonly given: number;
        /** How many of them were charged before, at the desk. */
        readonly charged: number;
        /** What was written over the prices by hand before the encounter was opened again. */
        readonly terms?: ChargeTerms | undefined;
      }[];
      /** Null: what the services use by their cards. */
      readonly supplies:
        | readonly {
            readonly product: string;
            readonly quantity: number;
            readonly lot: string | null;
            /** What the client pays for one, in kuruş; null: it is part of the service. */
            readonly price: number | null;
          }[]
        | null;
      readonly nextControlOn: string | null;
    }
  /** A product was sold, or used at a price of its own. */
  | {
      readonly type: "practice.usage.recorded";
      readonly usageId: string;
      readonly clientId: string;
      readonly product: string;
      /** Ten thousandths of its unit. */
      readonly quantity: number;
      readonly price: number;
      readonly on: string;
    }
  | {
      readonly type: "practice.usage.reversed";
      readonly usageId: string;
      readonly reason: string;
    }
  /** Rights given later cover so many of a finished encounter's service; the client owes the rest. */
  | {
      readonly type: "practice.encounter.covered";
      readonly encounterId: string;
      readonly clientId: string;
      readonly staffId: string;
      readonly on: string;
      readonly service: string;
      readonly quantity: number;
      readonly covered: number;
      /** How many of them an institution gave: they are charged to it. */
      readonly given: number;
      readonly reason: string;
    }
  /** What an institution's right had paid of it is given back, to be paid anew. */
  | {
      readonly type: "practice.encounter.released";
      readonly encounterId: string;
      readonly service: string;
      readonly reason: string;
    }
  | {
      readonly type: "practice.encounter.reopened";
      readonly encounterId: string;
      readonly clientId: string;
      readonly reason: string;
    }
  | {
      readonly type: "practice.encounter.cancelled";
      readonly encounterId: string;
      readonly clientId: string;
      readonly reason: string;
    };

/** A product an encounter used, as its reopening keeps it for the next end. */
type KeptSupply = {
  readonly product: string;
  /** At 1/10 000. */
  readonly quantity: number;
  /** What the client pays for one, in kuruş; null: it is part of the service. */
  readonly price: number | null;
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
  /** How much a sector wrote in a plan (a diet's lines): an empty one is not given to anybody. */
  readonly planContent: ((planId: string) => number)[];
  /** What looks forgotten in a plan of the sector's own content: asked before it is given. */
  readonly planConcerns: ((planId: string) => string | null)[];
  /** Refuses what cannot be planned (a filling of a tooth there is not). */
  readonly planItemRules: ((item: {
    readonly clientId: string;
    readonly service: string;
    readonly area: string;
  }) => void)[];
  /** What a charged work cost outside (a laboratory's bill), by its charge, in kuruş. */
  readonly workCost: ((chargeId: string) => number)[];
  /** How many of a service were charged when the client was admitted. */
  readonly chargedAtDesk: ((receptionId: string, service: string) => number)[];
  /** What stands charged of an encounter's service, before its reopening takes it back. */
  readonly chargedFor: ((
    encounterId: string,
    service: string
  ) => ChargeTerms & { readonly price?: number })[];
  /** What was taken off the whole of an encounter's work, before its reopening takes it back. */
  readonly takenOff: ((encounterId: string) => Discount | null)[];
  /** Takes it off all that the encounter's end has just charged. */
  readonly takeOff: ((encounterId: string, discount: Discount) => void)[];
  /** What an encounter's end used, before its reopening puts it back. */
  readonly usedAtClose: ((encounterId: string) => readonly KeptSupply[])[];
  /** What the client was charged for one of a use, in kuruş; null: nothing. */
  readonly usagePrice: ((usageId: string) => number | null)[];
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
  planContent: [],
  planConcerns: [],
  planItemRules: [],
  workCost: [],
  chargedAtDesk: [],
  chargedFor: [],
  takenOff: [],
  takeOff: [],
  usedAtClose: [],
  usagePrice: [],
  disposalGroups: [],
});

export type {
  ChargeTerms,
  ListedPrice,
  ClientKeys,
  DestroyedFiles,
  KeptSupply,
  PracticeEvent,
  PracticeHooks,
  StaffWork,
  TimelineEntry,
  TimelineSource,
};
export { createHooks };
