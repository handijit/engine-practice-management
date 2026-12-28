import type { Discount } from "@handijitcom/app-kit";
import type { Kurus, Pct2 } from "@handijitcom/decimal";
import {
  discountOf,
  spreadDiscount,
} from "@handijitcom/engine-practice-management";

/** A line of a paper: what it costs after its own discount, and its part of the whole's. */
type DiscountedLine = {
  readonly base: number;
  readonly whole: number;
  readonly rate: number | null;
};

/**
 * The discount a paper writes under its lines (İskonto): a share where every line has the same one,
 * else an amount. Null where the lines' parts are not what the paper would give each by its price
 * (works discounted one by one on one invoice): each line then keeps its own.
 */
const paperDiscount = (lines: readonly DiscountedLine[]): Discount | null => {
  const amount = lines.reduce((sum, { whole }) => sum + whole, 0);
  if (amount === 0) return null;
  const bases = lines.map(({ base }) => base);
  const isSpread = spreadDiscount(amount, bases).every(
    (share, index) =>
      Math.abs(share - (lines[index] as DiscountedLine).whole) <= 1
  );
  if (!isSpread) return null;
  const [{ rate }] = lines as readonly [DiscountedLine];
  const total = bases.reduce((sum, base) => sum + base, 0);
  return rate !== null &&
    lines.every((line) => line.rate === rate) &&
    discountOf(total, { rate, amount: 0 }) === amount
    ? { rate: rate as Pct2 }
    : { amount: amount as Kurus };
};

export { paperDiscount };
