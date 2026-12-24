import {
  DOCUMENT_CHOICE_CHANNELS,
  documentChoiceOps,
} from "@handijitcom/doc-template/sqlite";
import {
  operation,
  operationTable,
  settingsOps,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import type { PracticeWorld } from "../world";

/** A message text of Ayarlar › Mesaj metinleri: never empty. */
const messageText = z
  .string()
  .trim()
  .min(1, "Mesaj metni boş kalmaz.")
  .max(4000);

const whole = (max: number): z.ZodType => z.number().int().min(0).max(max);
/** At most 100.000 TL. */
const fee = whole(10_000_000);
const RULES: Readonly<Record<string, z.ZodType>> = {
  "consent.healthProfession": z.boolean(),
  "calendar.slotMinutes": z.number().int().min(5).max(120),
  "calendar.cancelHours": whole(720),
  "calendar.lateCancelFee": fee,
  "calendar.noShowFee": fee,
  "billing.dueDays": whole(365),
  "billing.paper": z.enum(["invoice", "esmm"]),
};

/** The rule of a setting's value, by its key; a setting without one keeps any JSON value. */
const schemaOf = (key: string): z.ZodType | undefined =>
  key.startsWith("messaging.text.") ? messageText : RULES[key];

const outputItem = z.object({
  output: z.string(),
  record: z.string(),
  layout: z.string().optional(),
  params: z.record(z.string(), z.unknown()).optional(),
});

const outputItems = z.object({ items: z.array(outputItem).min(1) });

/** `core`: the settings, the program's words and the outputs main asks for. */
const coreModule = ({
  operations,
  outputs,
  program,
  settings,
}: PracticeWorld): OperationTable => ({
  ...settingsOps(operations, {
    settings,
    schemaOf,
    terms: program.terms,
  }),
  ...operationTable(operations, "core", {
    [DOCUMENT_CHOICE_CHANNELS.get]: operation({
      input: z.unknown(),
      run: documentChoiceOps(outputs).get,
    }),
    [DOCUMENT_CHOICE_CHANNELS.save]: operation({
      input: z.unknown(),
      undo: "Belge seçenekleri değişti",
      run: documentChoiceOps(outputs).save,
    }),
    // A document only looked at follows its record; `outputs.keep` keeps the one handed out.
    "outputs.render": operation({
      input: outputItem,
      run: (item) => outputs.render(item, { keep: false }),
    }),
    "outputs.merge": operation({
      input: outputItems,
      run: ({ items }) => outputs.merge(items, { keep: false }),
    }),
    // Printed or saved as a PDF (app-kit's `PrintoutProvider`): the paper is out (ORTAK §15).
    "outputs.keep": operation({
      input: outputItems,
      write: true,
      run: ({ items }) => {
        outputs.merge(items);
      },
    }),
    "outputs.excel": operation({ input: outputItem, run: outputs.excel }),
  }),
});

export { coreModule };
