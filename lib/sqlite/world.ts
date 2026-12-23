import { searchText } from "@handijitcom/data";
import type { TableDefinition } from "@handijitcom/data";
import type { DataContext } from "@handijitcom/data/sqlite";
import type { Outputs } from "@handijitcom/doc-template/sqlite";
import {
  createDocTemplateStore,
  createOutputs,
} from "@handijitcom/doc-template/sqlite";
import type { PracticeProgramDefinition } from "@handijitcom/engine-practice-management";
import { SETTING_DEFAULTS } from "@handijitcom/engine-practice-management";
import { serviceRecordOps } from "@handijitcom/engine-kit";
import type {
  FieldMap,
  RecordDefinition,
  RecordService,
} from "@handijitcom/engine-kit";
import {
  companyLetterhead,
  createCompanyClock,
  createSettingStore,
} from "@handijitcom/engine-kit/sqlite";
import type {
  CompanyClock,
  EngineWorld,
  OperationTable,
  OperationWorld,
  SettingStore,
} from "@handijitcom/engine-kit/sqlite";

import { createHooks } from "./hooks";
import type { PracticeHooks } from "./hooks";
import { SETTING_TABLE } from "./schema";
import { createPrivacy } from "./privacy";
import type { PrivacyService } from "./privacy";
import { createServices } from "./services";
import type { PracticeServices } from "./services";

/** What a world is made with. */
type WorldOptions = {
  readonly program: PracticeProgramDefinition;
  /** The documents' stylesheet (`readDocumentCss()`). */
  readonly stylesheet: string;
  /** The sector's own tables. */
  readonly sectorTables: readonly TableDefinition[];
};

/** One open file's services (`createWorld`). */
type PracticeWorld = EngineWorld & {
  readonly program: PracticeProgramDefinition;
  readonly data: DataContext;
  readonly operations: OperationWorld;
  readonly clock: CompanyClock;
  readonly settings: SettingStore;
  readonly outputs: Outputs;
  /** The domain packages' services. */
  readonly services: PracticeServices;
  /** Notices, consents, retention rules and destruction. */
  readonly privacy: PrivacyService;
  /** What the later modules and the sector add to the earlier ones. */
  readonly hooks: PracticeHooks;
  /**
   * A record's channels over the service that keeps it, known from then on to the records that
   * refer to it.
   */
  readonly bridge: <F extends FieldMap>(
    definition: RecordDefinition<F>,
    service: RecordService
  ) => OperationTable;
  /** The service of a record a module bridged. */
  readonly record: (id: string) => RecordService;
};

/**
 * One open file's services, made once and handed to every module: engine-kit's world, the
 * company's clock, the settings and the outputs. A module adds the domain services it owns.
 */
const createWorld = (
  engine: EngineWorld,
  { program, sectorTables, stylesheet }: WorldOptions
): PracticeWorld => {
  const { context, undo } = engine;
  const { data, transaction } = context;
  // A search over text that has no folded column of its own: short lists only.
  engine.db.raw.function(
    "practice_fold",
    { deterministic: true },
    (value: unknown) => searchText(String(value))
  );
  const hooks = createHooks(context.events);
  const services = createServices(
    context,
    hooks,
    sectorTables,
    program.followups
  );
  const records = new Map<string, RecordService>();
  const operations: OperationWorld = {
    isModuleOn: program.isModuleOn,
    track: undo.track,
    transaction,
  };
  return {
    ...engine,
    program,
    data,
    operations,
    clock: createCompanyClock(data),
    settings: createSettingStore(data, {
      table: SETTING_TABLE,
      defaults: SETTING_DEFAULTS,
    }),
    outputs: createOutputs({
      data,
      store: createDocTemplateStore(data),
      company: () => companyLetterhead(data),
      stylesheet,
    }),
    hooks,
    services,
    privacy: createPrivacy(engine, services, hooks, sectorTables),
    bridge: (definition, service) => {
      records.set(definition.id, service);
      return serviceRecordOps(definition, service, {
        track: undo.track,
        isModuleOn: program.isModuleOn,
        text: program.text,
        transaction,
        batches: engine.serviceImports,
        refs: (record) => records.get(record),
      });
    },
    record: (id) => records.get(id) as RecordService,
  };
};

export type { PracticeWorld, WorldOptions };
export { createWorld };
