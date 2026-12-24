// The general tour stops at every item of the sidebar, the sector's own page, Ayarlar and Yardım
// included, and marks the item itself.
import {
  definePracticeProgram,
  MENU_ITEMS,
} from "@handijitcom/engine-practice-management";
import { expect, it, vi } from "vitest";

import { menuOf } from "../lib/react/menu";
import type { SectorPage } from "../lib/react/slots";
import { toursOf } from "../lib/react/tours";

// A target is a finder; here it says which item it looks for.
vi.mock(import("@handijitcom/app-kit/react"), async (original) => {
  const kit = await original();
  return {
    ...kit,
    tourTargets: {
      ...kit.tourTargets,
      menu: (name: string) => `menu: ${name}` as never,
    },
  };
});

const PAGES: readonly SectorPage[] = [
  {
    id: "service",
    label: "Servis",
    icon: null,
    after: "followups",
    about: "Öğrencileri taşıyan araçlar.",
    render: () => null,
  },
];

it.each([
  ["every item", MENU_ITEMS, PAGES],
  ["the fewest items", ["today", "clients", "reports"], undefined],
] as const)("shows %s of the sidebar in its order", (_, menu, pages) => {
  const program = definePracticeProgram({
    id: "deneme",
    name: "Deneme",
    glyph: "program-frame",
    menu,
  });
  const steps = toursOf(program, pages)[0]?.steps ?? [];
  const labels = [
    ...menuOf(program, pages).map(({ label }) => label),
    "Ayarlar",
    "Yardım",
  ];
  expect(steps.map(({ title }) => title)).toEqual(labels);
  expect(steps.map(({ target }) => target)).toEqual(
    labels.map((label) => `menu: ${label}`)
  );
  expect(steps.filter(({ content }) => !content)).toEqual([]);
});
