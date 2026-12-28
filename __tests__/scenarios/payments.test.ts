import { createStore } from "@handijitcom/data/sqlite";
import { TREASURY_TABLES } from "@handijitcom/domain-treasury/sqlite";
import { addDays } from "@handijitcom/date";
import { describe, expect, it } from "vitest";

import {
  COMMISSION_INDEX_SQL,
  MENTION_INDEX_SQL,
} from "../../lib/sqlite/schema";
import { DAY, openPractice, tl, versionOf } from "../support/practice";
import { WITHOUT_DISCOUNTS } from "../support/before";
import type { Row, Values } from "../support/practice";

type Taken = { readonly id: string; readonly number: string };
type Payment = Values & {
  readonly refundable: number;
  readonly isTakenBack: boolean;
  readonly paid: { readonly amount: number }[];
};

/** A clinic with a file that owes for examinations, and its till. */
const openTill = () => {
  const practice = openPractice();
  const { add, answer, call, client, employee, list } = practice;
  const doctor = employee("Dr. Elif Kaya");
  const exam = add("services.service", {
    name: "Muayene",
    sale_price: 10_000_000,
    vat_rate: 1000,
    duration: 30,
  });
  const ayse = client("Ayşe Demir");
  const account = practice.file(ayse.id).accountId;
  const owe = (lira: number, more: Values = {}): string =>
    call<{ id: string }>("billing.charge.add", {
      client: ayse.id,
      product: exam.id,
      price: tl(lira),
      ...more,
    }).id;
  const charge = (id: string) =>
    call<Values & { debts: { open: number }[]; plan: string | null }>(
      "billing.charge.open",
      { charge: id }
    );
  return {
    ...practice,
    account,
    ayse,
    charge,
    doctor,
    exam,
    owe,
    balance: (): number =>
      call<{ balance: number }>("party.account.state", { account }).balance,
    collect: (lira: number, more: Values = {}): Taken =>
      call<Taken>("billing.collect", {
        account,
        amount: tl(lira),
        method: "cash",
        accept: ["over_debt"],
        ...more,
      }),
    openOf: (id: string): number =>
      charge(id).debts.reduce((sum, { open }) => sum + open, 0),
    payment: (id: string): Payment =>
      call<Payment>("billing.payment.open", { payment: id }),
    payments: (filters: Values = {}): Row[] =>
      list("billing.payment", { filters }).rows,
    closeDay: (counted?: number): { id: string; difference: number }[] => {
      const { tills } = call<{
        tills: {
          summary: { expected: number; session: { id: string } };
        }[];
      }>("treasury.session.read", {});
      const { summary } = tills[0] as (typeof tills)[number];
      return call("treasury.session.close", {
        counts: [
          {
            sessionId: summary.session.id,
            counted: counted ?? summary.expected,
            ...(counted === undefined ? {} : { note: "Para üstü yanlış" }),
          },
        ],
      });
    },
    refusal: (channel: string, input: unknown): string => {
      const given = answer<{
        ok: boolean;
        message: string;
        fields: { message: string }[];
      }>(channel, input);
      expect(given.ok).toBe(false);
      return given.fields[0]?.message ?? given.message;
    },
  };
};
type Till = ReturnType<typeof openTill>;

describe("a collection", () => {
  it("closes the oldest debt first, and stays as an advance", () => {
    const till = openTill();
    const first = till.owe(300);
    const second = till.owe(500);
    const { id, number } = till.collect(400);
    expect([till.openOf(first), till.openOf(second)]).toEqual([0, tl(400)]);
    expect(till.payment(id)).toMatchObject({
      number,
      kind: "collection",
      method: "cash",
      amount: tl(400),
      payer: "Ayşe Demir",
      isTakenBack: false,
    });
    till.collect(600, { method: "card" });
    expect(till.balance()).toBe(-tl(200));
    expect(till.openOf(till.owe(150))).toBe(0);
    expect(till.payments({ method: ["card"] })).toMatchObject([
      { amount: tl(600), kind: "collection", payment_status: "live" },
    ]);
    expect(
      till.payments({ kind: ["refund"], date: { from: DAY, to: DAY } })
    ).toEqual([]);
  });

  it("closes the charge it is given for", () => {
    const till = openTill();
    const first = till.owe(300);
    const second = till.owe(500);
    till.collect(600, { charges: [{ charge: second, amount: tl(500) }] });
    expect([till.openOf(first), till.openOf(second)]).toEqual([tl(200), 0]);
    expect(
      till.refusal("billing.collect", {
        account: till.account,
        amount: tl(100),
        method: "cash",
        charges: [{ charge: first, amount: tl(150) }],
      })
    ).toBe("Borçlara dağıtılan tutar alınan paradan fazla.");
    till.call("billing.charge.cancel", {
      charge: first,
      reason: "Yanlış",
      money: "keep",
    });
    expect(
      till.refusal("billing.collect", {
        account: till.account,
        amount: tl(100),
        method: "cash",
        charges: [{ charge: first, amount: tl(100) }],
      })
    ).toBe("Seçilen ücretlerden birinin borcu yok; listeyi yenileyin.");
  });

  it("goes to the till, the POS or the bank by how it is paid", () => {
    const till = openTill();
    for (const method of ["cash", "card", "wire_transfer"])
      till.collect(100, { method });
    expect(
      till
        .call<{ kind: string; balance: number }[]>("treasury.accounts")
        .map(({ kind, balance }) => [kind, balance])
        .sort()
    ).toEqual([
      ["bank", tl(100)],
      ["cash", tl(100)],
      ["pos", tl(100)],
    ]);
  });

  it("is taken back whole, its debt open again", () => {
    const till = openTill();
    const charge = till.owe(300);
    const { id } = till.collect(300);
    till.call("billing.collect.reverse", {
      payment: id,
      reason: "Yanlış kişi",
    });
    expect(till.openOf(charge)).toBe(tl(300));
    expect(till.payment(id)).toMatchObject({
      isTakenBack: true,
      refundable: 0,
    });
    expect(till.payments()).toMatchObject([{ payment_status: "taken_back" }]);
  });

  it("is seen on its day and on the later day it was taken back", () => {
    const till = openTill();
    till.owe(300);
    const { id } = till.collect(300, { method: "card" });
    till.later(1);
    till.call("billing.collect.reverse", { payment: id, reason: "Yanlış" });
    const next = addDays(DAY, 1);
    expect(
      till
        .payments()
        .map((row) => [row["date"], row["kind"], row["payment_status"]])
    ).toEqual([
      [next, "refund", "live"],
      [DAY, "collection", "taken_back"],
    ]);
    const [back] = till.payments() as [Row];
    expect(till.payment(back.id)).toMatchObject({
      kind: "refund",
      number: null,
      refundable: 0,
      canTakeBack: false,
    });
    expect(
      till.refusal("billing.collect.reverse", {
        payment: back.id,
        reason: "Yine",
      })
    ).toBe("Bu iade geri alınamıyor; parayı yeniden tahsil edin.");
    const daily = till
      .call<{ rows: { values: Values }[] }>("dashboard.report.page", {
        id: "daily",
        request: { filters: { period: { from: DAY, to: next } } },
      })
      .rows.map(({ values }) => [values["date"], values["collected"]]);
    expect(daily).toEqual([
      [next, -tl(300)],
      [DAY, tl(300)],
    ]);
  });

  it("prints its receipt, and what it is not", () => {
    const till = openTill();
    till.owe(300);
    const { id } = till.collect(300);
    const { html, title } = till.call<{ html: string; title: string }>(
      "outputs.render",
      { output: "receipt", record: id }
    );
    expect(title).toContain("Tahsilat makbuzu");
    expect(html).toContain("Bu makbuz mali belge değildir");
  });

  it("is only read as a record", () => {
    const till = openTill();
    till.collect(100);
    const row = till.payments()[0] as Row;
    expect(till.refusal("billing.payment:remove", versionOf(row))).toContain(
      "Tahsilat değiştirilmez"
    );
    expect(
      till.refusal("billing.payment.open", { payment: till.ayse.id })
    ).toBe("Tahsilat bulunamadı.");
  });
});

describe("a refund", () => {
  it("opens as the receipt it is", () => {
    const till = openTill();
    const { id } = till.collect(300);
    const refund = till.call<Taken>("billing.refund", {
      payment: id,
      amount: tl(100),
      method: "cash",
      reason: "Fazla",
    });
    expect(till.payment(refund.id)).toMatchObject({
      kind: "refund",
      number: refund.number,
      refundable: 0,
      canTakeBack: true,
    });
  });

  it("opens again what the part given back had paid", () => {
    const till = openTill();
    const first = till.owe(300);
    const second = till.owe(500);
    const { id } = till.collect(800);
    const refund = (lira: number) =>
      till.call("billing.refund", {
        payment: id,
        amount: tl(lira),
        method: "cash",
        reason: "Seans yapılmadı",
      });
    refund(200);
    expect([till.openOf(first), till.openOf(second)]).toEqual([0, tl(200)]);
    refund(100);
    expect([till.openOf(first), till.openOf(second)]).toEqual([0, tl(300)]);
    expect(till.balance()).toBe(tl(300));
    expect(till.payment(id).refundable).toBe(tl(500));
    expect(
      till.refusal("billing.refund", {
        payment: id,
        amount: tl(501),
        method: "cash",
        reason: "Fazla",
      })
    ).toBe("Bu tahsilattan geri verilebilecek tutarı aşıyor.");
    expect(
      till.refusal("billing.collect.reverse", { payment: id, reason: "Hepsi" })
    ).toBe(
      "Bu tahsilatın bir kısmı iade edildi; kalanını da iadeyle geri verin."
    );
  });

  it("gives back an advance without touching what is paid", () => {
    const till = openTill();
    const charge = till.owe(300);
    const { id } = till.collect(500);
    till.call("billing.refund", {
      payment: id,
      amount: tl(200),
      method: "wire_transfer",
      reason: "Fazla ödeme",
    });
    expect([till.openOf(charge), till.balance()]).toEqual([0, 0]);
  });
});

describe("a deposit", () => {
  it("closes the first debt written after it", () => {
    const till = openTill();
    const { id } = till.call<Taken>("billing.deposit.take", {
      client: till.ayse.id,
      amount: tl(500),
      method: "card",
      note: "İmplant için; 20 Ocak'a kadar",
    });
    expect(till.balance()).toBe(-tl(500));
    expect(till.openOf(till.owe(800))).toBe(tl(300));
    expect(till.payment(id)).toMatchObject({ kind: "down_payment" });
    const { html } = till.call<{ html: string }>("outputs.render", {
      output: "receipt",
      record: id,
    });
    expect(html).toContain("Cayma parası değildir");
    expect(html).toMatch(/20 Ocak(?:'|&#39;)a kadar \(\d+ numaralı dosya\)\./u);
    // What was taken and what for; what somebody owes is not this paper's to say.
    expect(html).not.toMatch(/bakiye|alacağınız|borcunuz/iu);
    till.call("calendar.book", {
      client: till.ayse.id,
      service: till.exam.id,
      staff: till.doctor.id,
      startsAt: `${DAY}T17:00`,
    });
    const again = till.call<Taken>("billing.deposit.take", {
      client: till.ayse.id,
      amount: tl(100),
      method: "cash",
    });
    expect(till.balance()).toBe(tl(200));
    expect(
      till.call<{ note: string }>("billing.payment.open", { payment: again.id })
        .note
    ).toMatch(
      new RegExp(
        `^\\d+ numaralı dosya, ${DAY.split("-").reverse().join("\\.")} randevusu$`,
        "u"
      )
    );
  });
});

describe("a payment plan", () => {
  const terms = (till: Till, more: Values = {}) => ({
    client: till.ayse.id,
    downPayment: tl(1000),
    count: 3,
    firstDue: "2027-01-22",
    ...more,
  });
  type Plan = {
    lines: { label: string; dueOn: string; amount: number; open: number }[];
    open: number;
    charges: string[];
  };

  it("is closed first by the deposit; a finished item owes nothing twice (S14)", () => {
    const till = openTill();
    const plan = till.add("plans.plan", {
      client: till.ayse.id,
      title: "İmplant",
      plan_kind: "treatment",
    });
    const items = [1, 2].map(() =>
      till.add("plans.item", {
        plan: plan.id,
        service: till.exam.id,
        quantity: 1,
        unit_price: tl(6000),
      })
    );
    till.call("plans.decide", {
      plan: plan.id,
      items: items.map(({ id }) => ({ item: id, decision: "accepted" })),
    });
    till.call("billing.deposit.take", {
      client: till.ayse.id,
      amount: tl(2000),
      method: "cash",
    });
    const { id } = till.call<{ id: string }>("billing.plan.create", {
      ...terms(till),
      planItems: items.map((item) => item.id),
      downPayment: tl(2000),
      count: 5,
      method: null,
    });
    expect(till.balance()).toBe(tl(10_000));
    const lines = () =>
      till.call<Plan>("billing.plan.open", { plan: id }).lines;
    expect(lines().map(({ open }) => open)).toEqual([
      0,
      ...Array.from({ length: 5 }, () => tl(2000)),
    ]);
    for (const item of items)
      till.call("plans.item.advance", { item: item.id });
    expect(till.balance()).toBe(tl(10_000));
    till.collect(4000);
    till.later(95);
    const late = till.list("billing.instalment", {
      filters: { status: ["late"] },
    });
    expect(late.rows).toMatchObject([{ line: "3/5. taksit" }]);
  });

  it("is late by the instalments past their day alone, on every screen and in the report", () => {
    const till = openTill();
    till.call("billing.plan.create", {
      ...terms(till, { charges: [till.owe(9000)] }),
      downPayment: 0,
      count: 3,
      method: null,
    });
    // Two days after the first of three.
    till.later(33);
    const late = {
      balance: tl(9000),
      overdueAmount: tl(3000),
      overdueDays: 2,
    };
    expect(
      till.call("party.account.state", { account: till.account })
    ).toMatchObject(late);
    expect(till.call("party.account.debtors", { overdue: true })).toMatchObject(
      { total: 1, rows: [late] }
    );
    const { rows } = till.call<{ rows: { values: Values }[] }>(
      "dashboard.report.page",
      { id: "debtors", request: { filters: {} } }
    );
    expect(rows.map(({ values }) => values)).toMatchObject([
      {
        balance: tl(9000),
        late_1: tl(3000),
        not_due: tl(6000),
        overdue_days: 2,
      },
    ]);
  });

  it("gives the open plans of an older file their days once, and touches nothing else", () => {
    const till = openTill();
    const plan = (): string =>
      till.call<{ id: string }>("billing.plan.create", {
        ...terms(till, { charges: [till.owe(9000)] }),
        downPayment: 0,
        method: null,
      }).id;
    plan();
    till.call("billing.plan.cancel", { plan: plan(), reason: "Vazgeçti" });
    // Until step 5 no instalment had a day; the user had given the last one a day by hand.
    const { raw } = till.engine().db;
    const last = `(SELECT o.movement_id FROM party_open_item o ORDER BY o.due_date DESC LIMIT 1)`;
    raw.exec(`DELETE FROM party_item_due WHERE movement_id <> ${last};
      UPDATE party_item_due SET due_on = '2027-06-01';
      -- What the steps after the fifth made was not there yet.
      ${[...`${COMMISSION_INDEX_SQL}${MENTION_INDEX_SQL}`.matchAll(/INDEX (\w+)/gu)].map(([, name]) => `DROP INDEX ${String(name)};`).join(" ")}
      DROP TABLE practice_plan_item_day;
      ALTER TABLE practice_charge_day DROP COLUMN staff_id;
      ALTER TABLE practice_encounter DROP COLUMN supplies_json;
      ALTER TABLE practice_encounter DROP COLUMN cancelled_on;
      ${WITHOUT_DISCOUNTS}
      ALTER TABLE practice_charge DROP COLUMN full_total;
      UPDATE practice_schema SET version = 4`);
    const kept = () => [
      till.read("SELECT * FROM party_movement ORDER BY id"),
      till.read("SELECT * FROM party_open_item ORDER BY movement_id"),
      till.read("SELECT * FROM party_balance ORDER BY account_id"),
    ];
    const days = () =>
      till
        .read<{ due_on: string }>(
          "SELECT due_on FROM party_item_due ORDER BY due_on"
        )
        .map((row) => row.due_on);
    const before = kept();
    expect(days()).toEqual(["2027-06-01"]);
    till.restart();
    expect(kept()).toEqual(before);
    expect(days()).toEqual(["2027-01-22", "2027-02-22", "2027-06-01"]);
    till.later(33);
    expect(
      till.call("party.account.state", { account: till.account })
    ).toMatchObject({ overdueAmount: tl(3000), overdueDays: 2 });
    till.engine().db.raw.exec("DELETE FROM party_item_due");
    till.restart();
    expect(days()).toEqual([]);
  });

  it("divides what is owed; the client owes the same (S06)", () => {
    const till = openTill();
    const charge = till.owe(4000);
    const input = terms(till, { charges: [charge] });
    const shown = till.call<{ total: number; lines: Values[] }>(
      "billing.plan.preview",
      input
    );
    expect(shown).toMatchObject({
      total: tl(4000),
      lines: [
        { label: "Peşinat", dueOn: DAY, amount: tl(1000) },
        { label: "1/3. taksit", dueOn: "2027-01-22", amount: tl(1000) },
        { label: "2/3. taksit", dueOn: "2027-02-22" },
        { label: "3/3. taksit", dueOn: "2027-03-22" },
      ],
    });
    const { id, payment } = till.call<{ id: string; payment: string }>(
      "billing.plan.create",
      { ...input, method: "cash" }
    );
    expect(till.payment(payment).amount).toBe(tl(1000));
    expect(till.balance()).toBe(tl(3000));
    expect(till.charge(charge)).toMatchObject({ plan: id, debts: [] });
    expect(till.list("billing.charge").rows[0]).toMatchObject({
      charge_status: "planned",
    });
    const plan = till.call<Plan>("billing.plan.open", { plan: id });
    expect(plan.lines.map(({ open }) => open)).toEqual([
      0,
      tl(1000),
      tl(1000),
      tl(1000),
    ]);
    till.collect(1000);
    till.later(40);
    expect(
      till.list("billing.instalment", { filters: { status: ["open"] } }).total
    ).toBe(2);
    till.later(30);
    expect(
      till.list("billing.instalment", {
        filters: {
          status: ["late"],
          due: { from: "2027-01-01", to: "2027-12-31" },
        },
      }).rows
    ).toMatchObject([
      { line: "2/3. taksit", payer: "Ayşe Demir", open: tl(1000) },
    ]);
    expect(
      till
        .call<{ instalments: { label: string }[] }>("party.account.statement", {
          account: till.account,
        })
        .instalments.map(({ label }) => label)
    ).toContain("3/3. taksit");
    expect(
      till.refusal("billing.charge.cancel", { charge, reason: "Vazgeçti" })
    ).toContain("ödeme planına bağlandı");
    // Taken back with some of it paid: what was paid pays the charge itself.
    till.call("billing.plan.cancel", { plan: id, reason: "Vazgeçti" });
    expect([till.balance(), till.openOf(charge)]).toEqual([tl(2000), tl(2000)]);
    expect(till.payment(payment).amount).toBe(tl(1000));
  });

  describe("follows what is agreed of the work", () => {
    /** Two accepted works, 3.000 and 6.000, paid in 1.000 at once and four times 2.000. */
    const openAgreed = (downPayment = 1000) => {
      const till = openTill();
      const plan = till.add("plans.plan", {
        client: till.ayse.id,
        title: "Tedavi",
        plan_kind: "treatment",
      });
      const [filling, crown] = [3000, 6000].map((lira) =>
        till.add("plans.item", {
          plan: plan.id,
          service: till.exam.id,
          quantity: 1,
          unit_price: tl(lira),
        })
      ) as [Row, Row];
      const decide = (of: string, decision: string, ...items: Row[]): void => {
        till.call("plans.decide", {
          plan: of,
          items: items.map(({ id }) => ({
            item: id,
            decision,
            ...(decision === "declined" ? { remindOn: "2027-06-01" } : {}),
          })),
        });
      };
      decide(plan.id, "accepted", filling, crown);
      const { id } = till.call<{ id: string }>("billing.plan.create", {
        ...terms(till, {
          planItems: [filling.id, crown.id],
          downPayment: tl(downPayment),
          count: 4,
        }),
        ...(downPayment === 0 ? {} : { method: "cash" }),
      });
      return {
        ...till,
        id,
        plan,
        filling,
        crown,
        decide,
        opened: () =>
          till.call<Plan & { isCancelled: boolean }>("billing.plan.open", {
            plan: id,
          }),
      };
    };

    it("falls with a price lowered in a new version, once that is accepted (A2)", () => {
      const till = openAgreed();
      expect(till.balance()).toBe(tl(8000));
      const { id: next } = till.call<{ id: string }>("plans.revise", {
        plan: till.plan.id,
        reason: "İndirim",
      });
      till.change("plans.item", till.get("plans.item", till.filling.id), {
        unit_price: tl(500),
      });
      expect(till.balance()).toBe(tl(8000));
      till.decide(next, "accepted", till.filling);
      expect(till.balance()).toBe(tl(5500));
      const plan = till.opened();
      // The last ones first; the days of the others stay.
      expect(plan.lines.map(({ dueOn, open }) => [dueOn, open])).toEqual([
        [DAY, 0],
        ["2027-01-22", tl(2000)],
        ["2027-02-22", tl(2000)],
        ["2027-03-22", tl(1500)],
      ]);
      expect(plan.lines.at(-1)?.label).toBe("3/3. taksit");
      till.later(40);
      expect(
        till.call("party.account.state", { account: till.account })
      ).toMatchObject({ overdueAmount: tl(2000) });
      // Raised again, the last one carries it.
      const { id: third } = till.call<{ id: string }>("plans.revise", {
        plan: next,
        reason: "Zor diş",
      });
      till.change("plans.item", till.get("plans.item", till.filling.id), {
        unit_price: tl(1000),
      });
      till.decide(third, "accepted", till.filling);
      expect(till.balance()).toBe(tl(6000));
      expect(till.opened().lines.at(-1)?.open).toBe(tl(2000));
      // The work itself is charged once, at what was agreed last.
      till.call("plans.item.advance", { item: till.filling.id });
      expect(till.balance()).toBe(tl(6000));
      expect(till.list("billing.charge").rows).toHaveLength(2);
    });

    it("falls with a work given up, and grows by nothing when it is taken back (B4)", () => {
      const till = openAgreed();
      till.decide(till.plan.id, "declined", till.filling);
      expect(till.balance()).toBe(tl(5000));
      expect(till.get("plans.item", till.filling.id)).toMatchObject({
        item_status: "declined",
        reason: "Nedeni yazılmadı",
      });
      expect(till.opened().charges).toHaveLength(1);
      till.decide(till.plan.id, "undecided", till.filling);
      expect(till.get("plans.item", till.filling.id)["item_status"]).toBe(
        "planned"
      );
      // Said yes to again, it is owed as it is done.
      till.decide(till.plan.id, "accepted", till.filling);
      till.call("plans.item.advance", { item: till.filling.id });
      expect(till.balance()).toBe(tl(8000));
    });

    it("ends when nothing of it is left, and what was paid stays the client's", () => {
      const till = openAgreed(0);
      till.collect(7000);
      till.decide(till.plan.id, "declined", till.crown);
      expect(till.balance()).toBe(tl(-7000));
      expect(till.opened().isCancelled).toBe(true);
      till.call("plans.item.advance", { item: till.filling.id });
      expect(till.balance()).toBe(tl(-4000));

      const unpaid = openAgreed(0);
      unpaid.decide(unpaid.plan.id, "declined", unpaid.filling, unpaid.crown);
      expect(unpaid.balance()).toBe(0);
      expect(unpaid.opened().isCancelled).toBe(true);
    });
  });

  it("charges the accepted items it is agreed for, once (S04)", () => {
    const till = openTill();
    const plan = till.add("plans.plan", {
      client: till.ayse.id,
      title: "Tedavi",
      plan_kind: "treatment",
    });
    const items = [1, 2].map(() =>
      till.add("plans.item", {
        plan: plan.id,
        service: till.exam.id,
        quantity: 1,
      })
    );
    const [done, later] = items as [Row, Row];
    expect(
      till.refusal("billing.plan.create", terms(till, { planItems: [done.id] }))
    ).toContain("Yalnız kabul edilmiş");
    till.call("plans.decide", {
      plan: plan.id,
      items: items.map(({ id }) => ({ item: id, decision: "accepted" })),
    });
    const input = terms(till, {
      planItems: [done.id, later.id],
      downPayment: 0,
      count: 2,
    });
    expect(
      till.call<{ total: number; lines: Values[] }>(
        "billing.plan.preview",
        input
      )
    ).toMatchObject({
      total: tl(2000),
      lines: [{ label: "1/2. taksit" }, { label: "2/2. taksit" }],
    });
    const { id } = till.call<{ id: string }>("billing.plan.create", input);
    expect(till.balance()).toBe(tl(2000));
    till.call("plans.item.advance", { item: done.id });
    expect(till.balance()).toBe(tl(2000));
    till.call("plans.item.retreat", { item: done.id });
    till.call("plans.item.advance", { item: done.id });
    expect(till.balance()).toBe(tl(2000));
    till.call("billing.plan.cancel", { plan: id, reason: "Peşin ödeyecek" });
    expect(till.balance()).toBe(tl(1000));
    expect(till.call<Plan>("billing.plan.open", { plan: id })).toMatchObject({
      isCancelled: true,
      charges: [],
    });
  });

  it("moves only what is still open of a charge", () => {
    const till = openTill();
    const charge = till.owe(3000);
    till.collect(1000);
    const { id } = till.call<{ id: string }>("billing.plan.create", {
      ...terms(till, { charges: [charge], downPayment: 0, count: 2 }),
    });
    expect(till.balance()).toBe(tl(2000));
    till.call("billing.plan.cancel", { plan: id, reason: "Vazgeçti" });
    expect([till.balance(), till.openOf(charge)]).toEqual([tl(2000), tl(2000)]);
  });

  it("says why it is refused", () => {
    const till = openTill();
    const charge = till.owe(500);
    const veli = till.client("Veli Can");
    const refused = (more: Values): string =>
      till.refusal(
        "billing.plan.create",
        terms(till, { charges: [charge], downPayment: 0, ...more })
      );
    expect(refused({ charges: [] })).toBe("Ödeme planına girecek borcu seçin.");
    expect(refused({ client: veli.id })).toBe("Ücret başka bir dosyanın.");
    expect(refused({ downPayment: tl(500) })).toBe(
      "Peşinat toplam borçtan küçük olmalı."
    );
    expect(refused({ firstDue: "2026-12-01" })).toBe(
      "İlk taksit bugünden önce olamaz."
    );
    till.collect(500);
    expect(refused({})).toContain("birinin borcu yok");
  });
});

describe("the day's end", () => {
  it("counts the till; a closed day does not change (S16)", () => {
    const till = openTill();
    till.owe(700);
    till.collect(500);
    till.collect(100, { method: "card" });
    const read = till.call<{ tills: Values[] }>("treasury.session.read", {});
    expect(read.tills[0]).toMatchObject({
      summary: { expected: tl(500) },
      comparisons: [{ label: "Kart", expected: tl(100) }],
      lines: [{ label: "Ödenmeyen", amount: tl(100) }],
    });
    const [closed] = till.closeDay(tl(480));
    expect(closed?.difference).toBe(-tl(20));
    expect(
      till.call<{ total: number }>("treasury.session.list", {}).total
    ).toBe(1);
    // The lock is the file's own: no write of any module, nor an undo, reaches the closed day.
    const { data } = till.engine();
    const sessions = createStore(data, TREASURY_TABLES.session);
    const row = sessions.get(closed?.id as string);
    expect(() =>
      sessions.update(closed?.id as string, row?.["version"] as number, {
        counted: tl(500),
      })
    ).toThrow("Bu günün kasası kapandı; kapanmış gün değişmez.");
    expect(
      till.call<{ html: string }>("outputs.render", {
        output: "cash-close",
        record: closed?.id,
      }).html
    ).toContain("480,00");
  });

  it("closes a day that only gave back, and counts a till left open overnight whole", () => {
    const till = openTill();
    till.owe(700);
    const read = () =>
      till.call<{ tills: Values[] }>("treasury.session.read", {}).tills[0];
    const card = till.collect(300, { method: "card" });
    till.closeDay();
    till.later(1);
    till.call("billing.collect.reverse", {
      payment: card.id,
      reason: "Yanlış kart",
    });
    expect(read()).toMatchObject({ comparisons: [], lines: [] });
    till.closeDay();
    // Nobody closes the third day; the fourth is counted with it.
    till.later(1);
    till.collect(100, { method: "card" });
    till.owe(50);
    till.later(1);
    till.collect(200, { method: "card" });
    till.owe(40);
    expect(read()).toMatchObject({
      comparisons: [{ label: "Kart", expected: tl(300) }],
      lines: [{ label: "Ödenmeyen" }],
    });
    till.closeDay();
    till.clock.now += 1000;
    // What is counted is not asked for again.
    expect(read()).toMatchObject({ comparisons: [], lines: [] });
  });

  it("gives a closed day's payment back with a receipt of today", () => {
    const till = openTill();
    const charge = till.owe(300);
    const { id } = till.collect(300);
    till.closeDay();
    till.later(1);
    const { movements } = till.call<{ movements: string[] }>(
      "billing.collect.reverse",
      { payment: id, reason: "Yanlış kişi" }
    );
    expect(movements).toHaveLength(1);
    expect(till.openOf(charge)).toBe(tl(300));
    expect(till.payment(id).isTakenBack).toBe(true);
  });

  it("keeps an expense on its day and takes it back on the day of the taking back", () => {
    const till = openTill();
    const kind = till.add("billing.expense-kind", { name: "Kırtasiye" });
    till.collect(1000);
    const spend = (): string =>
      till.call<{ id: string }>("treasury.expense", {
        amount: tl(200),
        method: "cash",
        kind: kind.id,
      }).id;
    const back = (movement: string) =>
      till.call("treasury.movement.reverse", { movement, reason: "Yanlış" });
    const outOf = (day: string): number =>
      till
        .engine()
        .services.treasury.daySummary({ date: day })
        .rows.reduce((sum, { out }) => sum + out, 0);
    back(spend());
    expect(outOf(DAY)).toBe(0);
    const kept = spend();
    till.closeDay();
    till.later(1);
    back(kept);
    expect(outOf(DAY)).toBe(tl(200));
    expect(
      till
        .call<{ rows: Values[] }>("treasury.movements", {
          from: addDays(DAY, 1),
          to: addDays(DAY, 1),
        })
        .rows.map(({ amount }) => amount)
    ).toEqual([tl(200)]);
  });

  it("knows what was spent and moved", () => {
    const till = openTill();
    const kind = till.add("billing.expense-kind", { name: "Kırtasiye" });
    till.change("billing.expense-kind", kind, { active: false });
    till.change(
      "billing.expense-kind",
      till.get("billing.expense-kind", kind.id),
      {
        active: true,
        name: "Kırtasiye ve sarf",
      }
    );
    till.add("billing.expense-kind", { name: "Eski tür", active: false });
    expect(
      till
        .list("billing.expense-kind", { filters: { active: true } })
        .rows.map(({ name }) => name)
    ).toEqual(["Diğer", "Fatura", "Kira", "Kırtasiye ve sarf", "Malzeme"]);
    expect(
      till.refusal(
        "billing.expense-kind:remove",
        versionOf(till.get("billing.expense-kind", kind.id))
      )
    ).toBe("Masraf türü silinmez; kullanımdan kaldırın.");
    till.collect(1000);
    const spend = (more: Values = {}) =>
      till.call<{ id: string }>("treasury.expense", {
        amount: tl(200),
        method: "cash",
        kind: kind.id,
        description: "Kâğıt",
        ...more,
      }).id;
    spend({ paidTo: "Merkez Kırtasiye" });
    const wrong = spend();
    till.call("treasury.movement.reverse", {
      movement: wrong,
      reason: "İki kez yazıldı",
    });
    till.call("treasury.transfer", { from: "cash", amount: tl(300) });
    till.call("treasury.transfer", { from: "wire_transfer", amount: tl(100) });
    const accounts =
      till.call<{ id: string; kind: string; balance: number }[]>(
        "treasury.accounts"
      );
    const cash = accounts.find(({ kind: is }) => is === "cash");
    expect(cash?.balance).toBe(tl(600));
    const { rows, total } = till.call<{
      rows: (Values & { id: string })[];
      total: number;
    }>("treasury.movements", { account: cash?.id, from: DAY, to: DAY });
    expect(total).toBe(6);
    const collected = rows.find(({ isCollection }) => isCollection === true);
    expect(
      till.refusal("treasury.movement.reverse", {
        movement: collected?.id,
        reason: "Yanlış",
      })
    ).toBe("Bu hareket kendi kaydından geri alınır.");
    expect(till.call<{ total: number }>("treasury.movements", {}).total).toBe(
      8
    );
  });
});

describe("what is taken and given back beside the work", () => {
  type State = { balance: number; payNow: number };
  type Line = { label: string; debit: number; credit: number };
  const openCredit = () => {
    const till = openTill();
    return {
      ...till,
      state: () =>
        till.call<State>("party.account.state", { account: till.account }),
      lines: () =>
        till.call<{ rows: Line[] }>("party.account.statement", {
          account: till.account,
        }).rows,
    };
  };

  it("asks for today's work, not for the instalments of later months", () => {
    const { ayse, call, collect, openOf, owe, state } = openCredit();
    const old = owe(3000);
    call("billing.plan.create", {
      client: ayse.id,
      charges: [old],
      count: 3,
      firstDue: addDays(DAY, 30),
    });
    // Nothing is due yet: the next instalment is what may be paid.
    expect(state()).toMatchObject({ balance: tl(3000), payNow: tl(1000) });
    const today = owe(800);
    expect(state()).toMatchObject({ balance: tl(3800), payNow: tl(800) });
    collect(800);
    expect(openOf(today)).toBe(0);
    expect(state().balance).toBe(tl(3000));
  });

  it("asks before more than what is owed is taken, and takes it when told yes", () => {
    const { account, answer, collect, owe, state } = openCredit();
    owe(1000);
    const refused = answer("billing.collect", {
      account,
      amount: tl(1500),
      method: "cash",
    }) as unknown as { details: { accept: string } };
    expect(refused).toMatchObject({
      ok: false,
      details: { accept: "over_debt" },
    });
    expect(state().balance).toBe(tl(1000));
    collect(1500, { accept: [refused.details.accept] });
    expect(state().balance).toBe(-tl(500));
  });

  it("gives back what stands on the account, and takes that back too", () => {
    const { account, answer, call, collect, owe, payment, state } =
      openCredit();
    owe(1000);
    const taken = collect(1500, { accept: ["over_debt"] });
    expect(
      answer("billing.credit.refund", { account, amount: tl(600) })
    ).toMatchObject({ ok: false });
    const { payments } = call<{ payments: string[] }>("billing.credit.refund", {
      account,
      amount: tl(500),
    });
    expect(state().balance).toBe(0);
    expect(payment(taken.id)).toMatchObject({
      refundable: tl(1000),
      canTakeBack: false,
    });
    const [back = ""] = payments;
    expect(payment(back)).toMatchObject({ kind: "refund", canTakeBack: true });
    call("billing.collect.reverse", { payment: back, reason: "Yanlış" });
    expect(state().balance).toBe(-tl(500));
    expect(payment(taken.id)).toMatchObject({
      refundable: tl(1500),
      canTakeBack: true,
    });
  });

  it("takes a part given back of a receipt back: its debt is paid again", () => {
    const { call, collect, openOf, owe, state } = openCredit();
    const exam = owe(1000);
    const taken = collect(1000);
    const { id } = call<Taken>("billing.refund", {
      payment: taken.id,
      amount: tl(400),
      method: "cash",
      reason: "Fazla alınmış",
    });
    expect(openOf(exam)).toBe(tl(400));
    call("billing.collect.reverse", { payment: id, reason: "Yanlış" });
    expect(openOf(exam)).toBe(0);
    expect(state().balance).toBe(0);
  });

  it("leaves what was taken back on the account's page", () => {
    const { call, collect, lines, owe } = openCredit();
    owe(1000);
    const { id } = collect(1000);
    call("billing.collect.reverse", { payment: id, reason: "Yanlış" });
    expect(lines().map(({ debit, credit }) => [debit, credit])).toEqual([
      [tl(1000), 0],
      [0, tl(1000)],
      [tl(1000), 0],
    ]);
  });
});
