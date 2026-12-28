// The end of an encounter on the screen: the same step from its page, the calendar and the desk.
import { todayIso } from "@handijitcom/app-kit";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { expect, test } from "vitest";

import { hostProgram } from "../../host/program";
import { EncounterCloseDialog } from "../../lib/react/dialogs/encounter-close";
import type { Ending } from "../../lib/react/dialogs/encounter-close";
import { EncounterPage } from "../../lib/react/pages/EncounterPage";
import { ReceptionPage } from "../../lib/react/pages/ReceptionPage";
import { VisitDrawer } from "../../lib/react/visit-drawer";
import { openPractice, tl } from "../support/practice";
import type { Row, Values } from "../support/practice";
import { goTo, openProgram, settle } from "../support/screen";

const program = hostProgram("people");
const none = (): void => undefined;

const clinic = () => {
  const noon = Date.parse(`${todayIso()}T09:00:00Z`);
  const practice = openPractice({ program, now: () => noon });
  const { add, call } = practice;
  const doctor = practice.employee("Dr. Elif Kaya");
  const client = practice.client("Ayşe Demir");
  const exam = add("services.service", {
    name: "Pansuman",
    sale_price: 10_000_000,
    duration: 30,
  });
  const show = async (render: () => ReactElement): Promise<void> => {
    await openProgram(practice, program, "active", {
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
  };
  return {
    ...practice,
    client,
    doctor,
    exam,
    show,
    begin: (more: Values = {}): string =>
      call<{ ids: string[] }>("encounters.open", {
        kind: "Görüşme",
        client: client.id,
        staff: doctor.id,
        ...more,
      }).ids[0] as string,
    showEnd: (ending: Ending): Promise<void> =>
      show(() => (
        <EncounterCloseDialog ending={ending} onClose={none} onClosed={none} />
      )),
    owed: (): number[] =>
      practice
        .list("billing.charge")
        .rows.map((row: Row) => row["client_share"] as number),
  };
};

const dialog = (): ReturnType<typeof within> =>
  within(screen.getByTestId("encounter-close-dialog"));
const press = async (name: string | RegExp): Promise<void> => {
  fireEvent.click(dialog().getByRole("button", { name }));
  await settle();
};
const typed = async (label: string, value: string): Promise<void> => {
  const box = dialog().getByLabelText(label);
  fireEvent.change(box, { target: { value } });
  fireEvent.blur(box);
  await settle();
};
const choose = async (label: RegExp, option: RegExp): Promise<void> => {
  fireEvent.click(dialog().getAllByRole("combobox", { name: label })[0]!);
  await settle();
  fireEvent.click(await screen.findByRole("option", { name: option }));
  await settle();
};
const words = (): string =>
  screen.getByTestId("encounter-close-dialog").textContent;

test("asks before it ends with nothing written, and says who will owe what", async () => {
  const at = clinic();
  const encounter = at.begin();
  const status = () =>
    at.call<{ status: string }>("encounters.get", { encounter }).status;
  await at.showEnd({ encounter });
  await press("Bitir");
  expect(words()).toContain("Hizmet seçilmedi, ücret yazılmayacak.");
  expect(status()).toBe("open");

  // Once something is done the question is gone, and its price is seen and can be written.
  await choose(/^Yapılan .* ekle/u, /Pansuman/u);
  expect(words()).not.toContain("Böyle bitsin mi?");
  expect(words()).toContain("Ayşe Demir: 1.000,00");
  await typed("Pansuman, birim ücret", "800");
  expect(words()).toContain("Ayşe Demir: 800,00");
  await press("Bitir");
  expect([status(), at.owed()]).toEqual(["closed", [tl(800)]]);
});

test("ends for free when it is said twice", async () => {
  const at = clinic();
  const encounter = at.begin();
  await at.showEnd({ encounter });
  await choose(/^Yapılan .* ekle/u, /Pansuman/u);
  await typed("Pansuman, birim ücret", "0");
  await press("Bitir");
  expect(words()).toContain("Ücret yazılmayacak. Böyle bitsin mi?");
  await press("Evet, bitir");
  expect(at.owed()).toEqual([0]);
  expect(at.call("encounters.get", { encounter })).toMatchObject({
    status: "closed",
  });
});

test("writes a product given by hand to the debt, and asks when the stock is short", async () => {
  const at = clinic();
  const [group] = at.list("catalog.group").rows;
  const food = at.add("catalog.product", {
    name: "Mama",
    group: group?.id,
    vat_rate: 2000,
    sale_price: 450 * 10_000,
  });
  at.add("catalog.product", {
    name: "Pamuk",
    group: group?.id,
    vat_rate: 2000,
  });
  at.call("stock.item.enter", { product: food.id, quantity: 100_000 });
  const encounter = at.begin();
  await at.showEnd({ encounter });
  await choose(/^Başka malzeme/u, /Mama/u);
  expect(words()).toContain("Ayşe Demir: 450,00");
  await typed("Mama, miktar", "20");
  await press("Bitir");
  expect(words()).toContain("“Mama”: stokta 10 var, 20 yazdınız.");
  await typed("Mama, miktar", "2");
  expect(words()).not.toContain("Böyle bitsin mi?");

  // One without a price is a part of the service; to be charged, its price is asked for.
  await choose(/^Başka malzeme/u, /Pamuk/u);
  fireEvent.click(
    within(dialog().getByRole("row", { name: /Pamuk/u })).getByRole("checkbox")
  );
  await settle();
  await press("Bitir");
  expect(words()).toContain("“Pamuk” için ücreti yazın.");
  await typed("Pamuk, birim ücret", "10");
  await press("Bitir");
  expect(at.owed().sort()).toEqual([tl(10), tl(900)]);
});

test("“Bitti” in the calendar writes the charge of the appointment (D17)", async () => {
  const at = clinic();
  const { id } = at.call<{ id: string }>("calendar.book", {
    client: at.client.id,
    service: at.exam.id,
    staff: at.doctor.id,
    startsAt: `${todayIso()}T14:00`,
    override: "Deneme",
  });
  at.call("calendar.arrive", { appointment: id });
  await at.show(() => <VisitDrawer id={id} onClose={none} onChanged={none} />);
  fireEvent.click(screen.getByRole("button", { name: "Bitti" }));
  await settle();
  expect(words()).toContain("Ayşe Demir: 1.000,00");
  await press("Bitir");
  expect(at.owed()).toEqual([tl(1000)]);
  expect(at.get("calendar.appointment", id)["appointment_status"]).toBe("done");
});

test("“Bitti” at the desk asks who saw them, and then what was done (A1)", async () => {
  const at = clinic();
  const { id } = at.call<{ id: string }>("reception.admit", {
    client: at.client.id,
  });
  at.call("reception.call", { visit: id });
  await at.show(() => <ReceptionPage tab="inside" />);
  fireEvent.click(screen.getByRole("button", { name: "Bitti" }));
  await settle();
  await press("Bitir");
  expect(words()).toContain("Kimin gördüğünü seçin.");
  await choose(new RegExp(`^${program.term("staff")}`, "u"), /Elif Kaya/u);
  await choose(/^Yapılan .* ekle/u, /Pansuman/u);
  await press("Bitir");
  expect(at.owed()).toEqual([tl(1000)]);
  expect(at.get("reception.visit", id)["reception_status"]).toBe("done");
});

test("a note writes itself: as its box is left, and a moment after the last letter (P15)", async () => {
  const at = clinic();
  const encounter = at.begin();
  const kept = () =>
    at.call<{ complaint: string; findings: string }>("encounters.get", {
      encounter,
    });
  await at.show(() => <EncounterPage id={encounter} />);
  const box = (term: "complaint" | "findings"): HTMLElement =>
    screen.getAllByLabelText(
      new RegExp(`^${program.term(term)}`, "u")
    )[0] as HTMLElement;
  fireEvent.change(box("complaint"), { target: { value: "Ağrı" } });
  fireEvent.blur(box("complaint"));
  await settle();
  expect(kept().complaint).toBe("Ağrı");

  fireEvent.change(box("findings"), { target: { value: "Şişlik" } });
  expect(kept().findings).toBe("");
  await waitFor(() => expect(kept().findings).toBe("Şişlik"), {
    timeout: 4000,
  });
  // There is nothing left to be asked about.
  fireEvent.click(screen.getAllByRole("link")[0] as HTMLElement);
  await settle();
  expect(screen.queryByRole("dialog")).toBeNull();
});
