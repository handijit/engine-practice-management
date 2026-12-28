// Borç yaz from the file's page and its correction from the statement; a sale to whoever has no file.
import { fireEvent, screen, within } from "@testing-library/react";
import { expect, test } from "vitest";

import { hostProgram } from "../../host/program";
import { openPractice, tl } from "../support/practice";
import { asked, click, goTo, openProgram, settle } from "../support/screen";

const open = () => {
  const program = hostProgram("people");
  const practice = openPractice({ program, now: Date.now });
  return { practice, program };
};
const act = async (name: string): Promise<void> => {
  await click("Diğer işlemler");
  fireEvent.click(await screen.findByRole("menuitem", { name }));
  await settle();
};
const write = (box: HTMLElement, value: string): void => {
  fireEvent.focus(box);
  fireEvent.change(box, { target: { value } });
  fireEvent.blur(box);
};

test("writes a debt from the file's page, corrects it and deletes it from the statement", async () => {
  const { practice, program } = open();
  const ayse = practice.client("Ayşe Demir");
  const { accountId: account } = practice.file(ayse.id);
  const owes = () =>
    practice.call<{ balance: number }>("party.account.state", { account })
      .balance;
  await openProgram(practice, program);
  await goTo("Danışanlar");
  fireEvent.click(await screen.findByText("Ayşe Demir"));
  await settle();
  await act("Borç yaz");
  const dialog = screen.getByRole("dialog");
  expect(dialog.textContent).toContain("Borç yaz · Ayşe Demir");
  write(within(dialog).getByRole("textbox", { name: /Tutar/u }), "500");
  write(
    within(dialog).getByRole("textbox", { name: /Açıklama/u }),
    "Eski defterden"
  );
  fireEvent.click(within(dialog).getAllByRole("button").at(-1) as HTMLElement);
  await settle();
  expect(owes()).toBe(tl(500));
  fireEvent.click(screen.getByRole("tab", { name: "Hesap" }));
  await settle();
  // It has no number of its own: its row opens it.
  fireEvent.click(screen.getByText("Eski defterden"));
  await settle();
  expect(screen.getByTestId("debt-drawer").textContent).toContain("500,00");
  await click("Düzelt");
  await settle();
  const again = screen.getByTestId("debt-dialog");
  write(within(again).getByRole("textbox", { name: /Tutar/u }), "300");
  fireEvent.click(within(again).getAllByRole("button").at(-1) as HTMLElement);
  await settle();
  expect(owes()).toBe(tl(300));
  await click("Sil");
  await settle();
  expect(owes()).toBe(0);
  await click("Geri al");
  await settle();
});

test("sells to whoever has no file once the money is said, and hides no choice of it", async () => {
  const { practice, program } = open();
  const [group] = practice.list("catalog.group").rows;
  practice.add("catalog.product", {
    name: "Eldiven",
    group: group?.id,
    sale_price: 1_200_000,
  });
  await openProgram(practice, program);
  await goTo("Stok");
  await act("Ürün sat");
  const dialog = screen.getByTestId("sale-dialog");
  expect(within(dialog).queryByText("Ödeme şekli")).toBeNull();
  fireEvent.click(within(dialog).getByRole("checkbox"));
  await settle();
  expect(dialog.textContent).toContain("Nakit");
  await click("Sat ve parayı al");
  await settle();
  // Nothing was chosen: it says so, and asks the data process nothing.
  expect(dialog.textContent).toContain("Satılan ürünü ekleyin.");
  expect(
    asked.some(
      ({ input }) =>
        (input as { channel?: string } | undefined)?.channel === "stock.sell"
    )
  ).toBe(false);
});
