// What somebody types the moment a window opens stays: no answer that comes later draws the field
// away from under it, and no field takes the focus from the one they have gone to.
import { todayIso } from "@handijitcom/app-kit";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";
import { expect, test } from "vitest";

import { hostProgram } from "../../host/program";
import { EncounterCloseDialog } from "../../lib/react/dialogs/encounter-close";
import { MeasurementDialog } from "../../lib/react/dialogs/measurement";
import { openPractice } from "../support/practice";
import { goTo, openProgram, settle, slowly } from "../support/screen";

const program = hostProgram("people");
const none = (): void => undefined;

const clinic = () => {
  const noon = Date.parse(`${todayIso()}T09:00:00Z`);
  const practice = openPractice({ program, now: () => noon });
  const slow = slowly(practice);
  return {
    ...practice,
    slow,
    show: async (render: () => ReactElement): Promise<void> => {
      await openProgram(slow, program, "active", {
        pages: [
          {
            id: "trial",
            label: "Deneme ekranı",
            icon: null,
            after: "today",
            about: "Deneme.",
            render,
          },
        ],
      });
      await goTo("Deneme ekranı");
      await settle();
    },
  };
};
const boxOf = (label: string): HTMLInputElement =>
  screen.getByLabelText<HTMLInputElement>(label);

test("a price is asked for once it is known who pays, and what is typed stays", async () => {
  const at = clinic();
  const doctor = at.employee("Dr. Elif Kaya");
  const client = at.client("Ayşe Demir");
  const exam = at.add("services.service", {
    name: "Pansuman",
    sale_price: 10_000_000,
    duration: 30,
  });
  const appointment = at.call<{ id: string }>("calendar.book", {
    client: client.id,
    service: exam.id,
    staff: doctor.id,
    startsAt: `${todayIso()}T14:00`,
    override: "Deneme",
  }).id;
  at.slow.hold("encounters.preview");
  await at.show(() => (
    <EncounterCloseDialog
      ending={{ appointment }}
      onClose={none}
      onClosed={none}
    />
  ));
  // It may be paid from a package: a field drawn now would go away with what is typed in it.
  const price = "Pansuman, birim ücret";
  expect(screen.getByLabelText("Pansuman, adet")).toBeDefined();
  expect(screen.queryByLabelText(price)).toBeNull();
  await at.slow.free("encounters.preview");

  at.slow.hold("encounters.preview");
  const box = boxOf(price);
  fireEvent.change(box, { target: { value: "23" } });
  await settle();
  await at.slow.free("encounters.preview");
  expect(boxOf(price)).toBe(box);
  expect(box.value).toContain("23");
});

test("the first measure takes the focus as it is drawn, never from another field", async () => {
  const at = clinic();
  for (const [name, code] of [
    ["Boy", "boy"],
    ["Kilo", "kilo"],
  ])
    at.add("forms.measure-type", { name, code });
  const client = at.client("Ayşe Demir");
  at.slow.hold("forms.measure-type:list");
  await at.show(() => (
    <MeasurementDialog
      client={{ id: client.id, name: "Ayşe Demir" }}
      onClose={none}
      onSaved={none}
    />
  ));
  const focused: string[] = [];
  const watch = (event: FocusEvent): void => {
    focused.push(
      (event.target as HTMLInputElement).labels?.[0]?.textContent ?? ""
    );
  };
  document.addEventListener("focusin", watch);
  // Whoever goes to the second field the moment it is there, before React's later effects run.
  const seen = new MutationObserver(() => {
    const kilo = screen.queryByLabelText<HTMLInputElement>("Kilo");
    if (kilo === null) return;
    seen.disconnect();
    kilo.focus();
  });
  seen.observe(document.body, { childList: true, subtree: true });
  at.slow.release("forms.measure-type:list");
  await waitFor(() => expect(focused).toHaveLength(2));
  await settle();
  document.removeEventListener("focusin", watch);
  expect(focused).toEqual(["Boy", "Kilo"]);
  expect(document.activeElement).toBe(boxOf("Kilo"));
});
