import {
  ALL_RECORDS,
  EXPENSE_KIND,
  FOLLOWUP_RULE,
  PRODUCT_GROUP,
} from "@handijitcom/engine-practice-management";
import { FIRST_RUN_CHANNELS, SETUP_CHANNELS } from "@handijitcom/engine-kit";
import {
  firstRunOps,
  operation,
  operationTable,
  searchOps,
  setupOps,
} from "@handijitcom/engine-kit/sqlite";
import type {
  OperationTable,
  SetupScript,
} from "@handijitcom/engine-kit/sqlite";

import { searchSources } from "../search";
import type { PracticeWorld } from "../world";
import { z } from "zod";

/** A new file has the program's own rules, kinds of product and kinds of expense. */
const READY: readonly string[] = [
  EXPENSE_KIND.id,
  FOLLOWUP_RULE.id,
  PRODUCT_GROUP.id,
];

/** `shell`: the first start, the start of a day and the search in the top bar. */
const shellModule = (
  world: PracticeWorld,
  {
    startDay,
    setup,
  }: {
    /** Writes what a new day brings: whom to call. */
    readonly startDay: () => void;
    /** What the program writes into a new file. */
    readonly setup?: SetupScript | undefined;
  }
): OperationTable => {
  const { clock, data, operations, ops, program, settings, undo } = world;
  /** The day that is ready in this open file. */
  let readyOn = "";
  const setupTable =
    setup === undefined
      ? {}
      : setupOps(operations, {
          settings,
          ops,
          clock,
          undo,
          script: setup,
          options: program.setup?.options.map(({ value }) => value) ?? [],
        });
  const firstRun = firstRunOps(operations, {
    data,
    settings,
    // A file with the ready lists began with the first start: it is due until it is finished.
    hasRecords: () =>
      setup === undefined &&
      ALL_RECORDS.some(
        (record) =>
          !READY.includes(record.id) &&
          program.isModuleOn(record.module) &&
          world.record(record.id).list({
            search: "",
            filters: {},
            sort: record.list.defaultSort,
            offset: 0,
            limit: 1,
          }).total > 0
      ),
  });
  return {
    ...firstRun,
    ...setupTable,
    /**
     * The first screen of a new file asks for it: the ready lists are written before the answer,
     * or, in a program that asks which, when they are chosen.
     */
    [FIRST_RUN_CHANNELS.get]: (input) => {
      const written =
        program.setup === null
          ? (setupTable[SETUP_CHANNELS.setup]?.({}) as
              { readonly ok: boolean } | undefined)
          : undefined;
      return written?.ok === false
        ? written
        : firstRun[FIRST_RUN_CHANNELS.get]?.(input);
    },
    ...searchOps(operations, {
      sources: searchSources(world),
    }),
    ...operationTable(operations, "shell", {
      /** The program asks for it before its first screen, the scheduler every night. */
      "shell.day.start": operation({
        input: z.object({}).optional(),
        write: true,
        run: () => {
          const today = clock.today();
          if (readyOn !== today) startDay();
          readyOn = today;
          return { today };
        },
      }),
    }),
  };
};

export { shellModule };
