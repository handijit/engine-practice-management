import { barFigure, barReason } from "@handijitcom/engine-practice-management";
import type {
  BarFigureId,
  BarKind,
  PracticeProgramDefinition,
} from "@handijitcom/engine-practice-management";

import type { Route } from "./routes";

type BarItem = {
  readonly id: BarFigureId;
  readonly label: string;
  readonly kind: BarKind;
  /** The list the figure counts or adds up. */
  readonly open: Route;
};

const routeOf = (id: BarFigureId): Route => {
  const reason = barReason(id);
  if (reason !== null) return { view: "followups", tab: `sector:${reason}` };
  switch (id) {
    case "waiting":
      return { view: "reception", tab: "waiting" };
    case "active":
      return { view: "clients", tab: "active" };
    case "receivable":
      return { view: "clients", tab: "debtors" };
    case "critical":
      return { view: "stock", tab: "critical" };
    case "cash":
    case "bank":
      return { view: "billing", tab: "cash" };
    default:
      return { view: "calendar" };
  }
};

/** The figures under every page of a program, in its own words, each with the list it opens. */
const barOf = (program: PracticeProgramDefinition): readonly BarItem[] =>
  program.bar.flatMap((id) => {
    const figure = barFigure(id);
    return figure === undefined
      ? []
      : [
          {
            id,
            label: program.term(figure.label),
            kind: figure.kind,
            open: routeOf(id),
          },
        ];
  });

export type { BarItem };
export { barOf };
