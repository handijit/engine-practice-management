// Every page stands in a tab that stays as it was left, named after its record; the figures stand
// under all of them and open their lists.
import { fireEvent, screen, within } from "@testing-library/react";
import { beforeEach, expect, test } from "vitest";

import { hostProgram } from "../../host/program";
import { openPractice } from "../support/practice";
import { click, goTo, openProgram, settle } from "../support/screen";

beforeEach(() => localStorage.clear());

const names = (): (string | null)[] =>
  [...document.querySelectorAll(".hd-tab-strip__name")].map(
    ({ textContent }) => textContent
  );
const bar = (): HTMLElement =>
  document.querySelector(".hd-status-bar") as HTMLElement;

const opened = async (of: "people" | "animals" | "plans" = "people") => {
  const program = hostProgram(of);
  const practice = openPractice({ program });
  const ayse = practice.client("Ayşe Demir", { opening_balance: 120_000 });
  practice.client("Mehmet Kaya");
  practice.employee("Dr. Elif Kaya");
  await openProgram(practice, program);
  await settle();
  return { program, practice, ayse };
};
const openFile = async (name: string): Promise<void> => {
  fireEvent.click((await screen.findAllByRole("cell", { name }))[0] as Element);
  await settle();
};

const choose = async (name: RegExp | string): Promise<void> => {
  await click("Diğer işlemler");
  fireEvent.click(await screen.findByRole("menuitem", { name }));
  await settle();
};
const show = async (name: string): Promise<void> => {
  fireEvent.click(
    within(document.querySelector(".hd-tab-strip") as HTMLElement).getByText(
      name
    )
  );
  await settle();
};

test("a file and the lists stand side by side, each as it was left", async () => {
  const { program } = await opened();
  await goTo(program.term("client.plural"));
  const search = () =>
    screen.getAllByPlaceholderText<HTMLInputElement>(
      /Ad/u
    )[0] as HTMLInputElement;
  fireEvent.change(search(), { target: { value: "Ayşe" } });
  await settle();
  await openFile("Ayşe Demir");
  expect(names()).toEqual([
    "Bugün",
    program.term("client.plural"),
    "Ayşe Demir",
  ]);
  await goTo(program.term("client.plural"));
  expect(names()).toHaveLength(3);
  expect(search().value).toBe("Ayşe");
});

test("the figures open their lists and their amounts can be hidden", async () => {
  await opened();
  const receivable = within(bar()).getByRole("button", { name: /1\.200,00/u });
  await click("Gizle");
  expect(bar().textContent).not.toContain("1.200,00");
  await click("Göster");
  expect(bar().textContent).toContain("1.200,00");
  fireEvent.click(receivable);
  await settle();
  expect(
    screen
      .getByRole("tab", { name: /Borçlular/u })
      .getAttribute("aria-selected")
  ).toBe("true");
});

test("a deleted file leaves its tab, and taken back it is open again", async () => {
  const { program } = await opened();
  await goTo(program.term("client.plural"));
  await openFile("Mehmet Kaya");
  await choose("Boş dosyayı sil");
  await click("Sil");
  await settle();
  expect(names()).not.toContain("Mehmet Kaya");
  // Pressed from another tab, it brings the file to the front.
  await goTo("Tahsilat ve kasa");
  await click("Geri al");
  await settle();
  expect(names()).toContain("Mehmet Kaya");
  expect(
    document.querySelector('.hd-tab-strip [aria-current="page"]')?.textContent
  ).toContain("Mehmet Kaya");
});

test("a program whose data is locked shows neither tabs nor figures", async () => {
  const program = hostProgram("people");
  const practice = openPractice({ program });
  practice.client("Ayşe Demir");
  await openProgram(practice, program, "active", {}, "locked");
  expect(document.querySelector(".hd-tab-strip")).toBeNull();
  expect(document.querySelector(".hd-status-bar")).toBeNull();
  expect(document.body.textContent).not.toContain("Ayşe");
});

test("a window that saved and went on is gone when its page is looked at again", async () => {
  const { program, practice } = await opened();
  const { id: template } = practice.call<{ id: string }>(
    "forms.template.fields.save",
    {
      code: "oyku",
      name: "Öykü",
      kind: "session",
      fields: [{ kind: "text", code: "not", label: "Not" }],
    }
  );
  const { version } = practice.get("forms.template", template);
  practice.call("forms.template.publish", { id: template, version });
  await goTo(program.term("client.plural"));
  await openFile("Mehmet Kaya");
  await choose("Form doldur");
  fireEvent.click(await screen.findByRole("combobox", { name: /Form/u }));
  fireEvent.click(await screen.findByRole("option", { name: "Öykü" }));
  await click("Formu aç");
  await settle();
  expect(names()).toContain("Mehmet Kaya · Öykü");
  await show("Mehmet Kaya");
  expect(screen.queryByTestId("start-form-dialog")).toBeNull();

  // Destroyed, the person is named by no tab: not the form's either.
  await choose("Kişisel veriyi imha et");
  fireEvent.click(await screen.findByRole("checkbox", { name: /biliyorum/u }));
  await click("İmha et");
  await settle();
  expect(names().join()).not.toContain("Mehmet");
  expect(names().join()).toContain("İmha tutanağı");
});

test("Ctrl+N opens its window again after it was closed, on the page on view", async () => {
  const { program } = await opened();
  await goTo(program.term("page.calendar"));
  for (const time of [1, 2]) {
    fireEvent.keyDown(document.body, { key: "n", ctrlKey: true });
    const dialog = await screen.findByRole("dialog");
    expect(dialog, String(time)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Vazgeç" }));
    await settle();
    expect(screen.queryByRole("dialog")).toBeNull();
  }
});

test("a plan made from the list leaves no window behind it", async () => {
  const { program } = await opened("plans");
  await goTo(program.term("plan.menu"));
  await click(/^Yeni /u);
  const dialog = await screen.findByRole("dialog");
  fireEvent.click(within(dialog).getAllByRole("combobox")[0] as HTMLElement);
  await settle();
  fireEvent.click(await screen.findByRole("option", { name: /Ayşe Demir/u }));
  await click("Kaydet");
  await settle();
  expect(names().some((name) => name?.startsWith("Ayşe Demir · "))).toBe(true);
  await goTo(program.term("plan.menu"));
  expect(screen.queryByRole("dialog")).toBeNull();
});
