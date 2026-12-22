import { engineProgramOptions } from "@handijitcom/app-kit/program";
import type { ProgramOptions } from "@handijitcom/app-kit/program";
import { backupAttachments } from "@handijitcom/domain-attachment/node";
import type { PracticeProgramDefinition } from "@handijitcom/engine-practice-management";
import {
  DATABASE_FILE,
  OUTPUT_NAMES,
  PRACTICE_BRIDGE_CHANNELS,
  PRACTICE_CHANNELS,
} from "@handijitcom/engine-practice-management";

import { createAttachmentExtension } from "./attachments";

type PracticeProgramOptions = ReturnType<typeof engineProgramOptions> &
  Required<
    Pick<
      ProgramOptions,
      "outputs" | "encryption" | "extension" | "backupAttachments"
    >
  >;

/**
 * The engine's part of app-kit's `startProgram`: the page's channels, those the licence guard
 * refuses in read-only mode, the outputs' names, the encrypted file and its documents.
 */
const practiceProgramOptions = (
  program: PracticeProgramDefinition
): PracticeProgramOptions => {
  const options = engineProgramOptions({
    channels: PRACTICE_CHANNELS,
    modules: program.modules,
  });
  return {
    ...options,
    writeChannels: [
      ...options.writeChannels,
      PRACTICE_BRIDGE_CHANNELS.attachments,
    ],
    outputs: () => ({ titleOf: (output: string) => OUTPUT_NAMES[output] }),
    encryption: { databaseFile: DATABASE_FILE },
    extension: createAttachmentExtension(),
    backupAttachments: (folder) => backupAttachments({ directory: folder }),
  };
};

export type { PracticeProgramOptions };
export { practiceProgramOptions };
