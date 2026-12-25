// A rule about what an institution pays is called by the institution and the service, never by an id.
import { fireEvent, screen } from "@testing-library/react";
import { expect, test } from "vitest";

import { hostProgram } from "../../host/program";
import { openPractice } from "../support/practice";
import { goTo, openProgram, settle } from "../support/screen";

test("a rule opens under its institution's name", async () => {
  const program = hostProgram("people");
  const practice = openPractice({ program });
  const institution = practice.institution("Güven Sigorta");
  practice.add("services.coverage-rule", {
    institution: institution["account_id"],
    rate: 7000,
  });
  await openProgram(practice, program);
  await goTo("Kurumlar");
  fireEvent.click(await screen.findByRole("tab", { name: /^Katkı payı/u }));
  await settle();
  fireEvent.click(await screen.findByRole("button", { name: "Güven Sigorta" }));
  await settle();
  const dialog = await screen.findByRole("dialog", { name: /Güven Sigorta/u });
  expect(dialog.textContent).not.toContain(String(institution["account_id"]));
});
