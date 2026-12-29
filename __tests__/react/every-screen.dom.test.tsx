// Every screen of the menu and every tab of it opens over a real file: the support refuses a list
// asked for by something its record does not know, however the screen came by the filter. Buttons
// over a list are read from the left: a page opens on the first of them.
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { expect, test } from "vitest";

import { hostProgram } from "../../host/program";
import { ClientPage } from "../../lib/react/pages/ClientPage";
import { EmployeePage } from "../../lib/react/pages/EmployeePage";
import { openPractice } from "../support/practice";
import { asked, isShown, openProgram, settle } from "../support/screen";

/** The groups of buttons a page opens with where another button than the first is the chosen one. */
const openedElsewhere = (): string[] =>
  [
    ...document.querySelectorAll(
      '[role="tablist"], [role="radiogroup"], [role="group"]'
    ),
  ]
    .filter(
      (group) =>
        isShown(group) &&
        // A setting shows what it is set to.
        !["Tema", "Yazı boyutu"].includes(
          group.getAttribute("aria-label") ?? ""
        )
    )
    .flatMap((group) => {
      const buttons = [
        ...group.querySelectorAll(
          '[role="tab"], [role="radio"], input[type="radio"], [aria-pressed]'
        ),
      ];
      const chosen = buttons.findIndex(
        (button) =>
          (button instanceof HTMLInputElement && button.checked) ||
          ["aria-selected", "aria-checked", "aria-pressed"].some(
            (name) => button.getAttribute(name) === "true"
          )
      );
      return chosen > 0
        ? [`${document.title}: ${group.textContent} (${String(chosen + 1)})`]
        : [];
    });
/** Presses every tab there is, once; the page and what stands in a tab open on their first button. */
const everyTab = async (): Promise<void> => {
  expect(openedElsewhere()).toEqual([]);
  const names = screen.queryAllByRole("tab").map((tab) => tab.textContent);
  for (const name of names) {
    const tab = screen
      .queryAllByRole("tab")
      .find(({ textContent }) => textContent === name);
    if (tab === undefined) continue;
    fireEvent.click(tab);
    await settle();
    // The page's own tabs stand on the one just pressed.
    expect(
      openedElsewhere().filter((group) => !group.includes(names.join("")))
    ).toEqual([]);
  }
};
const lists = (): number =>
  new Set(
    asked
      .map(({ input }) => (input as { channel?: string } | undefined)?.channel)
      .filter((channel) => channel?.endsWith(":list"))
  ).size;

test.each(["people", "animals", "plans"] as const)(
  "every screen of the host of %s asks its lists for what they know",
  async (of) => {
    const program = hostProgram(of);
    const practice = openPractice({ program });
    const client = practice.client("Ayşe Demir");
    const staff = practice.employee("Dr. Elif Kaya");
    // A height that stays the same is read more often than the weight that changes.
    const typeOf = (name: string, code: string): string =>
      practice.add("forms.measure-type", { name, code }).id;
    const height = {
      type: typeOf("Boy deneme", "trial_height"),
      value: 1_700_000,
    };
    const weight = typeOf("Kilo deneme", "trial_weight");
    for (const [on, items] of [
      ["2026-01-05", [height]],
      ["2026-01-06", [height, { type: weight, value: 600_000 }]],
      ["2026-01-07", [height, { type: weight, value: 610_000 }]],
    ] as const)
      practice.call("forms.measure.save", { client: client.id, on, items });
    await openProgram(practice, program);
    const pages = [
      ...new Set(
        screen.getAllByRole("link").map((link) => link.getAttribute("href"))
      ),
    ];
    expect(pages.length).toBeGreaterThan(8);
    for (const page of pages) {
      const link = screen
        .getAllByRole("link")
        .find((each) => each.getAttribute("href") === page);
      if (link === undefined) continue;
      fireEvent.click(link);
      await settle();
      await everyTab();
    }
    expect(lists()).toBeGreaterThan(15);
    for (const render of [
      () => <ClientPage id={client.id} />,
      () => <EmployeePage id={staff.id} />,
    ]) {
      cleanup();
      await openProgram(practice, program, "active", {
        pages: [
          {
            id: "trial",
            label: "Deneme ekranı",
            icon: null,
            after: "today",
            about: "Deneme.",
            render,
          },
        ],
      });
      fireEvent.click(
        screen.getAllByRole("link", { name: "Deneme ekranı" })[0] as HTMLElement
      );
      await settle();
      await everyTab();
    }
  },
  60_000
);
