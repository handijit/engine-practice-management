// Every table says how its cells are edited or why they are not (TASARIM section 6), and what is
// typed in a cell is written as the record's form writes it.
import { undeclaredCells } from "@handijitcom/qa";
import { fireEvent, screen } from "@testing-library/react";
import { expect, test } from "vitest";

import { definePracticeProgram } from "@handijitcom/engine-practice-management";

import { sampleOf } from "../../host/sample";
import { openPractice } from "../support/practice";
import { goTo, openProgram, settle, type } from "../support/screen";

const programOf = (clients: "animals" | "people") =>
  definePracticeProgram({
    id: "cells-test",
    name: "Deneme",
    glyph: "program-frame",
    clients,
    hasGroups: clients === "people",
  });
const open = (clients: "animals" | "people" = "people") => {
  const program = programOf(clients);
  const practice = openPractice({
    program,
    now: Date.now,
    sector: { sample: sampleOf(clients) },
  });
  return { practice, program };
};
/**
 * Columns of the stock and commission packages' own tables, worked out by the package and not yet
 * said to be so there.
 */
const OF_A_PACKAGE: ReadonlySet<string> = new Set([
  "Depoya göre › Elde",
  "Hareketler › Miktar",
  "Hakediş dönemleri › Hakediş",
  "Hakediş › Hesaplanan tutar",
  "Hakediş › Hakediş",
]);
const tabs = (): HTMLElement[] => screen.queryAllByRole("tab");
const heading = (): string | null | undefined =>
  screen.queryAllByRole("heading")[0]?.textContent;

test.each(["people", "animals"] as const)(
  "leaves no column of any table unexplained: %s",
  async (clients) => {
    const { practice, program } = open(clients);
    practice.call("sample.load");
    await openProgram(practice, program);
    const found = new Set<string>();
    const tables = new Set<string>();
    const read = async (): Promise<void> => {
      await settle();
      for (const one of undeclaredCells()) found.add(one);
      for (const one of screen.queryAllByRole("table"))
        tables.add(one.getAttribute("aria-label") ?? "");
    };
    const items = screen
      .getAllByRole("link")
      .map((link) => link.textContent ?? "")
      .filter((name) => name !== "" && !name.includes("Ayarlar"));
    for (const item of new Set(items)) {
      const to = async (at: number): Promise<void> => {
        await goTo(item);
        const wanted = tabs()[at];
        if (wanted !== undefined) fireEvent.click(wanted);
        await read();
      };
      await to(0);
      const count = Math.max(tabs().length, 1);
      for (let at = 0; at < count; at += 1) {
        await to(at);
        const page = heading();
        const [, row] = screen.queryAllByRole("row");
        if (row === undefined) continue;
        fireEvent.click(row);
        await read();
        if (heading() === page) continue;
        // A record's own page: its tabs are read as well.
        for (let own = 1; own < tabs().length; own += 1) {
          fireEvent.click(tabs()[own] as HTMLElement);
          await read();
        }
      }
    }
    // The sample fills the lists: the walk is not over empty pages.
    expect(tables.size).toBeGreaterThan(20);
    expect([...found].filter((one) => !OF_A_PACKAGE.has(one))).toEqual([]);
  },
  180_000
);

test("writes a cell as the record's form does, and refuses what the form refuses", async () => {
  const { practice, program } = open();
  practice.add("services.service", {
    name: "Muayene",
    sale_price: 10_000_000,
    duration: 30,
  });
  const row = () => practice.list("services.service").rows[0];
  await openProgram(practice, program);
  await goTo("Hizmetler ve paketler");
  await type(/Süre/u, "45");
  await settle();
  expect(row()).toMatchObject({ name: "Muayene", duration: 45 });
  // A field's own least holds in its cell, and the record's own refusal is said there.
  await type(/Süre/u, "0");
  await settle();
  expect(row()).toMatchObject({ duration: 5 });
  practice.employee("Dr. Elif Kaya", { phone: "0532 111 22 33" });
  const kept = () => practice.list("staff.employee").rows[0]?.["phone"];
  const before = kept();
  await goTo("Personel");
  await type(/Telefon/u, "12");
  await settle();
  expect(kept()).toBe(before);
  expect(document.activeElement?.getAttribute("aria-invalid")).toBe("true");
});
