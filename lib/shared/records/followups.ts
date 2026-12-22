import { defineRecord } from "@handijitcom/engine-kit";
import type { FieldMap } from "@handijitcom/engine-kit";

import { FOLLOWUP_KINDS, STEP_KINDS } from "../followups";

/** The field that holds a kind's own measure. */
const measureField = (kind: string): string => `${kind}_value`;

const isStep = {
  field: "trigger",
  is: STEP_KINDS.map(({ id }) => id),
};

/**
 * Takip kuralı (`followups.rule`): when somebody is called again. The program has a rule of each
 * kind with a measure; the practice writes its own of the kinds that count days.
 */
const FOLLOWUP_RULE = defineRecord({
  id: "followup_rule",
  module: "followups",
  class: "main",
  channel: "followups.rule",
  terms: { one: "followupRule", many: "followupRule.plural" },
  fields: {
    name: { kind: "text", label: "Ad", required: true, maxLength: 80 },
    trigger: {
      kind: "choice",
      label: "Neye göre",
      required: true,
      default: "service_done",
      options: [...FOLLOWUP_KINDS, ...STEP_KINDS].map(({ id, label }) => ({
        value: id,
        label,
      })),
    },
    ...Object.fromEntries(
      FOLLOWUP_KINDS.map(({ id, rule }) => [
        measureField(id),
        {
          kind: "integer",
          label: rule,
          required: true,
          min: 0,
          max: 3650,
          visibleWhen: { field: "trigger", is: id },
        },
      ])
    ),
    chronic_group: {
      kind: "text",
      label: "Tanı grubu",
      required: true,
      maxLength: 80,
      help: "Tanı listesinde tanının yanına yazdığınız grup.",
      visibleWhen: { field: "trigger", is: "diagnosis_group" },
    },
    steps: {
      kind: "text",
      label: "Kaç gün sonra",
      maxLength: 80,
      help: "Birden çoksa virgülle ayırın: 7, 30, 90",
      visibleWhen: isStep,
    },
    every: {
      kind: "integer",
      label: "Sonra kaç günde bir",
      min: 1,
      max: 3650,
      help: "Tekrarı yoksa boş bırakın.",
      visibleWhen: isStep,
    },
    max_attempts: {
      kind: "integer",
      label: "En çok kaç kez aranır",
      required: true,
      default: 3,
      min: 1,
      max: 20,
    },
    retry_days: {
      kind: "integer",
      label: "Ulaşılamayan kaç gün sonra aranır",
      required: true,
      default: 3,
      min: 1,
      max: 365,
    },
    active: { kind: "boolean", label: "Kullanımda", default: true },
    when: { kind: "text", label: "Ne zaman", readOnly: true },
  } as FieldMap,
  title: "name",
  list: {
    columns: [
      { field: "name" },
      { field: "trigger", sortable: false },
      { field: "when", sortable: false },
      { field: "active", sortable: false, priority: 1 },
    ],
    defaultSort: { field: "name", direction: "asc" },
  },
  import: false,
  export: false,
  print: false,
});

export { FOLLOWUP_RULE, measureField };
