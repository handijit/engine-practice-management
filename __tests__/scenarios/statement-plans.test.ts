// Work stands in the statement on its own day at its own amount, whatever plan it is paid by; the
// instalments stand under it and are not added to it. No sum of any day changes for that.
import { addDays } from "@handijitcom/date";
import type { AccountId } from "@handijitcom/domain-party";
import { customerStatement } from "@handijitcom/domain-party/sqlite";
import { describe, expect, it } from "vitest";

import { DAY, openPractice, tl } from "../support/practice";
import type { Practice, Values } from "../support/practice";

type Line = {
  readonly type: string;
  readonly no?: string;
  readonly description: string;
  readonly date: string;
  readonly label: string;
  readonly debit: number;
  readonly credit: number;
  readonly balance: number;
  readonly isCancelled?: true;
  readonly isReversal?: true;
};
type Instalment = {
  readonly label: string;
  readonly dueOn: string;
  readonly amount: number;
  readonly paid: number;
  readonly open: number;
};
type Statement = {
  readonly opening: number;
  readonly closing: number;
  readonly rows: readonly Line[];
  readonly instalments: readonly Instalment[];
};

const openAccount = () => {
  const clinic = openPractice();
  const { add, call } = clinic;
  const ayse = clinic.client("Ayşe Demir");
  const { accountId: account } = clinic.file(ayse.id);
  const service = add("services.service", {
    name: "Paket",
    sale_price: 32_000_000,
  });
  const charge = (price: number): string =>
    call<{ id: string }>("billing.charge.add", {
      client: ayse.id,
      product: service.id,
      price: tl(price),
    }).id;
  const spread = (charges: readonly string[], more: Values = {}): string =>
    call<{ id: string }>("billing.plan.create", {
      client: ayse.id,
      charges,
      downPayment: tl(500),
      count: 3,
      firstDue: addDays(DAY, 60),
      ...more,
    }).id;
  const pay = (lira: number): void => {
    call("billing.collect", { account, amount: tl(lira), method: "cash" });
  };
  const statementOf = (days: Values = {}): Statement =>
    call<Statement>("party.account.statement", { account, ...days });
  return {
    ...clinic,
    account,
    ayse,
    charge,
    pay,
    statementOf,
    service,
    spread,
  };
};
const words = ({ rows }: Statement) =>
  rows.map(({ credit, date, debit, label }) => [
    date,
    label,
    (debit - credit) / 100,
  ]);
const sum = (rows: readonly Line[]): number =>
  rows.reduce((total, { credit, debit }) => total + debit - credit, 0);

/** The statement of every movement, as it was before anything of a plan was left out of it. */
const every = (
  clinic: Practice,
  account: string,
  days: Values,
  cancelled: boolean
) => {
  const { hooks, services } = clinic.engine();
  return customerStatement(
    { ledger: services.party.ledger, sources: hooks.statementSources },
    account as AccountId,
    { ...days, cancelled }
  ) as unknown as Statement;
};
/** Whichever day it begins or ends on, it carries, closes and adds up to what it did. */
const expectSameSums = (clinic: Practice, account: string): void => {
  for (let back = 1; back >= -45; back -= 1) {
    const day = addDays(DAY, -back);
    for (const days of [{ from: day }, { to: day }, { from: day, to: day }]) {
      const now = clinic.call<Statement>("party.account.statement", {
        account,
        ...days,
      });
      const before = every(clinic, account, days, true);
      expect([days, now.opening, now.closing, sum(now.rows)]).toEqual([
        days,
        before.opening,
        before.closing,
        sum(before.rows),
      ]);
      expect(now.rows.at(-1)?.balance ?? now.opening).toBe(now.closing);
    }
  }
};

describe("work that is paid in instalments", () => {
  it("stands on its own day, and its instalments under the statement", () => {
    const clinic = openAccount();
    const { account, charge, later, statementOf, spread } = clinic;
    const work = charge(3200);
    later(9);
    spread([work]);
    const statement = statementOf();
    expect(words(statement)).toEqual([[DAY, "Paket", 3200]]);
    expect(statement.rows[0]).not.toHaveProperty("isCancelled");
    expect(statement.closing).toBe(tl(3200));
    expect(
      statement.instalments.map(({ amount, label, open, paid }) => [
        label,
        amount / 100,
        paid / 100,
        open / 100,
      ])
    ).toEqual([
      ["Peşinat", 500, 0, 500],
      ["1/3. taksit", 900, 0, 900],
      ["2/3. taksit", 900, 0, 900],
      ["3/3. taksit", 900, 0, 900],
    ]);
    expectSameSums(clinic, account);
  });

  it("stands so when the plan is made the day it is charged", () => {
    const clinic = openAccount();
    const { account, charge, pay, statementOf, spread } = clinic;
    spread([charge(3200)]);
    pay(1000);
    const statement = statementOf();
    expect(words(statement)).toEqual([
      [DAY, "Paket", 3200],
      [DAY, "Tahsilat TH-2026-000001", -1000],
    ]);
    expect(
      statement.instalments.map(({ open, paid }) => [paid / 100, open / 100])
    ).toEqual([
      [500, 0],
      [500, 400],
      [0, 900],
      [0, 900],
    ]);
    expectSameSums(clinic, account);
  });

  it("stands so when a part was paid before, and other work is charged that day", () => {
    const clinic = openAccount();
    const { account, charge, later, pay, statementOf, spread } = clinic;
    const work = charge(3200);
    pay(1200);
    later(3);
    charge(400);
    spread([work], { downPayment: 0, count: 2 });
    expect(words(statementOf()).map(([, , amount]) => amount)).toEqual([
      3200, -1200, 400,
    ]);
    expectSameSums(clinic, account);
  });

  it("says nothing of a plan given up: the work is owed as it was", () => {
    const clinic = openAccount();
    const { account, call, charge, later, statementOf, spread } = clinic;
    const work = charge(3200);
    later(9);
    const plan = spread([work]);
    later(10);
    call("billing.plan.cancel", { plan, reason: "Vazgeçti" });
    expect(words(statementOf())).toEqual([[DAY, "Paket", 3200]]);
    expect(statementOf().instalments).toEqual([]);
    expectSameSums(clinic, account);
    // The work itself given up is said on its day.
    later(2);
    call("billing.charge.cancel", { charge: work, reason: "Yapılmadı" });
    expect(statementOf().rows).toMatchObject([
      { date: DAY, label: "Paket", isCancelled: true },
      {
        date: addDays(DAY, 21),
        label: "Paket (geri alındı)",
        isReversal: true,
      },
    ]);
    expectSameSums(clinic, account);
  });

  it("says what was taken off the agreement on its day", () => {
    const clinic = openAccount();
    const { account, add, ayse, call, later, statementOf, service, spread } =
      clinic;
    const plan = add("plans.plan", {
      client: ayse.id,
      title: "Plan",
      plan_kind: "treatment",
    }).id;
    const [first, second] = [200_000, 120_000].map(
      (unit_price) =>
        add("plans.item", {
          plan,
          service: service.id,
          quantity: 1,
          unit_price,
        }).id
    ) as [string, string];
    call("plans.present", { plan });
    call("plans.decide", {
      plan,
      items: [first, second].map((item) => ({ item, decision: "accepted" })),
    });
    spread([], { planItems: [first, second] });
    later(4);
    call("plans.decide", {
      plan,
      items: [
        {
          item: second,
          decision: "declined",
          reason: "Pahalı",
          remindOn: addDays(DAY, 60),
        },
      ],
    });
    const statement = statementOf();
    expect(statement.closing).toBe(tl(2000));
    expect(words(statement).map(([date, , amount]) => [date, amount])).toEqual([
      [DAY, 2000],
      [DAY, 1200],
      [addDays(DAY, 4), -1200],
    ]);
    expect(
      statement.instalments.reduce((total, { open }) => total + open, 0)
    ).toBe(tl(2000));
    expectSameSums(clinic, account);
  });

  it("is the same on the screen, on paper and in the Excel file", () => {
    const clinic = openAccount();
    const { account, call, charge, later, pay, statementOf, spread } = clinic;
    const work = charge(3200);
    later(9);
    spread([work]);
    pay(700);
    const item = { output: "account-statement", record: account };
    const { instalments, rows } = statementOf();
    const html = call<{ html: string }>("outputs.render", item).html;
    const body = html
      .slice(html.indexOf("</style>"))
      .replace(/<[^>]+>/gu, " ")
      .replace(/\s+/gu, " ");
    expect(body).not.toContain("geri alındı");
    for (const text of [
      "Ücret Paket 3.200,00",
      "Tahsilat TH-2026-000001 Nakit -700,00",
      "TAKSİTLER",
      "bu tutarlar borca ayrıca eklenmez",
    ])
      expect(body).toContain(text);
    for (const { label } of instalments) expect(body).toContain(label);
    const { tables } = call<{
      tables: { name: string; rows: unknown[][] }[];
    }>("outputs.excel", item);
    const [sheet, plan] = tables as [
      { rows: unknown[][] },
      { name: string; rows: unknown[][] },
    ];
    // Nothing was carried over, and no row says so.
    expect(sheet.rows).toEqual([
      [expect.any(String), "Ücret", null, "Paket", 3200, null, 3200],
      [
        expect.any(String),
        "Tahsilat",
        "TH-2026-000001",
        "Nakit",
        null,
        -700,
        2500,
      ],
    ]);
    expect(
      rows.map(({ balance, description, no, type }) => [
        type,
        no === "" ? null : no,
        description,
        balance / 100,
      ])
    ).toEqual(sheet.rows.map((row) => [row[1], row[2], row[3], row.at(-1)]));
    expect(plan.name).toBe("Taksitler (borcun içinde)");
    expect(plan.rows).toEqual(
      instalments.map(({ amount, dueOn, label, open, paid }) => [
        label,
        dueOn,
        amount / 100,
        paid / 100,
        open / 100,
      ])
    );
  });
});
