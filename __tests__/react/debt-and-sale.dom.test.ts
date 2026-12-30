// Borç yaz from the file's page and its correction from the statement; a sale to whoever has no file.
import { fireEvent, screen, within } from "@testing-library/react";
import { expect, test } from "vitest";

import { hostProgram } from "../../host/program";
import { openPractice, tl } from "../support/practice";
import {
  asked,
  click,
  goTo,
  openProgram,
  settle,
  shownText,
} from "../support/screen";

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
  // One message offers to take it back, the last; the one of the first writing is closed.
  // Read by its words: over an open window it is a popover, which jsdom takes for hidden.
  const undos = () =>
    screen
      .queryAllByText("Geri al")
      .filter((each) => each.tagName === "BUTTON");
  const undo = async (): Promise<void> => {
    fireEvent.click(undos()[0] as HTMLElement);
    await settle();
  };
  expect(undos()).toHaveLength(1);
  // Changed on another screen since, it is not written over, and that is said.
  const [row] = practice.call<{ rows: { documentId: string }[] }>(
    "party.account.statement",
    { account }
  ).rows;
  practice.call("party.charge.change", {
    charge: row?.documentId,
    amount: tl(400),
  });
  await undo();
  expect(owes()).toBe(tl(400));
  expect(document.body.textContent).toContain(
    "Bu borç sonradan değişti; geri alınmadı."
  );
  await click("Sil");
  await settle();
  expect(owes()).toBe(0);
  expect(undos()).toHaveLength(1);
  await undo();
  expect(owes()).toBe(tl(400));
  expect(document.body.textContent).toContain("Geri alındı.");
  // The page behind says it too: the debt is owed again.
  expect(shownText()).toContain("400,00");
  expect(undos()).toEqual([]);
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
