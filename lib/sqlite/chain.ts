import { ACCESS_MODULE } from "@handijitcom/access/sqlite";
import { PRINT_MODULE } from "@handijitcom/print/sqlite";
import { REPORT_MODULE } from "@handijitcom/report/sqlite";
import { DOC_TEMPLATE_MODULE } from "@handijitcom/doc-template/sqlite";
import { PARTY_MODULE } from "@handijitcom/domain-party/sqlite";
import { TAX_MODULE } from "@handijitcom/domain-tax/sqlite";
import { CUSTOM_FIELD_MODULE } from "@handijitcom/domain-custom-field/sqlite";
import { ATTACHMENT_MODULE } from "@handijitcom/domain-attachment/sqlite";
import { REMINDER_MODULE } from "@handijitcom/domain-reminder/sqlite";
import {
  dropInheritedVatRates,
  PRODUCT_MODULE,
} from "@handijitcom/domain-product/sqlite";
import { STOCK_MODULE } from "@handijitcom/domain-stock/sqlite";
import { COMMERCIAL_DOCUMENT_MODULE } from "@handijitcom/domain-commercial-document/sqlite";
import { TREASURY_MODULE } from "@handijitcom/domain-treasury/sqlite";
import { BILLING_SCHEDULE_MODULE } from "@handijitcom/domain-billing-schedule/sqlite";
import { SCHEDULING_MODULE } from "@handijitcom/domain-scheduling/sqlite";
import { EMPLOYEE_MODULE } from "@handijitcom/domain-employee/sqlite";
import { ENTITLEMENT_MODULE } from "@handijitcom/domain-entitlement/sqlite";
import { DYNAMIC_FORM_MODULE } from "@handijitcom/domain-dynamic-form/sqlite";
import { COMMISSION_MODULE } from "@handijitcom/domain-commission/sqlite";
import { PRIVACY_MODULE } from "@handijitcom/domain-privacy/sqlite";
import { DEFAULT_VAT_RATE } from "@handijitcom/engine-practice-management";
import type { Pct2 } from "@handijitcom/decimal";
import { defineEngineModule } from "@handijitcom/engine-kit/sqlite";
import type {
  EngineModule,
  EngineModuleSpec,
} from "@handijitcom/engine-kit/sqlite";

import {
  CHARGE_DAYS_SQL,
  COMMISSION_INDEX_SQL,
  DAY_STAFF_SQL,
  ENCOUNTER_SUPPLIES_SQL,
  ENGINE,
  INSTALMENT_DAYS_SQL,
  MENTION_INDEX_SQL,
  PRACTICE_SCHEMA_V1_SQL,
  PRACTICE_SCHEMA_V2_SQL,
  PRACTICE_TABLES,
} from "./schema";

/** The packages' tables, in the engine document's order (section 3.3). */
const PACKAGE_MODULES: readonly EngineModuleSpec[] = [
  ACCESS_MODULE,
  PRINT_MODULE,
  REPORT_MODULE,
  DOC_TEMPLATE_MODULE,
  PARTY_MODULE,
  TAX_MODULE,
  CUSTOM_FIELD_MODULE,
  ATTACHMENT_MODULE,
  REMINDER_MODULE,
  PRODUCT_MODULE,
  STOCK_MODULE,
  COMMERCIAL_DOCUMENT_MODULE,
  TREASURY_MODULE,
  BILLING_SCHEDULE_MODULE,
  SCHEDULING_MODULE,
  EMPLOYEE_MODULE,
  ENTITLEMENT_MODULE,
  DYNAMIC_FORM_MODULE,
  COMMISSION_MODULE,
  PRIVACY_MODULE,
];

/** The engine's own module. */
const PRACTICE_MODULE: EngineModule = defineEngineModule({
  name: ENGINE.name,
  layer: "engine",
  tables: PRACTICE_TABLES,
  steps: [
    PRACTICE_SCHEMA_V1_SQL,
    PRACTICE_SCHEMA_V2_SQL,
    // Every card had to have a rate until now; one that is the company's is the company's to change.
    (db) => {
      dropInheritedVatRates(db, {
        companyRate: () => DEFAULT_VAT_RATE as Pct2,
      });
    },
    CHARGE_DAYS_SQL,
    INSTALMENT_DAYS_SQL,
    DAY_STAFF_SQL,
    COMMISSION_INDEX_SQL,
    MENTION_INDEX_SQL,
    ENCOUNTER_SUPPLIES_SQL,
  ],
});

/** The migration chain (engine document section 3.3): it only ever grows. */
const PRACTICE_MIGRATION_CHAIN: readonly EngineModule[] = Object.freeze([
  ...PACKAGE_MODULES.map((module) => defineEngineModule(module)),
  PRACTICE_MODULE,
]);

export { PRACTICE_MIGRATION_CHAIN, PRACTICE_MODULE };
