import type { PracticeProgramDefinition } from "@handijitcom/engine-practice-management";
import type { ReactNode } from "react";
import { BarChart, Gear, House, People } from "react-bootstrap-icons";

import type { Route } from "./routes";

type MenuItem = {
  readonly label: string;
  readonly route: Route;
  /** The other screens the item is current on (a record's page under its list). */
  readonly matches?: readonly Route["view"][];
  readonly icon: ReactNode;
};

/** The word the program calls its files by: its people, or its animals. */
const subjectOf = ({
  clients,
}: Pick<PracticeProgramDefinition, "clients">): "animal" | "client" =>
  clients === "animals" ? "animal" : "client";

/** The program's sidebar, in its own order and words. */
const menuOf = (
  program: PracticeProgramDefinition
): readonly (MenuItem & { readonly id: string })[] => {
  const items: Readonly<
    Record<PracticeProgramDefinition["menu"][number], MenuItem>
  > = {
    today: { label: "Bugün", route: { view: "today" }, icon: <House /> },
    clients: {
      label: program.term(`${subjectOf(program)}.plural`),
      route: { view: "clients" },
      matches: ["client", "new-client", "owner", "procedure", "form"],
      icon: <People />,
    },
    reports: {
      label: "Raporlar",
      route: { view: "reports" },
      matches: ["report"],
      icon: <BarChart />,
    },
  };
  return program.menu.map((id) => ({ id, ...items[id] }));
};

const SETTINGS_ITEM = {
  id: "settings",
  route: { view: "settings" } as Route,
  matches: [
    "import",
    "institution",
    "form-template",
    "employee",
    "service",
    "disposal",
  ] as const,
  icon: <Gear />,
};

export { menuOf, SETTINGS_ITEM, subjectOf };
