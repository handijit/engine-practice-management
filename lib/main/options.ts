import {
  createOperationJobs,
  engineProgramOptions,
} from "@handijitcom/app-kit/program";
import type { ProgramOptions } from "@handijitcom/app-kit/program";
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
    Pick<ProgramOptions, "outputs" | "encryption" | "extension" | "jobs">
  >;

/**
 * The engine's part of app-kit's `startProgram`: the page's channels, those the licence guard
 * refuses in read-only mode, the outputs' names, the encrypted file and its
 * documents, and the start of each day.
 */
const practiceProgramOptions = (
  program: PracticeProgramDefinition
): PracticeProgramOptions => {
  const own = Object.entries(program.channels);
  const names = { ...OUTPUT_NAMES, ...program.outputNames };
  const options = engineProgramOptions({
    channels: {
      ...PRACTICE_CHANNELS,
      all: [...PRACTICE_CHANNELS.all, ...own.map(([channel]) => channel)],
      writes: [
        ...PRACTICE_CHANNELS.writes,
        ...own.flatMap(([channel, access]) =>
          access === "write" ? [channel] : []
        ),
      ],
    },
    modules: program.modules,
  });
  return {
    ...options,
    writeChannels: [
      ...options.writeChannels,
      PRACTICE_BRIDGE_CHANNELS.attachments,
    ],
    outputs: () => ({ titleOf: (output: string) => names[output] }),
    encryption: { databaseFile: DATABASE_FILE },
    extension: createAttachmentExtension(),
    jobs: (data) =>
      createOperationJobs(
        data,
        [
          {
            channel: "shell.day.start",
            label: "Günün hazırlığı",
            schedule: { kind: "daily", at: "02:00" },
          },
        ],
        program.modules
      ),
  };
};

export type { PracticeProgramOptions };
export { practiceProgramOptions };
