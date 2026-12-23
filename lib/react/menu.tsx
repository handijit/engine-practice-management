import type { PracticeProgramDefinition } from "@handijitcom/engine-practice-management";
import type { ReactNode } from "react";
import {
  BarChart,
  BoxSeam,
  BoxArrowUpRight,
  Building,
  Calendar3,
  CashCoin,
  CashStack,
  Gear,
  House,
  ListCheck,
  DoorOpen,
  People,
  PersonBadge,
  ShieldLock,
  Tags,
  Telephone,
  UiChecks,
} from "react-bootstrap-icons";

import type { Route } from "./routes";
import type { SectorPage } from "./slots";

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

/** What a file is found by, as the search boxes say it. */
const searchTextOf = ({
  clients,
  term,
}: Pick<PracticeProgramDefinition, "clients" | "term">): string =>
  clients === "animals"
    ? `${term("animal")}, ${term("owner").toLocaleLowerCase("tr")}, telefon ya da mikroçip`
    : "Ad, telefon ya da dosya no";

/** The program's sidebar, in its own order and words. */
const menuOf = (
  program: PracticeProgramDefinition,
  pages: readonly SectorPage[] = []
): readonly (MenuItem & { readonly id: string })[] => {
  const items: Readonly<
    Record<PracticeProgramDefinition["menu"][number], MenuItem>
  > = {
    today: { label: "Bugün", route: { view: "today" }, icon: <House /> },
    calendar: {
      label: program.term("page.calendar"),
      route: { view: "calendar" },
      icon: <Calendar3 />,
    },
    clients: {
      label: program.term(`${subjectOf(program)}.plural`),
      route: { view: "clients" },
      matches: [
        "client",
        "new-client",
        "owner",
        "procedure",
        "form",
        "encounter",
      ],
      icon: <People />,
    },
    plans: {
      label: program.term("plan.menu"),
      route: { view: "plans" },
      matches: ["plan"],
      icon: <ListCheck />,
    },
    reception: {
      label: program.term("page.reception"),
      route: { view: "reception" },
      icon: <DoorOpen />,
    },
    labwork: {
      label: "Laboratuvar",
      route: { view: "labwork" },
      icon: <BoxArrowUpRight />,
    },
    stock: {
      label: "Stok",
      route: { view: "stock" },
      matches: ["product", "goods", "receive-goods", "stock-count"],
      icon: <BoxSeam />,
    },
    followups: {
      label: program.term("page.followups"),
      route: { view: "followups" },
      icon: <Telephone />,
    },
    billing: {
      label: "Tahsilat ve kasa",
      route: { view: "billing" },
      matches: ["invoice", "institution-statement", "day-end", "day-ends"],
      icon: <CashCoin />,
    },
    commission: {
      label: "Hakediş",
      route: { view: "commission" },
      matches: ["commission-month"],
      icon: <CashStack />,
    },
    services: {
      label: "Hizmetler ve paketler",
      route: { view: "services" },
      matches: ["service"],
      icon: <Tags />,
    },
    staff: {
      label: "Personel",
      route: { view: "staff" },
      matches: ["employee"],
      icon: <PersonBadge />,
    },
    institutions: {
      label: program.term("institution.plural"),
      route: { view: "institutions" },
      matches: ["institution"],
      icon: <Building />,
    },
    forms: {
      label: "Formlar ve ölçümler",
      route: { view: "forms" },
      matches: ["form-template"],
      icon: <UiChecks />,
    },
    privacy: {
      label: "KVKK",
      route: { view: "privacy" },
      matches: ["disposal"],
      icon: <ShieldLock />,
    },
    reports: {
      label: "Raporlar",
      route: { view: "reports" },
      matches: ["report"],
      icon: <BarChart />,
    },
  };
  return program.menu.flatMap((id) => [
    { id, ...items[id] },
    ...pages
      .filter(({ after }) => after === id)
      .map((page) => ({
        id: page.id,
        label: page.label,
        icon: page.icon,
        route: { view: `sector:${page.id}` } as const,
      })),
  ]);
};

const SETTINGS_ITEM = {
  id: "settings",
  route: { view: "settings" } as Route,
  matches: ["import"] as const,
  icon: <Gear />,
};

export { menuOf, SETTINGS_ITEM, searchTextOf, subjectOf };
