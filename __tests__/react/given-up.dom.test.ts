// What was given up of a plan keeps its row and is in no total of the plan's page.
import { fireEvent, screen } from "@testing-library/react";
import { expect, test } from "vitest";

import { hostProgram } from "../../host/program";
import { openPractice, tl } from "../support/practice";
import type { Row } from "../support/practice";
import { click, goTo, openProgram, settle } from "../support/screen";

test("a phase and the whole plan come to what was not given up", async () => {
  const program = hostProgram("people");
  const practice = openPractice({ program });
  const { add, call, client } = practice;
  const service = add("services.service", {
    name: "Dolgu",
    sale_price: 10_000_000,
    duration: 30,
  });
  const plan = add("plans.plan", {
    client: client("Ayşe Demir").id,
    title: "Tedavi",
    plan_kind: "treatment",
  });
  const item = (phase: string, lira: number): Row =>
    add("plans.item", {
      plan: plan.id,
      service: service.id,
      quantity: 1,
      phase,
      unit_price: tl(lira),
    });
  const [given] = [
    item("Birinci", 1100),
    item("Birinci", 2200),
    item("İkinci", 4400),
  ] as [Row, Row, Row];
  call("plans.decide", {
    plan: plan.id,
    items: [{ item: given.id, decision: "declined", remindOn: "2027-03-01" }],
  });
  await openProgram(practice, program);
  await goTo(program.term("client.plural"));
  await click("Ayşe Demir");
  await settle();
  fireEvent.click(await screen.findByRole("tab", { name: /^Planlar/u }));
  await settle();
  await click("Tedavi");
  await settle();
  const said = (document.body.textContent ?? "").replaceAll("\u00a0", " ");
  expect(said).toMatch(/Birinci toplamı\D*2\.200,00/u);
  expect(said).toMatch(/İkinci toplamı\D*4\.400,00/u);
  expect(said).toContain("6.600,00");
  expect(said).not.toContain("7.700,00");
  // The row itself stays, with its amount.
  expect(said).toContain("1.100,00");
  expect(said).toContain("Vazgeçildi");
});
