import { DOC_TEMPLATE_MODULE } from "@handijitcom/doc-template/sqlite";
import { defineEngineModule } from "@handijitcom/engine-kit/sqlite";
import type {
  EngineModule,
  EngineModuleSpec,
} from "@handijitcom/engine-kit/sqlite";
import { REPORT_MODULE } from "@handijitcom/report/sqlite";

import { ENGINE, PRACTICE_SCHEMA_V1_SQL, PRACTICE_TABLES } from "./schema";

/** The packages' tables, in the engine document's order (section 3.3). */
const PACKAGE_MODULES: readonly EngineModuleSpec[] = [
  REPORT_MODULE,
  DOC_TEMPLATE_MODULE,
];

/** The engine's own module. */
const PRACTICE_MODULE: EngineModule = defineEngineModule({
  name: ENGINE.name,
  layer: "engine",
  tables: PRACTICE_TABLES,
  steps: [PRACTICE_SCHEMA_V1_SQL],
});

/** The migration chain (engine document section 3.3): it only ever grows. */
const PRACTICE_MIGRATION_CHAIN: readonly EngineModule[] = Object.freeze([
  ...PACKAGE_MODULES.map((module) => defineEngineModule(module)),
  PRACTICE_MODULE,
]);

export { PRACTICE_MIGRATION_CHAIN, PRACTICE_MODULE };
