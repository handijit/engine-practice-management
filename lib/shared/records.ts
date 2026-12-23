import type { RecordDefinition } from "@handijitcom/engine-kit";

import {
  ANIMAL,
  CLIENT,
  COVERAGE,
  DOSSIER,
  GROUP,
  INSTITUTION,
  OWNER,
  RELATION,
} from "./records/party";

import { APPOINTMENT, RESOURCE, WAITLIST } from "./records/calendar";
import { CONSENT_NOTICE, CONSENT_RECORD } from "./records/consent";
import { ENCOUNTER } from "./records/encounters";
import { CHARGE, EXPENSE_KIND, INSTALMENT, PAYMENT } from "./records/billing";
import { COMMISSION_RULE } from "./records/commission";
import {
  GOODS_RECEIPT,
  LOT,
  PRODUCT,
  PRODUCT_GROUP,
  USAGE,
} from "./records/stock";
import { LAB_ORDER } from "./records/labwork";
import { RECEPTION_VISIT } from "./records/reception";
import { INVOICE, QUOTE } from "./records/invoices";
import { isFollowupKindOf } from "./followups";
import { FOLLOWUP_RULE } from "./records/followups";
import { DIAGNOSIS_CODE, FORM_TEMPLATE, MEASURE_TYPE } from "./records/forms";
import { GOAL, PLAN, PLAN_ITEM } from "./records/plans";
import { RETENTION_RULE } from "./records/retention";
import {
  COVERAGE_RULE,
  PACKAGE,
  PRICE_LIST,
  SERVICE,
} from "./records/services";
import { EMPLOYEE, SKILL } from "./records/staff";

/** The records engine-kit keeps itself (their tables come from the definition). */
const RECORDS: readonly RecordDefinition[] = Object.freeze([]);

/** The records a domain package or the engine's own service keeps (`serviceRecordOps`). */
const SERVICE_RECORDS: readonly RecordDefinition[] = Object.freeze([
  EMPLOYEE,
  SKILL,
  CLIENT,
  OWNER,
  ANIMAL,
  INSTITUTION,
  DOSSIER,
  RELATION,
  COVERAGE,
  GROUP,
  SERVICE,
  PACKAGE,
  PRICE_LIST,
  COVERAGE_RULE,
  PLAN,
  PLAN_ITEM,
  GOAL,
  APPOINTMENT,
  RESOURCE,
  WAITLIST,
  ENCOUNTER,
  FOLLOWUP_RULE,
  CHARGE,
  PAYMENT,
  INSTALMENT,
  EXPENSE_KIND,
  INVOICE,
  QUOTE,
  COMMISSION_RULE,
  PRODUCT_GROUP,
  PRODUCT,
  LOT,
  GOODS_RECEIPT,
  USAGE,
  LAB_ORDER,
  RECEPTION_VISIT,
  FORM_TEMPLATE,
  MEASURE_TYPE,
  DIAGNOSIS_CODE,
  CONSENT_NOTICE,
  CONSENT_RECORD,
  RETENTION_RULE,
] as unknown as readonly RecordDefinition[]);

/** Every record, in the order the export and the import list them. */
const ALL_RECORDS: readonly RecordDefinition[] = Object.freeze([
  ...RECORDS,
  ...SERVICE_RECORDS,
]);

/** Whether a record goes into the Excel export; one that declares no columns stays out. */
const isExported = (record: Pick<RecordDefinition, "export">): boolean =>
  typeof record.export === "object";

/** Whether a spreadsheet can bring the record in. */
const isImported = (record: Pick<RecordDefinition, "import">): boolean =>
  typeof record.import === "object";

/** Whether a program keeps the record: people's files have no owners and no animals. */
const isKept =
  (clients: "animals" | "people") =>
  ({ id }: Pick<RecordDefinition, "id">): boolean =>
    clients === "animals"
      ? id !== CLIENT.id
      : id !== OWNER.id && id !== ANIMAL.id;

type FieldChoice = { readonly value: string };
/**
 * Every record as a program draws and writes it out: without the diagnoses of a program that
 * writes none, and with the reasons to call that it has.
 */
const recordsOf = (
  program: Parameters<typeof isFollowupKindOf>[0]
): readonly RecordDefinition[] =>
  ALL_RECORDS.map((record) => {
    if (record.id === FOLLOWUP_RULE.id) {
      const trigger = record.fields["trigger"] as {
        readonly options: readonly FieldChoice[];
      };
      return {
        ...record,
        fields: {
          ...record.fields,
          trigger: {
            ...trigger,
            options: trigger.options.filter(({ value }) =>
              isFollowupKindOf(program, value)
            ),
          },
        },
      } as unknown as RecordDefinition;
    }
    if (record.id !== ENCOUNTER.id || program.isModuleOn("diagnoses"))
      return record;
    return {
      ...record,
      fields: Object.fromEntries(
        Object.entries(record.fields).filter(([field]) => field !== "diagnoses")
      ),
      list: {
        ...record.list,
        columns: record.list.columns.filter(
          ({ field }) => field !== "diagnoses"
        ),
      },
      export: {
        columns: (
          record.export as { readonly columns: readonly string[] }
        ).columns.filter((field) => field !== "diagnoses"),
      },
    } as RecordDefinition;
  });

export {
  ALL_RECORDS,
  isExported,
  isImported,
  isKept,
  RECORDS,
  recordsOf,
  SERVICE_RECORDS,
};
