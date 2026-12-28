import type {
  CustomerStatement,
  CustomerStatementRow,
} from "@handijitcom/domain-party";

type Kurus = CustomerStatementRow["debit"];

/** What a day really changed of a charge's debt, whatever owes it: the charge or instalments. */
type ChargeChange = {
  readonly charge: string;
  /** Below zero when less is owed. */
  readonly amount: number;
  readonly isCancelled: boolean;
  /** What the charge is called, what it is and what was done; one taken back says so. */
  readonly name: Pick<CustomerStatementRow, "description" | "label" | "type">;
};

const signed = ({ credit, debit }: CustomerStatementRow): number =>
  debit - credit;
const isPlan = ({ document }: CustomerStatementRow): boolean =>
  document === "instalmentPlan";
const sumOf = (amounts: Iterable<number>): number =>
  [...amounts].reduce((sum, amount) => sum + amount, 0);

/**
 * A day's rows with the work at its own amount. A payment plan takes the debt of its charges and
 * owes it by its instalments, and gives it back when it is given up: on that day the two add up to
 * nothing and say nothing to whoever pays. What is left of the day is what was really charged or
 * taken off. Rows that do not add up so (a merge brought the plan alone) all stay.
 */
const foldDay = (
  rows: readonly CustomerStatementRow[],
  changes: readonly ChargeChange[],
  isMarked: boolean
): readonly CustomerStatementRow[] => {
  const written = new Map<string, number>();
  for (const row of rows)
    if (row.document === "charge")
      written.set(
        row.documentId,
        (written.get(row.documentId) ?? 0) + signed(row)
      );
  const real = new Map(changes.map((change) => [change.charge, change]));
  const moved = new Set(
    [...new Set([...written.keys(), ...real.keys()])].filter(
      (charge) => (written.get(charge) ?? 0) !== (real.get(charge)?.amount ?? 0)
    )
  );
  const hidden =
    sumOf(rows.filter(isPlan).map(signed)) +
    sumOf([...moved].map((charge) => written.get(charge) ?? 0));
  if (
    hidden !== sumOf([...moved].map((charge) => real.get(charge)?.amount ?? 0))
  )
    return rows;
  const [{ date }] = rows as readonly [CustomerStatementRow];
  const rowOf = (charge: string): readonly CustomerStatementRow[] => {
    moved.delete(charge);
    const change = real.get(charge);
    if (change === undefined || change.amount === 0) return [];
    const { amount, isCancelled, name } = change;
    return [
      {
        id: `${charge}|${date}`,
        date,
        document: "charge",
        documentId: charge,
        number: "",
        ...name,
        debit: Math.max(0, amount) as Kurus,
        credit: Math.max(0, -amount) as Kurus,
        balance: 0 as Kurus,
        ...(isMarked && isCancelled
          ? amount > 0
            ? { isCancelled: true }
            : { isReversal: true }
          : {}),
      },
    ];
  };
  const shown = new Set(moved);
  // One whose own row the plan of the same day has emptied stands where the plan stood.
  const emptied = [...moved].filter((charge) => !written.has(charge));
  return rows.flatMap((row) =>
    isPlan(row)
      ? emptied.splice(0).flatMap(rowOf)
      : row.document === "charge" && shown.has(row.documentId)
        ? moved.has(row.documentId)
          ? rowOf(row.documentId)
          : []
        : [row]
  );
};

/** The statement without the days' moves between charges and their instalments; its sums stay. */
const withoutPlanMoves = (
  statement: CustomerStatement,
  {
    changesOf,
    isLive,
    isMarked,
  }: {
    readonly changesOf: (day: string) => readonly ChargeChange[];
    readonly isLive: (charge: string) => boolean;
    /** Whether the rows say what is cancelled and what cancels. */
    readonly isMarked: boolean;
  }
): CustomerStatement => {
  const days = new Map<string, CustomerStatementRow[]>();
  for (const row of statement.rows) {
    const day = days.get(row.date);
    if (day === undefined) days.set(row.date, [row]);
    else day.push(row);
  }
  let balance: number = statement.opening;
  const rows = [...days].flatMap(([day, all]) =>
    (all.some(isPlan) ? foldDay(all, changesOf(day), isMarked) : all).map(
      ({ isCancelled, ...row }): CustomerStatementRow => {
        balance += signed({ ...row });
        return {
          ...row,
          balance: balance as Kurus,
          // Owed by its instalments, a charge has no debt of its own and is not cancelled for that.
          ...(isCancelled === true &&
          !(row.document === "charge" && isLive(row.documentId))
            ? { isCancelled }
            : {}),
        };
      }
    )
  );
  return {
    ...statement,
    rows,
    debitTotal: sumOf(rows.map(({ debit }) => debit)) as Kurus,
    creditTotal: sumOf(rows.map(({ credit }) => credit)) as Kurus,
  };
};

export type { ChargeChange };
export { withoutPlanMoves };
