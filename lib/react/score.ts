import { formatNumber } from "@handijitcom/ui";

/** A score as the engine reads it off a filled form. */
type Score = {
  readonly name: string;
  readonly value: number | null;
  readonly missing: readonly string[];
  readonly problem: string | null;
};

const scoreText = ({ missing, problem, value }: Score): string =>
  value !== null
    ? formatNumber(value / 100, 2)
    : missing.length > 0
      ? `Eksik yanıt: ${missing.join(", ")}`
      : (problem ?? "Hesaplanamadı");

export type { Score };
export { scoreText };
