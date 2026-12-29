// A figure of the strip is the count or the sum of the list it opens, whatever is written.
import { definePracticeProgram } from "@handijitcom/engine-practice-management";
import type { BarFigureId } from "@handijitcom/engine-practice-management";
import { describe, expect, it } from "vitest";

import { barOf } from "../../lib/react/bar";
import { DAY, openPractice, tl } from "../support/practice";

const BAR: readonly BarFigureId[] = [
  "visits",
  "waiting",
  "active",
  "calls:recall",
  "receivable",
  "institutions",
  "cash",
  "bank",
  "critical",
];
const PROGRAM = definePracticeProgram({
  id: "deneme",
  name: "Deneme",
  glyph: "program-frame",
  bar: BAR,
  followups: [{ id: "recall", label: "Kontrol" }],
  terms: { "bar.visits": "Bugünkü seans" },
});

describe("the figures under the pages", () => {
  it("open their lists, in the program's own words", () => {
    const { items } = barOf(PROGRAM);
    expect(items.map(({ id }) => id)).toEqual(BAR);
    expect(items[0]).toEqual({
      id: "visits",
      label: "Bugünkü seans",
      kind: "count",
      open: { view: "calendar", tab: "calendar", isToday: true },
      isWarning: false,
    });
    expect(items[3]?.open).toEqual({ view: "followups", tab: "sector:recall" });
    // What waits for somebody is drawn as a warning; money owed is not.
    expect(
      items.filter(({ isWarning }) => isWarning).map(({ id }) => id)
    ).toEqual(["calls:recall", "critical"]);
    // The files are called as the menu calls them.
    expect(items[2]?.label).toBe("Aktif danışan");
    expect(items[5]).toMatchObject({
      label: "Kurum alacağı",
      open: { view: "institutions", tab: "institutions" },
    });
    // Every word is there: none is shown by its key.
    for (const { label } of items) expect(label).not.toContain("bar.");
  });

  it("say what their lists say", () => {
    const clinic = openPractice({ program: PROGRAM });
    const { add, call, list } = clinic;
    const read = () => call<Record<string, number>>("dashboard.bar");
    expect(read()).toEqual(Object.fromEntries(BAR.map((id) => [id, 0])));

    const doctor = clinic.employee("Dr. Elif Kaya");
    const exam = add("services.service", {
      name: "Muayene",
      sale_price: 5_000_000,
      duration: 30,
    });
    const ayse = clinic.client("Ayşe Demir", { opening_balance: 120_000 });
    const mehmet = clinic.client("Mehmet Kaya");
    for (const [client, startsAt] of [
      [ayse, `${DAY}T16:00`],
      [mehmet, `${DAY}T17:00`],
    ] as const)
      call("calendar.book", {
        client: client.id,
        service: exam.id,
        staff: doctor.id,
        startsAt,
      });
    clinic.institution("İl Müdürlüğü", { opening_balance: 220_000 });
    clinic.institution("AXA", { opening_balance: 30_000 });
    const { accountId: account } = clinic.file(ayse.id);
    call("billing.collect", { account, amount: tl(300), method: "cash" });
    call("billing.collect", {
      account,
      amount: tl(150),
      method: "wire_transfer",
    });

    const figures = read();
    expect(figures).toMatchObject({
      visits: 2,
      active: 2,
      receivable: 75_000,
      institutions: 250_000,
      cash: 30_000,
      bank: 15_000,
    });
    // One that paid too much takes nothing off what the others owe.
    const { id: ege } = clinic.institution("Ege");
    call("billing.collect", {
      account: ege,
      amount: 50_000,
      method: "cash",
      accept: ["over_debt"],
    });
    expect(clinic.get("party.institution", ege)["balance"]).toBe(-50_000);
    expect(read()).toMatchObject({ institutions: 250_000, cash: 80_000 });
    // The list gives them a page at a time.
    for (let each = 0; each < 100; each += 1)
      clinic.institution(`Kurum ${String(each)}`, { opening_balance: 100 });
    expect(read()["institutions"]).toBe(260_000);
    const debtors = call<{ rows: { balance: number }[] }>(
      "party.account.debtors",
      { institutions: false }
    );
    expect(figures["receivable"]).toBe(
      debtors.rows.reduce((sum, { balance }) => sum + balance, 0)
    );
    expect(figures["active"]).toBe(
      list("party.client", { filters: { status: ["active"] } }).total
    );
    expect(figures["visits"]).toBe(
      list("calendar.appointment", {
        filters: { date: { from: DAY, to: DAY } },
      }).total
    );
  });
});
