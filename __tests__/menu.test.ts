// One item of the sidebar is current on every screen, whichever items a program leaves out.
import {
  definePracticeProgram,
  MENU_ITEMS,
} from "@handijitcom/engine-practice-management";
import { expect, it } from "vitest";

import { menuOf, SETTINGS_ITEM } from "../lib/react/menu";

const ROUTES = Object.values(
  import.meta.glob<string>("../lib/react/routes.ts", {
    query: "?raw",
    import: "default",
    eager: true,
  })
).join("");
const VIEWS = [
  ...new Set(
    [...ROUTES.matchAll(/view: "([\w-]+)"/gu)].map(([, view]) => view)
  ),
];
const currentOn = (menu: readonly (typeof MENU_ITEMS)[number][]) => {
  const program = definePracticeProgram({
    id: "deneme",
    name: "Deneme",
    glyph: "program-frame",
    menu,
  });
  const items = [...menuOf(program), { label: "Ayarlar", ...SETTINGS_ITEM }];
  return VIEWS.map((view) => [
    view,
    items
      .filter(
        ({ route, matches = [] }) =>
          route.view === view || (matches as readonly unknown[]).includes(view)
      )
      .map(({ id }) => id),
  ]);
};
/** Those a program may leave out; each has a home for its screens. */
const OPTIONAL = [
  "plans",
  "labwork",
  "institutions",
  "commission",
  "reception",
  "stock",
  "followups",
] as const;

it.each([
  ["every item", []],
  ...OPTIONAL.map((item) => [`no ${item}`, [item]] as const),
  ["none that may be left out", OPTIONAL],
] as const)("has one current item on every screen with %s", (_, without) => {
  expect(VIEWS.length).toBeGreaterThan(30);
  const menu = MENU_ITEMS.filter(
    (item) => !(without as readonly string[]).includes(item)
  );
  expect(
    currentOn(menu).filter(([, items]) => (items as string[]).length !== 1)
  ).toEqual([]);
});

it("keeps a plan under the people where plans have no place of their own", () => {
  const home = Object.fromEntries(
    currentOn(MENU_ITEMS.filter((item) => item !== "plans"))
  ) as Record<string, string[]>;
  expect([home["plan"], home["plans"]]).toEqual([["clients"], ["clients"]]);
});
