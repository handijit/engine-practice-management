import { definePracticeProgram } from "@handijitcom/engine-practice-management";

/**
 * Which half of the engine the built host shows: people's files, animals' with their owners, or a
 * practice that gives its clients plans without a price (a school's, a dietitian's).
 */
type HostKind = "animals" | "people" | "plans";
declare const __HOST_KIND__: HostKind;

/** The host's program of a kind: every module of the engine on. */
const hostProgram = (kind: HostKind) =>
  definePracticeProgram({
    id: "engine-practice-management-host",
    name: "Han Dijit Practice Host",
    glyph: "program-frame",
    clients: kind === "animals" ? "animals" : "people",
    hasGroups: true,
    ...(kind === "plans"
      ? {
          hasMeasuresTab: true,
          hasMedicines: false,
          plans: { kind: "iep", isPriced: false },
        }
      : {}),
  });
const PROGRAM = hostProgram(
  typeof __HOST_KIND__ === "undefined" ? "people" : __HOST_KIND__
);

export type { HostKind };
export { hostProgram, PROGRAM };
