// Every screen of the menu and every tab of it opens over a real file: the support refuses a list
// asked for by something its record does not know, however the screen came by the filter.
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { expect, test } from "vitest";

import { hostProgram } from "../../host/program";
import { ClientPage } from "../../lib/react/pages/ClientPage";
import { EmployeePage } from "../../lib/react/pages/EmployeePage";
import { openPractice } from "../support/practice";
import { asked, openProgram, settle } from "../support/screen";

/** Presses every tab there is, once. */
const everyTab = async (): Promise<void> => {
  const names = screen.queryAllByRole("tab").map((tab) => tab.textContent);
  for (const name of names) {
    const tab = screen
      .queryAllByRole("tab")
      .find(({ textContent }) => textContent === name);
    if (tab === undefined) continue;
    fireEvent.click(tab);
    await settle();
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
