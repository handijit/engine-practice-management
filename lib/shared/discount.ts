/**
 * What is taken off a whole work: a share of it, worked out again as the work changes, or an amount
 * that stays as it was said. It comes after what was taken off a line by itself.
 */
type WholeDiscount = {
  /** In hundredths of a percent; null: an amount was said. */
  readonly rate: number | null;
  /** In kuruş; of a share, what it comes to. */
  readonly amount: number;
};

/** What a discount takes off `base`: never more than there is. */
const discountOf = (base: number, { amount, rate }: WholeDiscount): number =>
  Math.max(
    0,
    Math.min(base, rate === null ? amount : Math.round((base * rate) / 10_000))
  );

/** An amount over several works by what each costs; the last ones take what rounding leaves. */
const spreadDiscount = (
  amount: number,
  bases: readonly number[]
): readonly number[] => {
  let leftAmount = Math.min(
    amount,
    bases.reduce((sum, base) => sum + base, 0)
  );
  let leftBase = bases.reduce((sum, base) => sum + base, 0);
  return bases.map((base) => {
    const share =
      leftBase === 0 ? 0 : Math.round((leftAmount * base) / leftBase);
    leftAmount -= share;
    leftBase -= base;
    return share;
  });
};

export type { WholeDiscount };
export { discountOf, spreadDiscount };
