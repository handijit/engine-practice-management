// Every table says how its cells are edited or why they are not (TASARIM section 6), and what is
// typed in a cell is written as the record's form writes it.
import { undeclaredCells } from "@handijitcom/qa";
import { fireEvent, screen } from "@testing-library/react";
import { expect, test } from "vitest";

import { hostProgram } from "../../host/program";
import type { HostKind } from "../../host/program";
import { sampleOf } from "../../host/sample";
import { openPractice } from "../support/practice";
import {
  click,
  goTo,
  isShown,
  openProgram,
  settle,
  type,
} from "../support/screen";

const open = (kind: HostKind = "people") => {
  const program = hostProgram(kind);
  const practice = openPractice({
    program,
    now: Date.now,
    sector: { sample: sampleOf(program) },
  });
  return { practice, program };
};
const tabs = (): HTMLElement[] => screen.queryAllByRole("tab");
/** What a choice shows: a long list is a box to type in, a short one a button. */
const chosenIn = (field: Element | null | undefined): string | undefined =>
  field instanceof HTMLInputElement
    ? field.value || field.placeholder
    : field?.textContent;
/**
 * Choices drawn as "Seçin" though their record holds one: opened, the field says the name it has.
 * Only a cell with nothing chosen may ask for a choice.
 */
const nameless = async (): Promise<string[]> => {
  const found: string[] = [];
  const asking = [
    ...document.querySelectorAll<HTMLElement>('td [data-ui-cell-stop="open"]'),
  ].filter((cell) => cell.textContent === "Seçin");
  for (const cell of asking) {
    fireEvent.click(cell);
    await settle();
    const field =
      cell.parentElement?.querySelector<HTMLElement>('[role="combobox"]');
    const shown = chosenIn(field);
    const [column = ""] = (cell.getAttribute("aria-labelledby") ?? "").split(
      " "
    );
    const place = `${cell.closest("table")?.getAttribute("aria-label") ?? ""}: ${
      document.getElementById(column)?.textContent ?? ""
    }`;
    if (shown !== "Seçin") found.push(`${place} (${shown ?? "no field"})`);
    if (field) fireEvent.keyDown(field, { key: "Escape" });
    await settle();
  }
  return found;
};
const heading = (): string | null | undefined =>
  screen.queryAllByRole("heading")[0]?.textContent;

test.each(["people", "animals", "plans"] as const)(
  "leaves no column of any table unexplained: %s",
  async (kind) => {
    const { practice, program } = open(kind);
    practice.call("sample.load");
    await openProgram(practice, program);
    const found = new Set<string>();
    const unsaid = new Set<string>();
    const tables = new Set<string>();
    const read = async (): Promise<void> => {
      await settle();
      for (const one of undeclaredCells()) found.add(one);
      for (const one of await nameless()) unsaid.add(one);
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
    expect([...found]).toEqual([]);
    expect([...unsaid]).toEqual([]);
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
  // Less than the field's least is refused in its cell, and the record's own refusal is said there.
  await type(/Süre/u, "0");
  await settle();
  expect(row()).toMatchObject({ duration: 45 });
  practice.employee("Dr. Elif Kaya", { phone: "0532 111 22 33" });
  const kept = () => practice.list("staff.employee").rows[0]?.["phone"];
  const before = kept();
  await goTo("Personel");
  await type(/Telefon/u, "12");
  await settle();
  expect(kept()).toBe(before);
  expect(document.activeElement?.getAttribute("aria-invalid")).toBe("true");
});

test("asks no branch of the staff, and still says the one written before", async () => {
  const { practice, program } = open();
  const label = program.term("branch.plural");
  const branch = practice.add("staff.skill", { name: "Çocuk sağlığı" });
  practice.employee("Dr. Elif Kaya", { skills: [branch.id] });
  practice.employee("Dr. Can Ak");
  await openProgram(practice, program);
  await goTo("Personel");
  await click(/^Yeni /u);
  await settle();
  const form = screen.getByRole("dialog");
  expect(form.textContent).toContain("Unvan");
  expect(form.textContent).not.toContain(program.term("branch"));
  fireEvent.keyDown(form, { key: "Escape" });
  await settle();
  fireEvent.click(await screen.findByText("Dr. Elif Kaya"));
  await settle();
  expect(screen.queryAllByText(label).filter(isShown)).toHaveLength(1);
  expect(screen.getByText("Çocuk sağlığı")).toBeTruthy();
  await goTo("Personel");
  fireEvent.click(await screen.findByText("Dr. Can Ak"));
  await settle();
  // The page of the other one is still open, behind this one.
  expect(screen.queryAllByText(label).filter(isShown)).toEqual([]);
});

test("says a product's kind in the list, and only a choice in the cell changes it", async () => {
  const { practice, program } = open();
  const [first, second] = practice.list("catalog.group").rows;
  practice.add("catalog.product", { name: "Eldiven", group: first?.id });
  const kinds = () =>
    practice.list("catalog.product").rows.map((row) => row["group"]);
  const cell = async (): Promise<HTMLElement> => {
    const row = (await screen.findByText("Eldiven")).closest("tr");
    return [
      ...(row?.querySelectorAll<HTMLElement>('[data-ui-cell-stop="open"]') ??
        []),
    ].find((each) => {
      const [column = ""] = (each.getAttribute("aria-labelledby") ?? "").split(
        " "
      );
      return document.getElementById(column)?.textContent === "Tür";
    }) as HTMLElement;
  };
  await openProgram(practice, program);
  await goTo("Stok");
  expect((await cell()).textContent).toBe(first?.["name"]);
  // Opened and left, it is as it was.
  fireEvent.click(await cell());
  await settle();
  const field = screen.getAllByRole("combobox").at(-1) as HTMLElement;
  expect(chosenIn(field)).toBe(first?.["name"]);
  fireEvent.keyDown(field, { key: "Tab" });
  await settle();
  expect(kinds()).toEqual([first?.id]);
  fireEvent.click(await cell());
  await settle();
  fireEvent.click(
    await screen.findByRole("option", { name: String(second?.["name"]) })
  );
  await settle();
  expect(kinds()).toEqual([second?.id]);
  expect((await cell()).textContent).toBe(second?.["name"]);
});

test("receives a product from its page, with the VAT of the paper at the end", async () => {
  const { practice, program } = open();
  const [group] = practice.list("catalog.group").rows;
  practice.add("catalog.product", {
    name: "Eldiven",
    group: group?.id,
    purchase_price: 1_200_000,
  });
  await openProgram(practice, program);
  await goTo("Stok");
  fireEvent.click(await screen.findByText("Eldiven"));
  await settle();
  await click("Diğer işlemler");
  fireEvent.click(
    await screen.findByRole("menuitem", { name: "Mal kabul yaz" })
  );
  await settle();
  expect(screen.getByText("KDV ve toplam")).toBeDefined();
  await click("Stoğa al");
  await settle();
  const [receipt] = practice.list("stock.receipt").rows;
  expect(receipt).toMatchObject({ total: 12_000 });
  expect(
    practice.call("stock.receive.open", { receipt: receipt?.id })
  ).toMatchObject({ vatRates: [{ rate: 2_000, amount: 2_000 }] });
});
