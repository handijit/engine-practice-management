// Ayın hakedişini hesapla on one screen: looked at it writes nothing, and says "hakediş", not "prim".
import { todayIso } from "@handijitcom/app-kit";
import { addMonths } from "@handijitcom/date";
import { screen } from "@testing-library/react";
import { expect, test } from "vitest";

import { hostProgram } from "../../host/program";
import { openPractice, tl } from "../support/practice";
import { click, goTo, openProgram, settle } from "../support/screen";

test("shows the month at once and writes it with the approval alone", async () => {
  const program = hostProgram("people");
  // The page opens on the last month that ended.
  const month = addMonths(`${todayIso().slice(0, 7)}-01`, -1).slice(0, 7);
  let now = Date.parse(`${month}-15T09:00:00Z`);
  const practice = openPractice({ program, now: () => now });
  const doctor = practice.employee("Dr. Elif Kaya");
  const exam = practice.add("services.service", {
    name: "Muayene",
    sale_price: 10_000_000,
    vat_rate: 1000,
    duration: 30,
  });
  practice.add("commission.rule", {
    name: "Hekim payı",
    employee: doctor.id,
    rate: 3000,
  });
  practice.call("billing.charge.add", {
    client: practice.client("Ayşe Demir").id,
    product: exam.id,
    price: tl(1000),
    staff: doctor.id,
  });
  now = Date.parse(`${todayIso()}T09:00:00Z`);
  const period = () =>
    practice.call<{ period: { status: string } | null }>("commission.month", {
      month,
    }).period;
  await openProgram(practice, program);
  await goTo("Hakediş");
  await click("Ayın hakedişini hesapla");
  await settle();
  const page = screen.getByTestId("commission-wizard");
  expect(page.textContent).toContain("Dr. Elif Kaya");
  expect(page.textContent).toContain("300,00");
  expect(page.textContent).not.toMatch(/\bprim/iu);
  expect(period()).toBeNull();
  await click("Hakedişi onayla");
  await settle();
  expect(period()?.status).toBe("approved");
});
