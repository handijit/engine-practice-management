// İşlem rıza formu on one screen: the texts open under the service, and nothing written, priced or
// read for one service is ever said of another.
import { fireEvent, screen } from "@testing-library/react";
import { expect, test } from "vitest";

import { hostProgram } from "../../host/program";
import { openPractice } from "../support/practice";
import type { Practice } from "../support/practice";
import { asked, click, goTo, openProgram, settle } from "../support/screen";

const box = (label: RegExp): HTMLInputElement =>
  screen.getByLabelText<HTMLInputElement>(label);
const write = (label: RegExp, value: string): void => {
  fireEvent.change(box(label), { target: { value } });
};
const RISKS = /^Olası istenmeyen sonuçlar/u;
const PROCEDURE = /^İşlem: ne/u;

/** A practice with two services: the doctor wrote the risks of each, and more of the first. */
const open = (kind: "animals" | "people") => {
  const program = hostProgram(kind);
  const practice = openPractice({ program });
  const service = (name: string, more = {}) =>
    practice.add("services.service", {
      name,
      sale_price: 10_000_000,
      duration: 30,
      ...more,
    });
  const pull = service("Çekim", {
    consent_risks: "Kanama olabilir",
    consent_procedure: "Diş çekilir",
  });
  const fill = service("Dolgu", { consent_risks: "Hassasiyet olabilir" });
  const bare = service("Kontrol");
  return { practice, program, pull, fill, bare };
};
/** Opens the form from the file's Rıza tab. */
const toForm = async (list: string, name: string): Promise<void> => {
  await goTo(list);
  fireEvent.click((await screen.findAllByText(name))[0] as HTMLElement);
  await settle();
  fireEvent.click(await screen.findByRole("tab", { name: /^Rıza/u }));
  await settle();
  await click("İşlem rıza formu");
  await settle();
};
const choose = async (name: string): Promise<void> => {
  fireEvent.click(screen.getByRole("combobox", { name: /^Hizmet/u }));
  await settle();
  fireEvent.click(await screen.findByRole("option", { name }));
  await settle();
};
const printed = () =>
  asked.filter(({ input }) =>
    JSON.stringify(input ?? null).includes("procedure-consent")
  );

test("is one screen that opens the chosen service's own texts", async () => {
  const { practice, program, pull } = open("people");
  practice.client("Ayşe Demir");
  await openProgram(practice, program);
  await toForm("Danışanlar", "Ayşe Demir");
  expect(screen.queryByRole("button", { name: "İleri" })).toBeNull();
  expect(screen.queryByLabelText(RISKS)).toBeNull();
  await click("Yazdır");
  await settle();
  expect(screen.getByTestId("procedure").textContent).toContain("seçin.");
  expect(printed()).toEqual([]);
  await choose("Çekim");
  expect([box(RISKS).value, box(PROCEDURE).value]).toEqual([
    "Kanama olabilir",
    "Diş çekilir",
  ]);
  write(PROCEDURE, "Yirmilik diş çekilir");
  await click("Yazdır");
  await settle();
  expect(JSON.stringify(printed()[0]?.input)).toContain(
    JSON.stringify({ consent_procedure: "Yirmilik diş çekilir" })
  );
  expect(JSON.stringify(printed()[0]?.input)).toContain(pull.id);
});

test("says nothing of one service with what was written for another", async () => {
  const { practice, program } = open("people");
  practice.client("Ayşe Demir");
  await openProgram(practice, program);
  await toForm("Danışanlar", "Ayşe Demir");
  await choose("Çekim");
  write(RISKS, "Çene ağrısı da olabilir");
  await choose("Dolgu");
  expect([box(RISKS).value, box(PROCEDURE).value]).toEqual([
    "Hassasiyet olabilir",
    "",
  ]);
  // Back again, it is the doctor's own text and not what was written before.
  await choose("Çekim");
  expect(box(RISKS).value).toBe("Kanama olabilir");
  await choose("Kontrol");
  expect(box(RISKS).value).toBe("");
  await click("Yazdır");
  await settle();
  expect(screen.getByTestId("procedure").textContent).toContain(
    "Olası istenmeyen sonuçları hekim yazmadan form basılmaz."
  );
  expect(printed()).toEqual([]);
});

test("shows and prints nothing of the last service while the next one is read", async () => {
  const { practice, program, bare } = open("people");
  practice.client("Ayşe Demir");
  let arrive = (): void => undefined;
  const slow = {
    ...practice,
    answer: ((channel: string, input?: unknown) => {
      const answer = practice.answer(channel, input);
      return channel === "services.service:get" && input === bare.id
        ? new Promise((resolve) => {
            arrive = () => {
              resolve(answer);
            };
          })
        : answer;
    }) as Practice["answer"],
  };
  await openProgram(slow, program);
  await toForm("Danışanlar", "Ayşe Demir");
  await choose("Çekim");
  await choose("Kontrol");
  expect(screen.queryByLabelText(RISKS)).toBeNull();
  await click("Yazdır");
  await settle();
  expect(printed()).toEqual([]);
  arrive();
  await settle();
  expect(box(RISKS).value).toBe("");
});

test("asks the estimated cost of an animal's procedure again when it is another one", async () => {
  const { practice, program } = open("animals");
  practice.animal("Boncuk", practice.owner("Deniz Ak"), { species: "cat" });
  await openProgram(practice, program);
  await toForm("Hayvanlar", "Boncuk");
  await choose("Çekim");
  write(/^Tahmini bedel/u, "5.000,00 TL");
  await choose("Dolgu");
  expect(box(/^Tahmini bedel/u).value).toBe("");
  await click("Yazdır");
  await settle();
  expect(screen.getByTestId("procedure").textContent).toContain(
    "Tahmini bedeli yazın."
  );
  expect(printed()).toEqual([]);
  write(/^Tahmini bedel/u, "3.000,00 TL");
  await click("Yazdır");
  await settle();
  expect(JSON.stringify(printed()[0]?.input)).toContain("3.000,00 TL");
});
