// The secretary reads whom to ask: what an insurer has still to pay is never asked of the person.
import { fireEvent, screen } from "@testing-library/react";
import { expect, test } from "vitest";

import { hostProgram } from "../../host/program";
import { insuredVisit } from "../support/insured";
import { click, goTo, openProgram, settle, shownText } from "../support/screen";

const opened = async (paid: boolean) => {
  const program = hostProgram("people");
  const practice = insuredVisit({ program });
  if (paid) practice.collect(practice.account, 400);
  await openProgram(practice, program);
  return { practice, program };
};

test("a visit the person paid says what waits at the insurer on a line of its own", async () => {
  const { program } = await opened(true);
  await goTo(program.term("client.plural"));
  fireEvent.click(
    (await screen.findAllByRole("cell", { name: "Ayşe Demir" }))[0] as Element
  );
  await settle();
  fireEvent.click(
    screen.getByRole("tab", { name: program.term("encounter.plural") })
  );
  await settle();
  expect(shownText()).toContain("0,00 TLKurumda 600,00 TL");
  expect(shownText()).not.toContain("1.000,00 TL600,00 TL");
});

test("an unpaid row says who pays, and only the insurer is asked for its part", async () => {
  await opened(true);
  await goTo("Tahsilat ve kasa");
  expect(shownText()).toContain("0,00 TLKurumda 600,00 TLÖrnek Sigorta");
  fireEvent.click(await screen.findByRole("cell", { name: "Muayene" }));
  await settle();
  expect(screen.queryByRole("button", { name: "Tahsil et" })).toBeNull();
  await click("Kurumdan tahsil et");
  await settle();
  const dialog = screen.getByTestId("collect-dialog");
  expect(dialog.textContent).toContain("Örnek Sigorta");
  expect(dialog.textContent).not.toContain("Ayşe");
});

test("the person is asked for their own part", async () => {
  const { practice } = await opened(false);
  await goTo("Tahsilat ve kasa");
  fireEvent.click(await screen.findByRole("cell", { name: "Muayene" }));
  await settle();
  await click("Tahsil et");
  await settle();
  const dialog = screen.getByTestId("collect-dialog");
  expect(dialog.textContent).toContain("Ayşe Demir");
  fireEvent.click(
    [...dialog.querySelectorAll("button")].at(-1) as HTMLButtonElement
  );
  await settle();
  const owes = (account: string) =>
    practice.call<{ balance: number }>("party.account.state", { account })
      .balance;
  expect([owes(practice.account), owes(practice.payer)]).toEqual([0, 60_000]);
});
