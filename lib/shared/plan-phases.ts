/** A phase of a plan with what is done in it. */
type PlanPhase<Item> = {
  /** Empty for what no phase was written of. */
  readonly name: string;
  readonly items: readonly Item[];
};

/**
 * A plan's items by phase: the program's own phases in their order ("Acil", "Temel", "Estetik"),
 * then those the practice typed as they come, and last what has none.
 */
const phasesOf = <Item extends Readonly<Record<string, unknown>>>(
  items: readonly Item[],
  known: readonly string[]
): readonly PlanPhase<Item>[] => {
  const nameOf = (item: Item): string => String(item["phase"] ?? "");
  const typed = [...new Set(items.map(nameOf))].filter(
    (name) => name !== "" && !known.includes(name)
  );
  return [...known, ...typed, ""]
    .map((name) => ({
      name,
      items: items.filter((item) => nameOf(item) === name),
    }))
    .filter((phase) => phase.items.length > 0);
};

/** What a plan comes to leaves out what was given up; the item's own row still says its amount. */
const isInTotal = (item: Readonly<Record<string, unknown>>): boolean =>
  !["declined", "cancelled"].includes(String(item["item_status"]));

export type { PlanPhase };
export { isInTotal, phasesOf };
