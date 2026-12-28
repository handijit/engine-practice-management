// A paper's file says whose it is, what it is and which one; never what was done or found.
import { describe, expect, it } from "vitest";

import { DAY, openPractice, tl } from "../support/practice";

type Named = {
  readonly fileName: { of?: string | null; document: string; detail?: string };
};
const TELLING = "Depresyon";

const openNamed = () => {
  const clinic = openPractice();
  const { add, call } = clinic;
  const doctor = clinic.employee("Dr. Elif Kaya");
  const work = add("services.service", {
    name: `${TELLING} görüşmesi`,
    sale_price: 3_000_000,
    vat_rate: 1000,
    duration: 30,
  });
  const ayse = clinic.client("Ayşe Demir");
  const { accountId: account } = clinic.file(ayse.id);
  const { id: charge } = call<{ id: string }>("billing.charge.add", {
    client: ayse.id,
    product: work.id,
  });
  const nameOf = (output: string, record: string, params = {}) =>
    call<Named>("outputs.render", { output, record, params }).fileName;
  const sheetOf = (output: string, record: string, params = {}) =>
    call<Named>("outputs.excel", { output, record, params }).fileName;
  return { ...clinic, account, ayse, charge, doctor, nameOf, sheetOf, work };
};

describe("a paper's file", () => {
  it("has the person's name, the paper's and its number or its days", () => {
    const clinic = openNamed();
    const { account, ayse, call, charge, nameOf, sheetOf } = clinic;
    const of = "Ayşe Demir";
    const { id, version } = call<{ id: string; version: number }>(
      "billing.invoice.draft",
      { account, charges: [charge] }
    );
    expect(nameOf("invoice", id)).toEqual({
      of,
      document: "Fatura",
      detail: DAY,
    });
    const issued = call<{ id: string }>("billing.invoice.issue", {
      invoice: id,
      version,
    });
    expect(nameOf("invoice", issued.id)).toEqual({
      of,
      document: "Fatura",
      detail: expect.stringMatching(/\d/u) as unknown,
    });
    expect(nameOf("invoice", issued.id).detail).not.toBe(DAY);
    const { id: paid } = call<{ id: string }>("billing.collect", {
      account,
      amount: tl(100),
      method: "cash",
    });
    expect(nameOf("receipt", paid)).toMatchObject({
      of,
      document: "Tahsilat makbuzu",
    });
    const days = { from: "2026-12-01", to: DAY };
    const statement = {
      of,
      document: "Hesap dökümü",
      detail: `2026-12-01-${DAY}`,
    };
    expect(nameOf("account-statement", account, days)).toEqual(statement);
    expect(sheetOf("account-statement", account, days)).toEqual(statement);
    expect(nameOf("account-statement", account).detail).toBe(DAY);
    expect(sheetOf("client-card", ayse.id)).toEqual({
      of,
      document: "Dosya dökümü",
      detail: DAY,
    });
    expect(nameOf("day-list", "2026-12-24")).toMatchObject({
      document: "Gün listesi",
      detail: "2026-12-24",
    });
  });

  it("does not tell of the person's health", () => {
    const clinic = openNamed();
    const { add, ayse, call, doctor, nameOf, work } = clinic;
    const plan = add("plans.plan", {
      client: ayse.id,
      title: `${TELLING} planı`,
      plan_kind: "treatment",
    });
    add("plans.item", { plan: plan.id, service: work.id, quantity: 1 });
    const { id: visit } = call<{ id: string }>("calendar.book", {
      client: ayse.id,
      service: work.id,
      staff: doctor.id,
      startsAt: `${DAY}T16:00`,
    });
    const encounter = call<{ ids: string[] }>("encounters.open", {
      client: ayse.id,
      staff: doctor.id,
      kind: `${TELLING} görüşmesi`,
    }).ids[0] as string;
    for (const [output, record] of [
      ["plan", plan.id],
      ["appointment-card", visit],
      ["session-sheet", encounter],
    ] as const) {
      const name = nameOf(output, record);
      expect(name.of).toBe("Ayşe Demir");
      expect(JSON.stringify(name)).not.toContain(TELLING);
    }
    // As the program calls an encounter.
    expect(nameOf("session-sheet", encounter).document).toBe("Görüşme föyü");
  });
});
