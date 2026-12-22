import {
  ALL_RECORDS,
  FOLLOWUP_RULE,
  PRODUCT_GROUP,
} from "@handijitcom/engine-practice-management";
import {
  firstRunOps,
  operation,
  operationTable,
  searchOps,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";

import { searchSources } from "../search";
import type { PracticeWorld } from "../world";
import { z } from "zod";

/** A new file has the program's own rules and kinds of product. */
const READY: readonly string[] = [FOLLOWUP_RULE.id, PRODUCT_GROUP.id];

/** `shell`: the first start, the start of a day and the search in the top bar. */
const shellModule = (
  world: PracticeWorld,
  /** Writes what a new day brings: whom to call. */
  startDay: () => void
): OperationTable => {
  const { clock, data, operations, program, settings } = world;
  /** The day that is ready in this open file. */
  let readyOn = "";
  return {
    ...firstRunOps(operations, {
      data,
      settings,
      hasRecords: () =>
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
    }),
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
