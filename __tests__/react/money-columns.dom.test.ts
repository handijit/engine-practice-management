// A long name or description leaves the amounts of a till's row in sight.
import { fireEvent, screen } from "@testing-library/react";
import { expect, test } from "vitest";

import { hostProgram } from "../../host/program";
import { openPractice } from "../support/practice";
import { goTo, openProgram, settle } from "../support/screen";

const NAME = "Küçükosmanoğulları Yedek Parça Sanayi ve Ticaret Limited Şirketi";
/** Seven digits before the comma. */
const AMOUNT = 123_456_789;

/** The long words of a row give way to its amounts: they take a second line, in this many columns. */
const givesWay = async (words: string, columns: number): Promise<void> => {
  const [found] = await screen.findAllByText((_, element) =>
    element?.tagName === "TR" ? element.textContent.includes(words) : false
  );
  const cells = [...(found as HTMLTableRowElement).cells];
  const last = cells.findLastIndex(({ className }) =>
    className.includes("cell--money")
  );
  const long = cells
    .slice(0, last)
    .filter(({ textContent }) => textContent.length > 40);
  expect(long).toHaveLength(columns);
  for (const { className } of long)
    expect(className).toContain("cell--wrapped");
  expect(found?.textContent).toContain("1.234.567,89");
};

test("the movements of the till", async () => {
  const program = hostProgram("people");
  const practice = openPractice({ program, now: Date.now });
  const { accountId: account } = practice.file(practice.client(NAME).id);
  practice.call("party.charge", { account, amount: AMOUNT });
  practice.call("billing.collect", {
    account,
    amount: AMOUNT,
    method: "cash",
  });
  await openProgram(practice, program);
  await goTo("Tahsilat ve kasa");
  fireEvent.click(screen.getByRole("tab", { name: /^Kasa/u }));
  await settle();
  await givesWay(NAME, 1);
});
