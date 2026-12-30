// A drawer or a window is left by a link in it too: its page stays in its tab, and whoever comes
// back to it finds no drawer over it.
import { readdirSync, readFileSync } from "node:fs";

import { todayIso } from "@handijitcom/app-kit";
import { fireEvent, screen, within } from "@testing-library/react";
import { beforeEach, expect, test } from "vitest";

import { hostProgram } from "../../host/program";
import { openPractice, tl } from "../support/practice";
import { click, goTo, isShown, openProgram, settle } from "../support/screen";

beforeEach(() => localStorage.clear());

const program = hostProgram("people");
const open = async () => {
  const noon = Date.parse(`${todayIso()}T09:00:00Z`);
  const practice = openPractice({ program, now: () => noon });
  const { add, call } = practice;
  const insurer = practice.institution("Ege Sigorta");
  add("services.coverage-rule", {
    institution: insurer.id,
    share_kind: "percent",
    rate: 7000,
  });
  const exam = add("services.service", {
    name: "Dolgu",
    sale_price: 10_000_000,
    vat_rate: 1000,
    duration: 30,
  });
  const doctor = practice.employee("Dr. Elif Kaya");
  const phone = "0532 100 90 90";
  const ayse = practice.client("Ayşe Demir", { phone });
  practice.client("Ayşe Can", { phone });
  add("party.coverage", { client: ayse.id, institution: insurer.id });
  const charge = call<{ id: string }>("billing.charge.add", {
    client: ayse.id,
    product: exam.id,
  }).id;
  const { accountId: account } = practice.file(ayse.id);
  call("billing.invoice.draft", {
    account,
    charges: [charge],
    recipient: null,
  });
  call("billing.collect", { account, amount: tl(100), method: "cash" });
  call("calendar.book", {
    client: ayse.id,
    service: exam.id,
    staff: doctor.id,
    startsAt: `${todayIso()}T14:00`,
    override: "Deneme",
  });
  call("reception.admit", {
    client: ayse.id,
    staff: doctor.id,
    services: [{ service: exam.id }],
  });
  call("labwork.send", {
    client: ayse.id,
    laboratory: practice.institution("Ege Laboratuvarı", { kind: "laboratory" })
      .id,
    workType: "Kron",
    expectedOn: todayIso(),
  });
  await openProgram(practice, program);
  await settle();
};
const pressTab = async (name: RegExp): Promise<void> => {
  fireEvent.click(
    screen.getAllByRole("tab", { name }).find(isShown) as HTMLElement
  );
  await settle();
};
/** Opens the row that says so on the page on view. */
const pressRow = async (text: RegExp | string): Promise<void> => {
  fireEvent.click(
    (await screen.findAllByText(text)).find(
      (each) => isShown(each) && each.closest("tbody, li") !== null
    ) as HTMLElement
  );
  await settle();
};
const front = (): string | null | undefined =>
  document.querySelector('.hd-tab-strip [aria-current="page"]')?.textContent;

/** Leaves the drawer by each of its links, and comes back to its page each time. */
const leaveByEach = async (
  drawer: string,
  links: readonly string[],
  show: () => Promise<void>
): Promise<void> => {
  for (const link of links) {
    await show();
    const from = front();
    const pressed = within(screen.getByTestId(drawer))
      .getAllByText(link)
      .map((each) => each.closest("button"))
      .find((each) => each !== null);
    expect(pressed, link).toBeDefined();
    fireEvent.click(pressed as HTMLElement);
    await settle();
    expect(front(), link).not.toBe(from);
    // The page left behind is still drawn: nothing of the drawer is in it.
    expect(screen.queryByTestId(drawer), link).toBeNull();
    expect(screen.queryByRole("dialog"), link).toBeNull();
  }
};

test("a charge is left by its client, its institution and its invoice", async () => {
  await open();
  await leaveByEach(
    "charge-drawer",
    ["Ayşe Demir", "Ege Sigorta", "Taslak"],
    async () => {
      await goTo("Tahsilat ve kasa");
      await pressTab(/^Ödenmemiş/u);
      await pressRow("Dolgu");
    }
  );
});

test("a payment is left by whose it is", async () => {
  await open();
  await leaveByEach("payment-drawer", ["Ayşe Demir"], async () => {
    await goTo("Tahsilat ve kasa");
    await pressTab(/^Tahsilatlar/u);
    await pressRow(/^₺?100,00/u);
  });
});

test("an appointment is left by its client", async () => {
  await open();
  await leaveByEach("visit-drawer", ["Ayşe Demir"], async () => {
    await goTo("Bugün");
    await pressRow(/14:00/u);
  });
});

test("an admission is left by its client", async () => {
  await open();
  await leaveByEach("reception-drawer", ["Ayşe Demir"], async () => {
    await goTo("Kabul");
    await pressRow("Dolgu");
  });
});

test("a laboratory's work is left by its client", async () => {
  await open();
  await leaveByEach("labwork-drawer", ["Ayşe Demir"], async () => {
    await goTo("Laboratuvar");
    await pressRow("Kron");
  });
});

test("a file's merging is left by the file it may be the same as", async () => {
  await open();
  await leaveByEach("merge-dialog", ["Ayşe Can"], async () => {
    await goTo(program.term("client.plural"));
    fireEvent.click(
      (await screen.findAllByRole("cell", { name: "Ayşe Demir" }))[0] as Element
    );
    await settle();
    await click("Diğer işlemler");
    fireEvent.click(
      await screen.findByRole("menuitem", { name: /birleştir/iu })
    );
    await settle();
  });
});

test("whatever draws a drawer closes it before its links open a page", () => {
  const root = `${process.cwd()}/lib/react`;
  const bare = readdirSync(root, { recursive: true })
    .map(String)
    .filter((file) => file.endsWith(".tsx"))
    .filter((file) => {
      const text = readFileSync(`${root}/${file}`, "utf8");
      return (
        (file.startsWith("dialogs/") || text.includes("<DetailDrawer")) &&
        text.includes("useOpen()")
      );
    });
  expect(bare).toEqual([]);
});
