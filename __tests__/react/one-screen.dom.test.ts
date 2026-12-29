// The steps a clinic repeats all day, in as few presses as they need: a new file on one screen, a
// visit opened without "Geldi", a plan agreed to and given its hour with one button.
import { todayIso } from "@handijitcom/app-kit";
import { fireEvent, screen } from "@testing-library/react";
import { expect, test } from "vitest";

import { hostProgram } from "../../host/program";
import { openPractice } from "../support/practice";
import { click, goTo, isShown, openProgram, settle } from "../support/screen";

const program = hostProgram("people");
const open = () => {
  // Noon of today: the page and the program read the same day, inside the working hours.
  const noon = Date.parse(`${todayIso()}T09:00:00Z`);
  const practice = openPractice({ program, now: () => noon });
  practice.add("consent.notice", {
    code: "kvkk",
    title: "Aydınlatma",
    notice_kind: "notice",
    text: "Metin",
  });
  return practice;
};
const button = (name: string | RegExp): HTMLElement | null =>
  screen.queryAllByRole("button", { name })[0] ?? null;

test("opens a file from a name, a phone and the notice", async () => {
  const practice = open();
  await openProgram(practice, program);
  await goTo("Danışanlar");
  await click(/^Yeni danışan/u);
  await settle();
  expect(button("İleri")).toBeNull();
  const type = (label: RegExp, value: string): void => {
    fireEvent.change(
      screen.getAllByLabelText(label).find(isShown) as HTMLElement,
      { target: { value } }
    );
  };
  type(/^Ad/u, "Ela Demir");
  type(/Telefon/u, "0532 100 90 90");
  fireEvent.click(screen.getAllByRole("checkbox")[0] as HTMLElement);
  await settle();
  await click("Dosyayı aç");
  await settle();
  const [file] = practice.list("party.client").rows;
  expect(file).toMatchObject({ name: "Ela Demir" });
  expect(practice.list("consent.record").total).toBe(1);
});

test("offers the encounter of a waiting visit first, and Geldi to whoever wants it", async () => {
  const practice = open();
  const doctor = practice.employee("Dr. Elif Kaya");
  const exam = practice.add("services.service", {
    name: "Muayene",
    sale_price: 10_000_000,
    duration: 30,
  });
  const client = practice.client("Ayşe Demir");
  const { id } = practice.call<{ id: string }>("calendar.book", {
    client: client.id,
    service: exam.id,
    staff: doctor.id,
    override: "Deneme",
    startsAt: `${todayIso()}T14:00`,
  });
  await openProgram(practice, program);
  await goTo("Bugün");
  fireEvent.click((await screen.findAllByText("Ayşe Demir"))[0] as HTMLElement);
  await settle();
  const drawer = await screen.findByRole("dialog");
  expect(drawer.textContent).toContain("Geldi, bekliyor");
  await click("Görüşme aç");
  await settle();
  expect(
    practice.call<{ status: string }>("calendar.open", { appointment: id })
      .status
  ).toBe("arrived");
  expect(practice.list("encounters.encounter").total).toBe(1);
});

test("takes the answer to a plan and its first hour with one button", async () => {
  const practice = open();
  practice.employee("Dr. Elif Kaya");
  const service = practice.add("services.service", {
    name: "Dolgu",
    sale_price: 10_000_000,
    duration: 30,
  });
  const client = practice.client("Ayşe Demir");
  const plan = practice.add("plans.plan", {
    client: client.id,
    title: "Tedavi planı",
    plan_kind: "treatment",
  });
  for (let at = 0; at < 2; at += 1)
    practice.add("plans.item", {
      plan: plan.id,
      service: service.id,
      quantity: 1,
    });
  practice.call("plans.present", { plan: plan.id });
  await openProgram(practice, program);
  await goTo("Danışanlar");
  fireEvent.click((await screen.findAllByText("Ayşe Demir"))[0] as HTMLElement);
  await settle();
  fireEvent.click(await screen.findByRole("tab", { name: /^Plan/u }));
  await settle();
  fireEvent.click(
    (await screen.findAllByText("Tedavi planı"))[0] as HTMLElement
  );
  await settle();
  expect(button("Kararı yaz")).not.toBeNull();
  await click("Kabul etti, randevu ver");
  await settle();
  const dialog = await screen.findByRole("dialog");
  expect(dialog.textContent).toContain("2 kalem kabul edildi yazılır");
});

test.each([
  ["active", true],
  ["expired", false],
] as const)(
  "with the license %s, Yardım opens the new file's form: %s",
  async (license, isOpened) => {
    await openProgram(open(), program, license);
    await goTo("Danışanlar");
    fireEvent.click(screen.getAllByText("Yardım")[0] as HTMLElement);
    fireEvent.click(await screen.findByText("Yeni danışan kaydetmek"));
    fireEvent.click(await screen.findByText("Bu ekrana git"));
    await settle();
    const isOnView = (id: string): boolean =>
      screen.queryAllByTestId(id).some(isShown);
    expect(isOnView("new-client")).toBe(isOpened);
  }
);
