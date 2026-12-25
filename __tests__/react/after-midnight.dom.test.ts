// Half past midnight in Türkiye is still the day before in UTC, the way an instant is kept: what is
// done then stands on its own day and at its own hour, on the screen and in the file's sheets.
import { todayIso } from "@handijitcom/app-kit";
import { fireEvent, screen } from "@testing-library/react";
import { expect, test } from "vitest";

import { hostProgram } from "../../host/program";
import { openPractice, versionOf } from "../support/practice";
import type { Row } from "../support/practice";
import { goTo, openProgram, settle } from "../support/screen";

const TODAY = todayIso();
const program = hostProgram("people");

const openAtNight = () => {
  const practice = openPractice({
    program,
    now: () => Date.parse(`${TODAY}T00:30:00+03:00`),
  });
  const { call } = practice;
  const client = practice.client("Ayşe Demir");
  call("encounters.open", {
    client: client.id,
    staff: practice.employee("Dr. Elif Kaya").id,
    kind: "Muayene",
  });
  const { id } = call<{ id: string }>("forms.template.fields.save", {
    code: "uyku",
    name: "Uyku ölçeği",
    kind: "scale",
    fields: [
      {
        code: "uyku",
        label: "Uyku",
        kind: "number",
        decimals: 0,
        required: false,
      },
    ],
  });
  call("forms.template.publish", versionOf(practice.get("forms.template", id)));
  call("forms.profile.save", {
    template: id,
    version: null,
    requiredAtClose: false,
    scores: [{ name: "Toplam", formula: "uyku" }],
  });
  const target = { type: "practice.client", id: client.id };
  const response = call<string>("forms.response.start", {
    template: id,
    owner: target,
    target,
  });
  const versionNow = (): number =>
    call<{ response: Row }>("forms.response.get", { id: response }).response
      .version;
  call("forms.response.answer", {
    id: response,
    version: versionNow(),
    values: { uyku: 20_000 },
  });
  call("forms.response.complete", { id: response, version: versionNow() });
  return { practice, client };
};

test("the file's sheets say the day and the hour of the practice", () => {
  const { practice, client } = openAtNight();
  const { tables } = practice.call<{
    tables: { name: string; rows: unknown[][] }[];
  }>("outputs.excel", { output: "client-card", record: client.id });
  const first = (name: string): unknown =>
    tables.find((table) => table.name === name)?.rows[0]?.[0];
  // A sheet's cell is the wall clock's: it is written as it is read.
  expect(first("Görüşmeler")).toEqual(new Date(`${TODAY}T00:30:00Z`));
  expect(first("Formlar")).toEqual(new Date(`${TODAY}T00:00:00Z`));
});

test("a scale's result is shown on the day it was filled in", async () => {
  const { practice } = openAtNight();
  await openProgram(practice, program);
  await goTo("Danışanlar");
  fireEvent.click((await screen.findAllByText("Ayşe Demir"))[0] as HTMLElement);
  await settle();
  fireEvent.click(await screen.findByRole("tab", { name: /^Formlar/u }));
  await settle();
  const table = await screen.findByRole("table", { name: "Puanlar" });
  expect(table.textContent).toContain(TODAY.split("-").reverse().join("."));
});
