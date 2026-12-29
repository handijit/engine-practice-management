import { companyVatRate } from "@handijitcom/app-kit";
import type { Pct2 } from "@handijitcom/decimal";
import { searchText } from "@handijitcom/data";
import type { TableDefinition } from "@handijitcom/data";
import type { DataContext } from "@handijitcom/data/sqlite";
import type { DocumentLook } from "@handijitcom/doc-template";
import type { Outputs } from "@handijitcom/doc-template/sqlite";
import {
  createDocTemplateStore,
  createOutputs,
} from "@handijitcom/doc-template/sqlite";
import type { PracticeProgramDefinition } from "@handijitcom/engine-practice-management";
import {
  DOCUMENT_RULES,
  OUTPUT_NAMES,
  settingDefaultsOf,
  SETUP_SETTING,
} from "@handijitcom/engine-practice-management";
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

import { FIRST_PAGE_RULES, FIRST_STYLESHEET } from "./first-look-1.0.0";
import { createHooks } from "./hooks";
import type { PracticeHooks } from "./hooks";
import { paperName } from "./paper-names";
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
 * The program as the file's kind of practice, asked at every use: a new file learns what it is
 * after it was opened, and what was already handed the program follows it.
 */
const programOfFile = (
  base: PracticeProgramDefinition,
  chosen: () => readonly string[]
): PracticeProgramDefinition => {
  if (!base.setup?.options.some(({ changes }) => changes !== undefined))
    return base;
  const kinds = new Map<string, PracticeProgramDefinition>();
  const now = (): PracticeProgramDefinition => {
    const kind = chosen();
    const key = kind.join();
    const known = kinds.get(key) ?? base.as(kind);
    kinds.set(key, known);
    return known;
  };
  const words = [
    ...new Set([
      ...Object.keys(base.terms),
      ...base.setup.options.flatMap(({ changes }) =>
        Object.keys(changes?.terms ?? {})
      ),
    ]),
  ];
  return {
    ...base,
    get bar() {
      return now().bar;
    },
    get followups() {
      return now().followups;
    },
    get hasGroups() {
      return now().hasGroups;
    },
    get hasMeasuresTab() {
      return now().hasMeasuresTab;
    },
    get hasMedicines() {
      return now().hasMedicines;
    },
    get lists() {
      return now().lists;
    },
    get menu() {
      return now().menu;
    },
    get plans() {
      return now().plans;
    },
    terms: Object.defineProperties(
      {},
      Object.fromEntries(
        words.map((key) => [
          key,
          { enumerable: true, get: () => now().term(key) },
        ])
      )
    ),
    term: (key) => now().term(key),
    lookup: (key) => now().lookup(key),
    text: (ref) => now().text(ref),
  };
};

/**
 * What the programs of engine 1.0.0 printed had one look, whose name the file does not hold: that
 * version's stylesheet and pages, over the font files, which are the same.
 */
const firstLook = ({ stylesheet, pageRules }: DocumentLook): DocumentLook => ({
  stylesheet: [
    ...Array.from(
      stylesheet.matchAll(/@font-face\s*\{[^}]*\}/g),
      ([face]) => face
    ),
    FIRST_STYLESHEET,
  ].join("\n"),
  pageRules: { ...pageRules, ...FIRST_PAGE_RULES },
});

/**
 * One open file's services, made once and handed to every module: engine-kit's world, the
 * company's clock, the settings and the outputs. A module adds the domain services it owns.
 */
const createWorld = (
  engine: EngineWorld,
  { program: base, sectorTables, stylesheet }: WorldOptions
): PracticeWorld => {
  const { context, undo } = engine;
  const { data, transaction } = context;
  // A search over text that has no folded column of its own: short lists only.
  engine.db.raw.function(
    "practice_fold",
    { deterministic: true },
    (value: unknown) => searchText(String(value))
  );
  const settings = createSettingStore(data, {
    table: SETTING_TABLE,
    defaults: settingDefaultsOf(base),
  });
  const program = programOfFile(
    base,
    () => settings.read(SETUP_SETTING) as readonly string[]
  );
  const hooks = createHooks(context.events);
  const services = createServices(
    context,
    hooks,
    sectorTables,
    program,
    () => companyVatRate(settings) as Pct2 | null
  );
  const records = new Map<string, RecordService>();
  const operations: OperationWorld = {
    isModuleOn: program.isModuleOn,
    track: undo.track,
    transaction,
  };
  const clock = createCompanyClock(data);
  const outputs = createOutputs({
    data,
    store: createDocTemplateStore(data),
    company: () => companyLetterhead(data, settings),
    stylesheet,
    firstLook,
  });
  return {
    ...engine,
    program,
    data,
    operations,
    clock,
    settings,
    outputs: {
      ...outputs,
      register: (provider) => {
        const name = program.outputNames[provider.code];
        outputs.register({
          choices: DOCUMENT_RULES[provider.code] ?? {},
          fileName: (record, params, printed) =>
            paperName(name ?? (OUTPUT_NAMES[provider.code] as string), {
              record,
              params,
              printed,
              today: clock.today(),
            }),
          ...provider,
        });
      },
    },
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
