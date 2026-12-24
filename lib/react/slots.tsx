import type {
  GuidedTour,
  HelpArticle,
  HomeTile,
} from "@handijitcom/app-kit/react";
import type { RecordDefinition } from "@handijitcom/engine-kit";
import type { MenuItemId } from "@handijitcom/engine-practice-management";
import { createContext, useContext } from "react";
import type { ReactNode } from "react";

import type { PanelTab } from "./list";
import type { Route } from "./routes";

/** A tab a sector or a later module adds to the client's page. */
type ClientTab = {
  readonly id: string;
  readonly label: string;
  readonly render: (clientId: string) => ReactNode;
  /** The engine's tab it stands after; default the plans' (`summary`: it is the second). */
  readonly after?: "summary" | "encounters";
};

type EncounterTab = {
  readonly id: string;
  readonly label: string;
  readonly render: (encounter: {
    readonly id: string;
    readonly client: string;
  }) => ReactNode;
};

/** An act of the sector's in the ⋯ menu of an encounter: what is typed is kept, then its dialog opens. */
type EncounterAction = {
  readonly id: string;
  readonly label: string;
  readonly render: (
    encounter: {
      readonly id: string;
      readonly client: string;
      readonly clientName: string;
    },
    onClose: () => void
  ) => ReactNode;
};

type PlanTab = {
  readonly id: string;
  readonly label: string;
  /** `status` as the plan stands: a draft is written in, any other is read. */
  readonly render: (planId: string, status: string) => ReactNode;
};

/** A page of the sector with its own place in the sidebar (`{ view: "sector:<id>", id }`). */
type SectorPage = {
  readonly id: string;
  readonly label: string;
  readonly icon: ReactNode;
  /** The engine's item it stands after. */
  readonly after: MenuItemId;
  /** What the general tour says at its item, one sentence. */
  readonly about: string;
  /** Its list without an id, one of its records with one. */
  readonly render: (id: string | undefined) => ReactNode;
};

/** What a sector adds to the engine's screens; a program that adds nothing gives none. */
type PracticeSlots = {
  readonly clientTabs?: readonly ClientTab[];
  /** The tabs of an encounter's page ("Tetkik ve sevk", "Ameliyat"), after the engine's. */
  readonly encounterTabs?: readonly EncounterTab[];
  readonly encounterActions?: readonly EncounterAction[];
  /** Over the private note while it is written (ready texts to begin it with). */
  readonly noteTools?: (note: {
    readonly client: string;
    readonly onInsert: (text: string) => void;
  }) => ReactNode;
  /** The tabs of a plan's page (a diet's meals), before its goals. */
  readonly planTabs?: readonly PlanTab[];
  /** Tabs of the calendar beside the appointments (nights in a cage). */
  readonly calendarTabs?: readonly PanelTab[];
  /** The sector's lists in the plans' page (foods, ready plans) and in the forms' (exercises). */
  readonly plansPageTabs?: readonly PanelTab[];
  readonly formsPageTabs?: readonly PanelTab[];
  readonly pages?: readonly SectorPage[];
  /** The records of the sector's own tables, so that the ready lists and dialogs draw them. */
  readonly records?: readonly RecordDefinition[];
  /** A tour for each main task of the sector, after the engine's. */
  readonly tours?: readonly GuidedTour<Route>[];
  /** The help panel's articles of the sector's own tasks, after the engine's. */
  readonly help?: readonly HelpArticle<Route>[];
  /** Counted tiles of Bugün, after the engine's. */
  readonly homeTiles?: readonly HomeTile[];
};

const SlotsContext = createContext<PracticeSlots>({});

/** The program's additions to the engine's screens. */
const useSlots = (): PracticeSlots => useContext(SlotsContext);

export type {
  ClientTab,
  EncounterAction,
  EncounterTab,
  PlanTab,
  PracticeSlots,
  SectorPage,
};
export { SlotsContext, useSlots };
