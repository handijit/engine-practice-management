// A right given by mistake goes from its row, and "Geri al" puts it back.
import { fireEvent, screen } from "@testing-library/react";
import { expect, test } from "vitest";

import { hostProgram } from "../../host/program";
import { openPractice } from "../support/practice";
import { click, goTo, openProgram, settle } from "../support/screen";

const openRights = async () => {
  const program = hostProgram("people");
  const practice = openPractice({ program });
  const service = practice.add("services.service", {
    name: "Masaj",
    sale_price: 10_000_000,
    vat_rate: 1000,
    duration: 30,
  });
  const pack = practice.add("services.package", {
    name: "10 seans",
    service: service.id,
    sessions: 10,
    sale_price: 20_000_000,
    vat_rate: 1000,
  });
  const client = practice.client("Ayşe Demir").id;
  const show = async (): Promise<void> => {
    await openProgram(practice, program);
    await goTo(program.term("client.plural"));
    await click("Ayşe Demir");
    await settle();
    fireEvent.click(await screen.findByRole("tab", { name: /^Planlar/u }));
    await settle();
  };
  const rights = (): { used: number }[] =>
    practice.call<{ rights: { used: number }[] }>("plans.entitlement.balance", {
      client,
    }).rights;
  return { ...practice, client, pack, rights, service, show };
};

test("a right loaded by mistake is deleted, and put back", async () => {
  const { call, client, rights, service, show } = await openRights();
  call("plans.entitlement.grant", {
    client,
    service: service.id,
    source: "report",
    amount: 5,
    from: "2026-12-01",
  });
  await show();
  await click("Sil");
  expect(await screen.findByText("Hak silindi.")).toBeTruthy();
  await settle();
  expect(rights()).toEqual([]);
  expect(screen.queryByRole("button", { name: "Sil" })).toBeNull();
  await click("Geri al");
  expect(await screen.findByText("Geri alındı.")).toBeTruthy();
  expect(rights()).toHaveLength(1);
});

test("a package cancelled by mistake is put back with what it is owed", async () => {
  const { call, client, pack, rights, show } = await openRights();
  call("plans.package.sell", { client, package: pack.id });
  await show();
  await click("Paketi iptal et");
  const dialog = await screen.findByRole("dialog");
  fireEvent.change(dialog.querySelector("textarea, input") as HTMLElement, {
    target: { value: "Yanlış kişi" },
  });
  fireEvent.click(
    [...dialog.querySelectorAll("button")].find(
      ({ textContent }) => textContent === "Paketi iptal et"
    ) as HTMLElement
  );
  expect(await screen.findByText("Paket iptal edildi.")).toBeTruthy();
  await settle();
  expect(rights()).toEqual([]);
  await click("Geri al");
  await screen.findByText("Geri alındı.");
  expect(rights()).toHaveLength(1);
});
