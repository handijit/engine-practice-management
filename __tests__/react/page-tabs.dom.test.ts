// The open tab of a record's page is in its route, so whoever comes back finds the page as it was
// left; a page that keeps it to itself opens on its first tab again.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { fireEvent, screen } from "@testing-library/react";
import { expect, test } from "vitest";

import { hostProgram } from "../../host/program";
import { openPractice } from "../support/practice";
import { goTo, openProgram, settle } from "../support/screen";

const PAGES = join(import.meta.dirname, "../../lib/react/pages");

test("no page keeps its tab to itself", () => {
  const own = readdirSync(PAGES)
    .filter((file) => file.endsWith(".tsx"))
    .filter((file) =>
      /\[\w*[tT]ab, set\w+\] = useState/u.test(
        readFileSync(join(PAGES, file), "utf8")
      )
    );
  expect(own).toEqual([]);
});

test("going back finds the tab that was left", async () => {
  const program = hostProgram("people");
  const practice = openPractice({ program });
  practice.employee("Dr. Elif Kaya");
  await openProgram(practice, program);
  await goTo("Personel");
  fireEvent.click((await screen.findAllByText("Dr. Elif Kaya"))[0] as Element);
  await settle();
  const second = (): HTMLElement =>
    screen.getAllByRole("tab")[1] as HTMLElement;
  const name = second().textContent;
  fireEvent.click(second());
  await settle();
  await goTo(program.term("page.calendar"));
  fireEvent.click(
    document.querySelector('[data-qa-back="history"]') as HTMLElement
  );
  await settle();
  expect(second().textContent).toBe(name);
  expect(second().getAttribute("aria-selected")).toBe("true");
});
