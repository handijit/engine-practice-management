// A dialog whose lines are written: is what they hold read whole? What the eye catches in a full
// window and a unit test cannot.
import { expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

const dialogOf = (page: Page): Locator => page.getByRole("dialog").last();

/** A cell a value is written in is not narrower than this, but for a tick, a count or an hour. */
const NARROWEST = 60;

/** What is cut in the open dialog: a value wider than its box, a box out of what scrolls. */
const cutIn = (page: Page): Promise<string[]> =>
  dialogOf(page).evaluate((box, narrowest) => {
    const found: string[] = [];
    const frame = box.getBoundingClientRect();
    if (box.scrollWidth > box.clientWidth + 1) found.push("the dialog scrolls");
    const pen = document.createElement("canvas").getContext("2d")!;
    for (const table of box.querySelectorAll("table")) {
      let holder = table.parentElement!;
      while (
        holder !== box &&
        !/auto|scroll/.test(getComputedStyle(holder).overflowX)
      )
        holder = holder.parentElement!;
      const held = holder.getBoundingClientRect();
      if (held.right > frame.right + 1) found.push("the table leaves the box");
      // Its last columns would have to be looked for.
      if (table.getBoundingClientRect().width > held.width + 1)
        found.push("the table is wider than what holds it");
    }
    const fields = box.querySelectorAll<HTMLElement>(
      'td input:not([type="checkbox"]), td select, td [role="combobox"]'
    );
    for (const field of fields) {
      const style = getComputedStyle(field);
      const text =
        field instanceof HTMLInputElement
          ? field.value
          : field instanceof HTMLSelectElement
            ? (field.selectedOptions[0]?.textContent ?? "")
            : field.innerText;
      const name = `${field.getAttribute("aria-label") ?? field.tagName}: ${text}`;
      if (field.clientWidth < narrowest) found.push(`${name} is narrow`);
      const room =
        field.clientWidth -
        parseFloat(style.paddingInlineStart) -
        parseFloat(style.paddingInlineEnd);
      pen.font = style.font;
      if (pen.measureText(text.trim()).width > room + 1)
        found.push(`${name} is cut`);
    }
    return found;
  }, NARROWEST);

/** Its rows are drawn: a dialog of no lines proves nothing. */
export const expectWhole = async (page: Page, name: string): Promise<void> => {
  const cells = dialogOf(page).locator(
    "td input, td select, td [role=combobox]"
  );
  await expect(cells.first(), name).toBeVisible();
  // Soft: one run names every dialog that is cut.
  expect.soft(await cutIn(page), name).toEqual([]);
};
