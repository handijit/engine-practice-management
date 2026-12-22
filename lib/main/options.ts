import { engineProgramOptions } from "@handijitcom/app-kit/program";
import type { ProgramOptions } from "@handijitcom/app-kit/program";
import type { PracticeProgramDefinition } from "@handijitcom/engine-practice-management";
import {
  OUTPUT_NAMES,
  PRACTICE_CHANNELS,
} from "@handijitcom/engine-practice-management";

type PracticeProgramOptions = ReturnType<typeof engineProgramOptions> &
  Required<Pick<ProgramOptions, "outputs">>;

/**
 * The engine's part of app-kit's `startProgram`: the page's channels, those the licence guard
 * refuses in read-only mode, and the outputs' names.
 */
const practiceProgramOptions = (
  program: PracticeProgramDefinition
): PracticeProgramOptions => ({
  ...engineProgramOptions({
    channels: PRACTICE_CHANNELS,
    modules: program.modules,
  }),
  outputs: () => ({ titleOf: (output: string) => OUTPUT_NAMES[output] }),
});

export type { PracticeProgramOptions };
export { practiceProgramOptions };
