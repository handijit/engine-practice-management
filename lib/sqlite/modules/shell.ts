import {
  ALL_RECORDS,
  FOLLOWUP_RULE,
  PRODUCT_GROUP,
} from "@handijitcom/engine-practice-management";
import { firstRunOps, searchOps } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";

import { searchSources } from "../search";
import type { PracticeWorld } from "../world";

/** A new file has the program's own rules and kinds of product. */
const READY: readonly string[] = [FOLLOWUP_RULE.id, PRODUCT_GROUP.id];

/** `shell`: the first start and the search in the top bar. */
const shellModule = (world: PracticeWorld): OperationTable => {
  const { data, operations, program, settings } = world;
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
  };
};

export { shellModule };
