// A paper is understood by itself: a receipt says whose it is, their phone and what the money is
// for; a plan's paper says the person's phone and its day. Nothing is said that is not known.
import { definePracticeProgram } from "@handijitcom/engine-practice-management";
import { expect, it } from "vitest";

import { openPractice, tl } from "../support/practice";

const plainText = (html: string): string =>
  html
    .replace(/<style[\s\S]*?<\/style>/gu, "")
    .replace(/<[^>]+>/gu, " ")
    .replace(/\s+/gu, " ");
const PHONE = "0532 111 22 33";
const open = (clients: "animals" | "people" = "people") => {
  const clinic = openPractice({
    program: definePracticeProgram({
      id: "test",
      name: "Test",
      glyph: "program-frame",
      clients,
    }),
  });
  const { add, call } = clinic;
  const exam = add("services.service", {
    name: "Muayene",
    sale_price: 10_000_000,
    duration: 30,
  });
  return {
    ...clinic,
    exam,
    charge: (client: string): void => {
      call("billing.charge.add", { client, product: exam.id });
    },
    receipt: (account: string, lira: number, more = {}): string => {
      const { id } = call<{ id: string }>("billing.collect", {
        account,
        amount: tl(lira),
        method: "cash",
        ...more,
      });
      return plainText(
        call<{ html: string }>("outputs.render", {
          output: "receipt",
          record: id,
        }).html
      );
    },
  };
};

it("a receipt says the payer's phone and the work it is for", () => {
  const { call, charge, client, file, receipt } = open();
  const ayse = client("Ayşe Demir", { phone: PHONE });
  const { accountId: account } = file(ayse.id);
  charge(ayse.id);
  call("party.charge", {
    account,
    amount: tl(200),
    description: "Eski defter",
  });
  const text = receipt(account, 1200);
  expect(text).toContain(PHONE);
  expect(text).toMatch(/Muayene/u);
  expect(text).toMatch(/Eski defter/u);
  // What else is owed is the statement's.
  expect(text).not.toMatch(/Toplam borç|Kalan borç/u);
});

it("a receipt of an owner names the animal, and one for nothing owed says nothing of it", () => {
  const { animal, charge, file, owner, receipt } = open("animals");
  const kaan = owner("Kaan Ak");
  const boncuk = animal("Boncuk", kaan, { species: "cat" });
  const { accountId: account } = file(boncuk.id);
  charge(boncuk.id);
  expect(receipt(account, 1000)).toMatch(/Muayene · Boncuk/u);
  expect(receipt(account, 100, { accept: ["over_debt"] })).not.toMatch(
    /Muayene|Ne için/iu
  );
});

it("a plan's paper says the phone and the day, and no column nobody filled", () => {
  const { add, call, client, exam } = open();
  const ayse = client("Ayşe Demir", { phone: PHONE });
  const plan = add("plans.plan", {
    client: ayse.id,
    title: "Tedavi planı",
    plan_kind: "treatment",
  });
  add("plans.item", { plan: plan.id, service: exam.id, quantity: 1 });
  const text = plainText(
    call<{ html: string }>("outputs.render", {
      output: "plan",
      record: plan.id,
    }).html
  );
  expect(text).toContain(PHONE);
  expect(text).toMatch(/22\.12\.2026/u);
  expect(text).not.toMatch(/Bölge|Diş no/u);
});
