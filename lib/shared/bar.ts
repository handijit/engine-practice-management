/**
 * The figures of the strip under every page. Each is the count or the sum of the list it opens, read
 * of that list's own channel: a figure and its list cannot say two things.
 */
type BarKind = "count" | "money";
type BarFigureId =
  | "visits"
  | "waiting"
  | "active"
  | "receivable"
  /** What the institutions owe together. */
  | "institutions"
  | "cash"
  | "bank"
  | "critical"
  /** Whom a reason of the sector's own calls today ("Aşısı gelen"). */
  | `calls:${string}`;

type BarFigure = {
  readonly id: BarFigureId;
  readonly kind: BarKind;
  /** The key of its word: a sector says it its own way. Null: said with the menu's word for the files. */
  readonly label: string | null;
  /** The module it counts in; a program without it cannot ask for the figure. */
  readonly module?: string;
};

const FIGURES: Readonly<
  Record<
    Exclude<BarFigureId, `calls:${string}`> | "calls",
    Omit<BarFigure, "id">
  >
> = Object.freeze({
  visits: { kind: "count", label: "bar.visits" },
  waiting: { kind: "count", label: "bar.waiting", module: "reception" },
  active: { kind: "count", label: null },
  calls: { kind: "count", label: "bar.calls" },
  receivable: { kind: "money", label: "bar.receivable" },
  institutions: { kind: "money", label: "bar.institutions" },
  cash: { kind: "money", label: "bar.cash" },
  bank: { kind: "money", label: "bar.bank" },
  critical: { kind: "count", label: "bar.critical", module: "stock" },
});

/** What a program shows when it does not say. */
const DEFAULT_BAR: readonly BarFigureId[] = Object.freeze([
  "visits",
  "receivable",
  "cash",
  "bank",
]);

const isCalls = (id: BarFigureId): id is `calls:${string}` =>
  id.startsWith("calls:");

/** A figure's description; undefined for one the engine does not have. */
const barFigure = (id: BarFigureId): BarFigure | undefined => {
  const found = (FIGURES as Readonly<Record<string, Omit<BarFigure, "id">>>)[
    isCalls(id) ? "calls" : id
  ];
  return found === undefined || id === ("calls" as BarFigureId)
    ? undefined
    : { id, ...found };
};

/** The reason of `calls:<reason>`; null for the other figures. */
const barReason = (id: BarFigureId): string | null =>
  isCalls(id) ? id.slice("calls:".length) : null;

export type { BarFigure, BarFigureId, BarKind };
export { barFigure, barReason, DEFAULT_BAR };
