// "Faturayı kes" of a draft with lines without VAT asks why, in one step, and issues it.
import { fireEvent, screen } from "@testing-library/react";
import { EXEMPTION_OPTIONS } from "@handijitcom/domain-commercial-document";
import { expect, test } from "vitest";

import { hostProgram } from "../../host/program";
import { openPractice } from "../support/practice";
import { click, goTo, openProgram, settle } from "../support/screen";

const FIRST = EXEMPTION_OPTIONS[0] as { value: string; label: string };
const LABEL = "KDV istisna kodu";

/** Opens the only draft, of one service. */
const openDraft = async (more: object) => {
  const program = hostProgram("people");
  const practice = openPractice({ program });
  const ayse = practice.client("Ayşe Demir");
  const visit = practice.add("services.service", {
    name: "Muayene",
    sale_price: 10_000_000,
    duration: 30,
    ...more,
  });
  const charge = practice.call<{ id: string }>("billing.charge.add", {
    client: ayse.id,
    product: visit.id,
  }).id;
  practice.call("billing.invoice.draft", {
    account: practice.file(ayse.id).accountId,
    charges: [charge],
  });
  await openProgram(practice, program);
  await goTo("Tahsilat ve kasa");
  fireEvent.click(await screen.findByRole("tab", { name: /^Fatura/u }));
  await settle();
  fireEvent.click((await screen.findAllByText("Taslak"))[0] as HTMLElement);
  await settle();
};
test("asks the code on the way to issuing, and issues with it", async () => {
  await openDraft({ vat_rate: 0 });
  await click("Faturayı kes");
  const dialog = await screen.findByTestId("invoice-exemption-dialog");
  expect(dialog.textContent).toContain(LABEL);
  // Nothing is chosen for the practice.
  expect(dialog.textContent).not.toContain(FIRST.label);
  fireEvent.click(
    screen.getByRole("combobox", { name: new RegExp(LABEL, "u") })
  );
  await settle();
  fireEvent.click(await screen.findByRole("option", { name: FIRST.label }));
  await settle();
  const send = screen.getAllByRole("button", { name: "Faturayı kes" }).at(-1);
  fireEvent.click(send as HTMLElement);
  await settle();
  await settle();
  expect(screen.queryByTestId("invoice-exemption-dialog")).toBeNull();
  expect(screen.queryByRole("button", { name: "Faturayı kes" })).toBeNull();
});

test("is not asked of an invoice with VAT", async () => {
  await openDraft({ vat_rate: 1000 });
  await click("Faturayı kes");
  await settle();
  expect(screen.queryByTestId("invoice-exemption-dialog")).toBeNull();
  expect(screen.queryByRole("button", { name: "Faturayı kes" })).toBeNull();
});
