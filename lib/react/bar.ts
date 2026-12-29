import { barFigure, barReason } from "@handijitcom/engine-practice-management";
import type { ProgramBar } from "@handijitcom/app-kit/program-react";
import type {
  BarFigureId,
  PracticeProgramDefinition,
} from "@handijitcom/engine-practice-management";

import { subjectOf } from "./menu";
import type { Route } from "./routes";

/** The figures above none that wait for somebody. */
const isWaiting = (id: BarFigureId): boolean =>
  id === "critical" || barReason(id) !== null;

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
    case "institutions":
      return { view: "institutions", tab: "institutions" };
    case "critical":
      return { view: "stock", tab: "critical" };
    case "cash":
    case "bank":
      return { view: "billing", tab: "cash" };
    default:
      return { view: "calendar", tab: "calendar", isToday: true };
  }
};

/** The figures under every page of a program, in its own words, each with the list it opens. */
const barOf = (program: PracticeProgramDefinition): ProgramBar<Route> => ({
  items: program.bar.flatMap((id) => {
    const figure = barFigure(id);
    return figure === undefined
      ? []
      : [
          {
            id,
            label:
              figure.label === null
                ? `Aktif ${program.term(subjectOf(program)).toLocaleLowerCase("tr")}`
                : program.term(figure.label),
            kind: figure.kind,
            open: routeOf(id),
            isWarning: isWaiting(id),
          },
        ];
  }),
  read: (run) => run("dashboard.bar"),
});

export { barOf };
