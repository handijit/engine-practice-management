import type { HomeTile } from "@handijitcom/app-kit/react";
import { createContext, useContext } from "react";
import type { ReactNode } from "react";

/** A tab a sector or a later module adds to the client's page. */
type ClientTab = {
  readonly id: string;
  readonly label: string;
  readonly render: (clientId: string) => ReactNode;
};

type EncounterTab = {
  readonly id: string;
  readonly label: string;
  readonly render: (encounter: {
    readonly id: string;
    readonly client: string;
  }) => ReactNode;
};

/** What a sector adds to the engine's screens; a program that adds nothing gives none. */
type PracticeSlots = {
  readonly clientTabs?: readonly ClientTab[];
  /** The tabs of an encounter's page ("Tetkik ve sevk", "Ameliyat"), after the engine's. */
  readonly encounterTabs?: readonly EncounterTab[];
  /** Counted tiles of Bugün, after the engine's. */
  readonly homeTiles?: readonly HomeTile[];
};

const SlotsContext = createContext<PracticeSlots>({});

/** The program's additions to the engine's screens. */
const useSlots = (): PracticeSlots => useContext(SlotsContext);

export type { ClientTab, EncounterTab, PracticeSlots };
export { SlotsContext, useSlots };
