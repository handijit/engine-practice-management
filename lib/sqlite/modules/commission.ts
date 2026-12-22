import {
  statementDocumentData,
  statementTemplate,
} from "@handijitcom/domain-commission";
import type { CommissionPeriods } from "@handijitcom/domain-commission";
import {
  commissionPeriodOps,
  commissionRuleRecord,
} from "@handijitcom/domain-commission/sqlite";
import {
  COMMISSION_RULE,
  COMMISSION_WORDS,
  OUTPUT_NAMES,
  PRACTICE_COMMISSION_TEXTS,
  practiceError,
} from "@handijitcom/engine-practice-management";
import type { RecordService } from "@handijitcom/engine-kit";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";

import type { PracticeWorld } from "../world";

/** `commission`: the rules, and the months computed, agreed and paid. */
const commissionModule = (
  { bridge, clock, operations, outputs, services }: PracticeWorld,
  periods: CommissionPeriods
): OperationTable => {
  const rules = commissionRuleRecord(services.commission, {
    scopes: { services: "service" },
  }) as RecordService;

  outputs.register({
    code: "commission-statement",
    layouts: { A4: statementTemplate(PRACTICE_COMMISSION_TEXTS) },
    title: (periodId) =>
      `${OUTPUT_NAMES["commission-statement"] as string} · ${periods.statement(periodId).period.label}`,
    data: (periodId, company, { staff }) => {
      const statement = periods.statement(
        periodId,
        typeof staff === "string" ? staff : undefined
      );
      if (statement.entries.length === 0)
        throw practiceError("NOT_FOUND", "Bu dönemde hakediş yok.");
      return statementDocumentData({
        statement,
        company,
        printedOn: clock.today(),
        texts: PRACTICE_COMMISSION_TEXTS,
        sourceOf: periods.sourceOf,
      }) as unknown as Record<string, unknown>;
    },
  });

  return {
    ...bridge(COMMISSION_RULE, {
      ...rules,
      save: (input, previous) => {
        const method = input.values["method"] ?? previous?.["method"];
        return rules.save(
          {
            ...input,
            values: {
              ...input.values,
              ...(method === "percent" ? { amount: null } : { rate: null }),
            },
          },
          previous
        );
      },
    }),
    ...commissionPeriodOps(operations, periods, {
      pay: true,
      texts: COMMISSION_WORDS,
    }),
  };
};

export { commissionModule };
