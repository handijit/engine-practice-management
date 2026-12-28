import type { Discount } from "@handijitcom/app-kit";
import { z } from "zod";

/** The operations' inputs: a record's id, a day, an amount in kuruş. */
const id = z.string().min(1, "Seçin.");
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Tarih yazın.");
const kurus = z
  .number()
  .int()
  .min(1, "Tutar sıfırdan büyük olmalı.")
  .max(100_000_000_000);
/** An operation that asks for nothing. */
const nothing = z.object({}).optional();
const reason = z.string().trim().min(1, "Nedenini yazın.").max(300);
/** A note that may stay empty. */
const optionalText = z.string().trim().max(300).default("");

/** A note as a row keeps it: nothing where nothing was written. */
const noteOf = (text: string): string | null => (text === "" ? null : text);

/** The questions of a refusal (`details.accept`) that were answered with yes. */
const answers = z.array(z.string().max(60)).max(5).default([]);

/** What is taken off a whole work: an amount, or a share of it in hundredths of a percent. */
const discountInput = z
  .union([
    z.object({ amount: kurus }),
    z.object({
      rate: z.number().int().min(1).max(10_000, "İskonto %100'ü geçemez."),
    }),
  ])
  .nullable() as unknown as z.ZodType<Discount | null>;

export {
  answers,
  day,
  discountInput,
  id,
  kurus,
  noteOf,
  nothing,
  optionalText,
  reason,
};
