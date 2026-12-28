// A record's choice: typing a name that is not there writes nobody until the row that says so is
// pressed, and a price is said only where money is written.
import { fireEvent, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { useState } from "react";
import { expect, test } from "vitest";

import { hostProgram } from "../../host/program";
import { RecordChoice } from "../../lib/react/kit";
import type { Named } from "../../lib/react/kit";
import { openPractice } from "../support/practice";
import { goTo, openProgram, settle } from "../support/screen";

const program = hostProgram("people");

const Choice = ({
  channel,
  isPriced = false,
}: {
  readonly channel: string;
  readonly isPriced?: boolean;
}): ReactElement => {
  const [value, setValue] = useState<Named | null>(null);
  return (
    <RecordChoice
      channel={channel}
      isPriced={isPriced}
      label="Seçim"
      value={value}
      onChange={setValue}
    />
  );
};

const open = async (choice: () => ReactElement) => {
  const practice = openPractice({ program });
  practice.employee("Dr. Elif Kaya");
  practice.add("services.service", {
    name: "Muayene",
    sale_price: 10_000_000,
    duration: 30,
  });
  await openProgram(practice, program, "active", {
    pages: [
      {
        id: "trial",
        label: "Deneme ekranı",
        icon: null,
        after: "today",
        about: "Deneme.",
        render: choice,
      },
    ],
  });
  await goTo("Deneme ekranı");
  await settle();
  return practice;
};
const box = (): HTMLInputElement =>
  screen.getByRole("combobox", { name: /Seçim/u });

test("a name that is not there is added when its row is pressed, and not before", async () => {
  const practice = await open(() => <Choice channel="staff.employee" />);
  const staff = () => practice.list("staff.employee").total;
  const before = staff();
  const type = async (): Promise<void> => {
    fireEvent.click(box());
    fireEvent.change(box(), { target: { value: "Ece Ak" } });
    await screen.findByRole("option", { name: /Ece Ak.*ekle/u });
  };
  await type();
  fireEvent.keyDown(box(), { key: "Tab" });
  await settle();
  expect(staff()).toBe(before);
  await type();
  fireEvent.click(screen.getByRole("option", { name: /Ece Ak.*ekle/u }));
  await settle();
  expect(staff()).toBe(before + 1);
  expect(box().value).toBe("Ece Ak");
});

test.each([
  [false, "Muayene"],
  [true, "Muayene1.000,00 TL"],
] as const)(
  "says the price where money is written: %s",
  async (isPriced, said) => {
    await open(() => <Choice channel="services.service" isPriced={isPriced} />);
    fireEvent.click(box());
    await settle();
    expect(
      screen
        .getAllByRole("option")
        .map(({ textContent }) => textContent)
        .find((text) => text.startsWith("Muayene"))
    ).toBe(said);
  }
);
