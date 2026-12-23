/** How many steps a measure's axis is drawn in. */
const STEPS = 4;
/** A day-to-day wobble of a hundredth is not drawn as a cliff. */
const LEAST = 0.02;

/**
 * The ends of the axis a measure's course is drawn on: around its own values, on round numbers. From
 * zero, four kilos lost in three months would read as a straight line.
 */
const chartDomain = (values: readonly number[]): readonly [number, number] => {
  const [low, high] = [Math.min(...values), Math.max(...values)];
  const span = Math.max(high - low, Math.abs(high) * LEAST, LEAST);
  const power = 10 ** Math.floor(Math.log10(span / STEPS));
  const step =
    ([1, 2, 5].find((each) => each * power * STEPS >= span) ?? 10) * power;
  // What is never below zero is not drawn there.
  const floor = low >= 0 ? 0 : -Infinity;
  const round = (value: number): number => Number(value.toPrecision(12));
  return [
    round(Math.max(floor, (Math.ceil(low / step) - 1) * step)),
    round((Math.floor(high / step) + 1) * step),
  ];
};

export { chartDomain };
