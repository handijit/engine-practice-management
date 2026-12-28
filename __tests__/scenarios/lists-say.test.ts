// A list says what the work was, what it cost, what was paid of it and what is left, without a
// record being opened; every column of a record's list is one of its own fields.
import { ALL_RECORDS } from "@handijitcom/engine-practice-management";
import { addDays } from "@handijitcom/date";
import { describe, expect, it } from "vitest";

import { DAY, openPractice, tl } from "../support/practice";

const PHONE = "+905321112233";

const openLists = () => {
  const clinic = openPractice();
  const { add, call } = clinic;
  const doctor = clinic.employee("Dr. Elif Kaya");
  const exam = add("services.service", {
    name: "Muayene",
    sale_price: 10_000_000,
    duration: 30,
  });
  const ayse = clinic.client("Ayşe Demir", { phone: PHONE });
  const { accountId: account } = clinic.file(ayse.id);
  const see = (): string => {
    const [encounter] = call<{ ids: string[] }>("encounters.open", {
      client: ayse.id,
      staff: doctor.id,
      kind: "Muayene",
    }).ids as [string];
    call("encounters.close", {
      encounter,
      services: [{ service: exam.id, quantity: 1 }],
    });
    return encounter;
  };
  const pay = (lira: number): void => {
    call("billing.collect", { account, amount: tl(lira), method: "cash" });
  };
  const first = (channel: string) => clinic.list(channel).rows[0];
  return { ...clinic, account, ayse, doctor, exam, first, pay, see };
};

describe("a list", () => {
  it("says what was charged, paid and left of a piece of work", () => {
    const { first, pay, see } = openLists();
    see();
    pay(400);
    const sums = { total: tl(1000), open: tl(600) };
    expect(first("billing.charge")).toMatchObject({ ...sums, paid: tl(400) });
    expect(first("encounters.encounter")).toMatchObject(sums);
    pay(600);
    expect(first("encounters.encounter")).toMatchObject({ open: 0 });
  });

  it("says no amount of what cost nothing, nor a payment of what is paid in instalments", () => {
    const { account, ayse, call, doctor, first, list, pay, see } = openLists();
    const [free] = call<{ ids: string[] }>("encounters.open", {
      client: ayse.id,
      staff: doctor.id,
      kind: "Muayene",
    }).ids as [string];
    expect(first("encounters.encounter")).toMatchObject({
      id: free,
      total: null,
      open: null,
    });
    call("encounters.cancel", { encounter: free });
    see();
    call("billing.plan.create", {
      client: ayse.id,
      charges: [list("billing.charge").rows[0]?.id],
      downPayment: 0,
      count: 2,
      firstDue: addDays(DAY, 30),
    });
    expect(first("billing.charge")).toMatchObject({
      charge_status: "planned",
      paid: null,
    });
    pay(200);
    expect(first("billing.instalment")).toMatchObject({
      payer: "Ayşe Demir",
      phone: PHONE,
      amount: tl(500),
      paid: tl(200),
      open: tl(300),
    });
    expect(account).not.toBe("");
  });

  it("has the number to call beside an hour, and what an animal's owner owes", () => {
    const { ayse, call, doctor, exam, first } = openLists();
    call("calendar.book", {
      client: ayse.id,
      service: exam.id,
      staff: doctor.id,
      startsAt: `${DAY}T16:00`,
    });
    expect(first("calendar.appointment")).toMatchObject({ phone: PHONE });
    const vet = openPractice();
    const owner = vet.owner("Deniz Ak", { opening_balance: 120_000 });
    vet.animal("Boncuk", owner);
    expect(vet.list("party.animal").rows[0]).toMatchObject({
      balance: 120_000,
    });
  });

  it("is of its record's own fields", () => {
    for (const { fields, id, list, export: sheet } of ALL_RECORDS) {
      const named = [
        ...(list?.columns.map(({ field }) => field) ?? []),
        ...(typeof sheet === "object" ? (sheet.columns ?? []) : []),
      ];
      expect([id, named.filter((field) => !(field in fields))]).toEqual([
        id,
        [],
      ]);
    }
  });
});
