import { definePracticeProgram } from "@handijitcom/engine-practice-management";

/** Whose files the built host keeps: `HOST_CLIENTS=animals` builds the vet's half of the engine. */
declare const __HOST_CLIENTS__: "people" | "animals";
const clients =
  typeof __HOST_CLIENTS__ === "undefined" ? "people" : __HOST_CLIENTS__;

/** The host's program: every module of the engine on. */
export const PROGRAM = definePracticeProgram({
  id: "engine-practice-management-host",
  name: "Han Dijit Practice Host",
  glyph: "program-frame",
  clients,
  hasGroups: true,
});
