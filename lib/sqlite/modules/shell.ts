import {
  ALL_RECORDS,
  ANIMAL,
  CLIENT,
  INSTITUTION,
  OWNER,
} from "@handijitcom/engine-practice-management";
import type { RecordServiceRow } from "@handijitcom/engine-kit";
import { firstRunOps, searchOps } from "@handijitcom/engine-kit/sqlite";
import type {
  OperationTable,
  SearchSource,
} from "@handijitcom/engine-kit/sqlite";
import { formatPhoneInput } from "@handijitcom/tr";

import type { PracticeWorld } from "../world";

const line = (...parts: readonly unknown[]): string =>
  parts.filter((part) => typeof part === "string" && part !== "").join(" · ");

/** `shell`: the first start and the search in the top bar. */
const shellModule = (world: PracticeWorld): OperationTable => {
  const { data, operations, program, settings } = world;
  const source = (
    record: { readonly id: string; readonly module: string },
    subtitle: (row: RecordServiceRow) => string
  ): SearchSource => ({
    module: record.module,
    find: (text, limit) =>
      world
        .record(record.id)
        .list({
          search: text,
          filters: {},
          sort: { field: "name", direction: "asc" },
          offset: 0,
          limit,
        })
        .rows.map((row) => ({
          kind: record.id,
          id: row.id,
          title: row["name"] as string,
          subtitle: subtitle(row),
        })),
  });
  return {
    ...firstRunOps(operations, {
      data,
      settings,
      hasRecords: () =>
        ALL_RECORDS.some(
          (record) =>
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
      sources: [
        source(CLIENT, (row) =>
          line(row["file_no"], formatPhoneInput(row["phone"]))
        ),
        source(ANIMAL, (row) =>
          line(row["file_no"], formatPhoneInput(row["owner_phone"]))
        ),
        source(OWNER, (row) => formatPhoneInput(row["phone"])),
        source(INSTITUTION, () => program.term("institution")),
      ],
    }),
  };
};

export { shellModule };
