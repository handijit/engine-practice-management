// Takvim is one page with one row of tabs: the appointments stand on it like every other tab, so a
// tab's count neither goes with a press nor waits for its own tab to be opened.
import { todayIso } from "@handijitcom/app-kit";
import type { PracticeSlots } from "@handijitcom/engine-practice-management/react";
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";

import { hostProgram } from "../../host/program";
import { openPractice } from "../support/practice";
import { click, goTo, openProgram, settle, slowly } from "../support/screen";

const program = hostProgram("people");
const WAITING = /^Bekleme listesi/;

afterEach(cleanup);

/** Takvim with two who wait for an hour. */
const calendar = (slots: PracticeSlots = {}) => {
  const noon = Date.parse(`${todayIso()}T09:00:00Z`);
  const practice = openPractice({ program, now: () => noon });
  const service = practice.add("services.service", {
    name: "Görüşme",
    sale_price: 10_000_000,
    duration: 30,
  });
  const wait = (name: string) =>
    practice.add("calendar.waitlist", {
      client: practice.client(name).id,
      service: service.id,
    });
  wait("Ayşe Demir");
  wait("Mehmet Kaya");
  const slow = slowly(practice);
  return {
    ...practice,
    slow,
    wait,
    /** Somebody else's hour, today. */
    book: (): void =>
      void practice.call("calendar.book", {
        client: practice.client("Ela Tan").id,
        service: service.id,
        staff: practice.employee("Dr. Elif Kaya").id,
        startsAt: `${todayIso()}T14:00`,
        override: "Deneme",
      }),
    open: async (): Promise<void> => {
      await openProgram(slow, program, "active", slots);
      await goTo(program.term("page.calendar"));
      await settle();
    },
  };
};

const strip = (): HTMLElement =>
  screen.getAllByRole("tablist")[0] as HTMLElement;
const tabs = (): readonly HTMLElement[] => within(strip()).getAllByRole("tab");
/** What the row of tabs draws, whichever of them is pressed: its box, its tabs, their counts. */
const drawn = (): readonly string[] => [
  strip().parentElement?.className ?? "",
  strip().getAttribute("aria-label") ?? "",
  ...tabs().map((tab) => tab.innerHTML),
];
const waiting = (): string =>
  within(strip()).getByRole("tab", { name: WAITING }).textContent;
const press = async (index: number): Promise<void> => {
  fireEvent.click(tabs()[index] as HTMLElement);
  await settle();
};

const SECTOR: PracticeSlots = {
  calendarTabs: [
    { id: "month", label: "Aylık çizelge", panel: <p>Çizelge burada.</p> },
  ],
};

describe.each([
  ["the engine's own tabs", {}, 4],
  ["a tab of the sector's", SECTOR, 5],
] as const)("the calendar with %s", (_name, slots, count) => {
  test("draws the same row of tabs on every tab", async () => {
    await calendar(slots).open();
    expect(tabs()).toHaveLength(count);
    expect(waiting()).toMatch(/2$/);
    const first = drawn();
    for (const index of [...tabs().keys(), 0]) {
      await press(index);
      expect(tabs()[index]?.getAttribute("aria-selected")).toBe("true");
      expect(drawn()).toEqual(first);
    }
  });
});

test("draws no number until the first count is known, never a false zero", async () => {
  const { open, slow } = calendar();
  slow.hold("calendar.waitlist:list");
  await open();
  expect(waiting()).not.toMatch(/\d/);
  await slow.free("calendar.waitlist:list");
  expect(waiting()).toMatch(/2$/);
});

test("counts again when somebody stops waiting, on both screens", async () => {
  const { open } = calendar();
  await open();
  await press(1);
  await click("Vazgeçti");
  await settle();
  expect(waiting()).toMatch(/1$/);
  await press(0);
  expect(waiting()).toMatch(/1$/);
});

test("counts again after an act on an appointment", async () => {
  const { book, open, wait } = calendar();
  book();
  await open();
  wait("Zeynep Ak");
  fireEvent.click(screen.getByText(/Ela Tan/u));
  await settle();
  await click(/^Geldi/u);
  await settle();
  expect(waiting()).toMatch(/3$/);
});
