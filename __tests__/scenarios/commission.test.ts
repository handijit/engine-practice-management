import { StatementSync } from "node:sqlite";

import { describe, expect, it, vi } from "vitest";

import { openPractice, tl } from "../support/practice";
import type { Row, Values } from "../support/practice";

type Entry = {
  readonly staffId: string;
  readonly baseAmount: number;
  readonly payableAmount: number;
  readonly sources: readonly { readonly reference: string }[];
};
type Period = Row & { readonly status: string };
type Month = { readonly period: Period | null; readonly entries: Entry[] };

/** The months of a clinic whose first day of work is 22 December 2026. */
const DECEMBER = { startsOn: "2026-12-01", endsOn: "2026-12-31" };
const JANUARY = { startsOn: "2027-01-01", endsOn: "2027-01-31" };
const FEBRUARY = { startsOn: "2027-02-01", endsOn: "2027-02-28" };

/** A clinic with a doctor who earns by one rule. */
const openPayroll = (rule: Values) => {
  const practice = openPractice();
  const { add, answer, call, client, employee } = practice;
  const elif = employee("Dr. Elif Kaya");
  const service = (name: string): Row =>
    add("services.service", {
      name,
      sale_price: 10_000_000,
      vat_rate: 1000,
      duration: 30,
    });
  const exam = service("Muayene");
  const ayse = client("Ayşe Demir");
  const account = practice.file(ayse.id).accountId;
  add("commission.rule", {
    name: "Hekim payı",
    employee: elif.id,
    ...(rule["method"] === "per_session" ? {} : { rate: 3000 }),
    ...rule,
  });
  const month = (days: typeof DECEMBER): Month =>
    call<Month>("commission.month", {
      month: days.startsOn.slice(0, 7),
    });
  const compute = (days: typeof DECEMBER): Entry[] => {
    const { period } = month(days);
    call(
      "commission.period.compute",
      period === null ? days : { id: period.id, version: period.version }
    );
    return month(days).entries;
  };
  const approve = (days: typeof DECEMBER): Period => {
    const { id, version } = month(days).period as Period;
    return call<Period>("commission.period.approve", { id, version });
  };
  return {
    ...practice,
    approve,
    ayse,
    compute,
    elif,
    exam,
    month,
    service,
    /** What each month says the doctor earned, in lira. */
    pay: (days: typeof DECEMBER): number =>
      compute(days).reduce((sum, row) => sum + row.payableAmount, 0) / 100,
    owe: (lira: number, of: Row = exam): string =>
      call<{ id: string }>("billing.charge.add", {
        client: ayse.id,
        product: of.id,
        price: tl(lira),
        staff: elif.id,
      }).id,
    collect: (lira: number): string =>
      call<{ id: string }>("billing.collect", {
        account,
        amount: tl(lira),
        method: "cash",
      }).id,
    account,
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

describe("a share of the work", () => {
  it("asks before it is paid from a till that has not the money, and is paid on a yes", () => {
    const clinic = openPayroll({});
    const { add, answer, call } = clinic;
    clinic.owe(1500);
    clinic.collect(1500);
    clinic.compute(DECEMBER);
    const { id, version } = clinic.approve(DECEMBER);
    call("treasury.expense", {
      amount: tl(1400),
      method: "cash",
      kind: add("billing.expense-kind", { name: "Kira ödemesi" }).id,
    });
    const payment = { id, version, paidOn: "2026-12-22", method: "cash" };
    const asked = answer<{ ok: boolean; details?: { accept?: string } }>(
      "commission.period.pay",
      payment
    );
    expect(asked).toMatchObject({
      ok: false,
      details: { accept: expect.any(String) },
    });
    expect(
      call<Period>("commission.period.pay", {
        ...payment,
        accept: [asked.details?.accept],
      }).status
    ).toBe("paid");
  });

  it("is computed, agreed and paid from the till, once", () => {
    const clinic = openPayroll({});
    clinic.owe(1000);
    clinic.owe(500);
    clinic.collect(1500);
    expect(clinic.compute(DECEMBER)).toMatchObject([
      {
        staffId: clinic.elif.id,
        baseAmount: tl(1500),
        payableAmount: tl(450),
        sources: [{ reference: "Ayşe Demir" }, { reference: "Ayşe Demir" }],
      },
    ]);
    const { id, version } = clinic.approve(DECEMBER);
    expect(
      clinic.refusal("commission.period.compute", { id, version })
    ).toContain("dönemi onaylı");
    const { html } = clinic.call<{ html: string }>("outputs.render", {
      output: "commission-statement",
      record: id,
      params: { staff: clinic.elif.id },
    });
    expect(html).toContain("Hakediş dökümü");
    expect(html).toContain("Muayene");
    expect(html).not.toContain("Prim");
    expect(
      clinic.call<Period>("commission.period.pay", {
        id,
        version,
        paidOn: "2026-12-22",
        method: "cash",
      }).status
    ).toBe("paid");
    const { rows } = clinic.call<{ rows: Row[] }>("treasury.movements", {});
    const paid = rows.filter(({ kind }) => kind === "expense");
    expect(paid).toMatchObject([
      {
        kind: "expense",
        amount: -tl(450),
        description: expect.stringContaining("Hakediş"),
      },
    ]);
    expect(
      clinic.refusal("treasury.movement.reverse", {
        movement: paid[0]?.id,
        reason: "Yanlış",
      })
    ).toBe("Bu hareket kendi kaydından geri alınır.");
    clinic.later(20);
    expect(clinic.pay(JANUARY)).toBe(0);
    expect(
      clinic.refusal("outputs.render", {
        output: "commission-statement",
        record: (clinic.month(JANUARY).period as Period).id,
      })
    ).toBe("Bu dönemde hakediş yok.");
  });

  it("comes back in the next month, whole or in part, when the work does", () => {
    const clinic = openPayroll({});
    const gone = clinic.owe(1000);
    const cheaper = clinic.owe(500);
    const dearer = clinic.owe(200);
    clinic.compute(DECEMBER);
    clinic.approve(DECEMBER);
    clinic.later(20);
    clinic.call("billing.charge.cancel", { charge: gone, reason: "Yanlış" });
    clinic.call("billing.charge.change", { charge: cheaper, price: tl(300) });
    clinic.call("billing.charge.change", { charge: dearer, price: tl(400) });
    clinic.owe(2000);
    // 600 for the new work and 60 for the dearer one, less 300 and 60.
    expect(clinic.pay(JANUARY)).toBe(300);
    // The month before it is agreed: nothing of it changes.
    expect(clinic.month(DECEMBER).entries[0]?.payableAmount).toBe(tl(510));
  });

  it("is paid by the piece when the rule says so", () => {
    const clinic = openPayroll({ method: "per_session", amount: tl(150) });
    const first = clinic.owe(1000);
    clinic.owe(0);
    expect(clinic.pay(DECEMBER)).toBe(300);
    clinic.approve(DECEMBER);
    clinic.later(20);
    clinic.call("billing.charge.change", { charge: first, price: tl(900) });
    expect(clinic.pay(JANUARY)).toBe(0);
    clinic.call("billing.charge.cancel", { charge: first, reason: "Yanlış" });
    clinic.owe(100);
    clinic.owe(100);
    expect(clinic.pay(JANUARY)).toBe(150);
  });

  it("is of the work that is done, by whoever did it, not of the agreement", () => {
    const clinic = openPayroll({});
    const can = clinic.employee("Dr. Can Er");
    const plan = clinic.add("plans.plan", {
      client: clinic.ayse.id,
      title: "Tedavi",
      plan_kind: "treatment",
      staff: can.id,
    });
    const item = clinic.add("plans.item", {
      plan: plan.id,
      service: clinic.exam.id,
      quantity: 1,
    });
    clinic.call("plans.decide", {
      plan: plan.id,
      items: [{ item: item.id, decision: "accepted" }],
    });
    clinic.call("billing.plan.create", {
      client: clinic.ayse.id,
      planItems: [item.id],
      downPayment: 0,
      count: 2,
      firstDue: "2027-01-22",
    });
    expect(clinic.pay(DECEMBER)).toBe(0);
    clinic.approve(DECEMBER);
    clinic.later(20);
    clinic.call("plans.item.advance", { item: item.id, staff: clinic.elif.id });
    expect(clinic.pay(JANUARY)).toBe(300);
    clinic.call("plans.item.retreat", { item: item.id });
    expect(clinic.pay(JANUARY)).toBe(0);
  });

  it("covers the services the rule names", () => {
    const clinic = openPayroll({});
    const control = clinic.service("Kontrol");
    const [rule] = clinic.list("commission.rule").rows as [Row];
    clinic.change("commission.rule", rule, { services: [control.id] });
    clinic.owe(1000);
    clinic.owe(200, control);
    expect(clinic.pay(DECEMBER)).toBe(60);
  });

  it("needs a rate or an amount", () => {
    const clinic = openPayroll({});
    const values = { name: "Kural", basis: "charged" };
    for (const [more, message] of [
      [{ method: "percent" }, "Bu alanı doldurun."],
      [{ method: "percent", rate: 0 }, "Oranı yazın."],
      [{ method: "per_session" }, "Bu alanı doldurun."],
      [{ method: "per_session", amount: 0 }, "Tutarı yazın."],
      [
        { method: "per_session", amount: 1, basis: "less_cost" },
        "Maliyet yalnız yüzdeyle hesaplanan hakedişten düşülür.",
      ],
    ] as const)
      expect(
        clinic.refusal("commission.rule:save", { ...values, ...more })
      ).toBe(message);
  });
});

describe("a share of what was collected", () => {
  it("is earned as the money comes, and goes back with it", () => {
    const clinic = openPayroll({ basis: "collected" });
    const charge = clinic.owe(1000);
    expect(clinic.pay(DECEMBER)).toBe(0);
    clinic.collect(400);
    expect(clinic.pay(DECEMBER)).toBe(120);
    clinic.approve(DECEMBER);
    clinic.later(20);
    const rest = clinic.collect(600);
    expect(clinic.pay(JANUARY)).toBe(180);
    clinic.approve(JANUARY);
    clinic.later(31);
    clinic.call("billing.collect.reverse", {
      payment: rest,
      reason: "Yanlış tutar",
    });
    clinic.owe(3000);
    clinic.collect(3000);
    const february = { startsOn: "2027-02-01", endsOn: "2027-02-28" };
    // The 600 taken back is paid again by the next money, which closes the oldest debt first.
    expect(clinic.pay(february)).toBe(720);
    expect(clinic.call("billing.charge.open", { charge })).toBeDefined();
  });

  it("goes back with the money of a day that was closed", () => {
    const clinic = openPayroll({ basis: "collected" });
    clinic.owe(1000);
    const paid = clinic.collect(400);
    const { tills } = clinic.call<{
      tills: { summary: { session: { id: string }; expected: number } }[];
    }>("treasury.session.read");
    clinic.call("treasury.session.close", {
      counts: tills.map(({ summary }) => ({
        sessionId: summary.session.id,
        counted: summary.expected,
      })),
    });
    expect(clinic.pay(DECEMBER)).toBe(120);
    clinic.approve(DECEMBER);
    clinic.later(20);
    clinic.call("billing.collect.reverse", { payment: paid, reason: "Yanlış" });
    clinic.owe(3000);
    clinic.collect(3000);
    // The 3.000 pays the 400 again first: what is earned anew is of what was not paid for before.
    expect(clinic.pay(JANUARY)).toBe(780);
  });

  it("does not pay a month twice when the months are computed out of order", () => {
    const clinic = openPayroll({ basis: "collected" });
    clinic.owe(1000);
    clinic.collect(400);
    clinic.later(20);
    clinic.collect(100);
    expect(clinic.pay(JANUARY)).toBe(30);
    clinic.approve(JANUARY);
    expect(clinic.pay(DECEMBER)).toBe(120);
  });

  it("follows the instalments of a payment plan", () => {
    const clinic = openPayroll({ basis: "collected" });
    const charge = clinic.owe(4000);
    clinic.call("billing.plan.create", {
      client: clinic.ayse.id,
      charges: [charge],
      downPayment: tl(1000),
      count: 3,
      firstDue: "2027-01-22",
      method: "cash",
    });
    expect(clinic.pay(DECEMBER)).toBe(300);
    clinic.approve(DECEMBER);
    clinic.later(20);
    clinic.collect(1000);
    expect(clinic.pay(JANUARY)).toBe(300);
  });

  it("is paid by the piece once the whole of it is collected", () => {
    const clinic = openPayroll({
      method: "per_session",
      amount: tl(150),
      basis: "collected",
    });
    clinic.owe(1000);
    clinic.collect(400);
    expect(clinic.pay(DECEMBER)).toBe(0);
    clinic.approve(DECEMBER);
    clinic.later(20);
    clinic.collect(600);
    expect(clinic.pay(JANUARY)).toBe(150);
  });
});

describe("a share of what was invoiced", () => {
  it("is earned with the invoice or the paper cut outside", () => {
    const clinic = openPayroll({ basis: "invoiced" });
    const charge = clinic.owe(1000);
    const outside = clinic.owe(500);
    clinic.owe(700);
    expect(clinic.pay(DECEMBER)).toBe(0);
    const draft = clinic.call<Row>("billing.invoice.draft", {
      account: clinic.account,
      charges: [charge],
    });
    expect(clinic.pay(DECEMBER)).toBe(0);
    clinic.call("billing.invoice.issue", {
      invoice: draft.id,
      version: draft.version,
    });
    clinic.call("billing.externalDoc.set", {
      charges: [outside],
      kind: "esmm",
      no: "SMM-1",
      date: "2026-12-22",
    });
    expect(clinic.pay(DECEMBER)).toBe(450);
    clinic.approve(DECEMBER);
    clinic.later(20);
    clinic.call("billing.invoice.return", {
      invoice: draft.id,
      reason: "Yanlış ad",
    });
    expect(clinic.compute(JANUARY)).toMatchObject([
      // Nobody is asked for money: what goes back waits for the next month's work.
      { deductionAmount: -tl(300), payableAmount: 0 },
    ]);
  });

  it("is the same whoever the invoice is made out to", () => {
    const clinic = openPayroll({ basis: "invoiced" });
    clinic.institution("Yıldız Tekstil", { kind: "company" });
    const [firm] = clinic.call<{ rows: { id: string }[] }>(
      "billing.invoice.recipients",
      { search: "Yıldız" }
    ).rows;
    const draft = clinic.call<Row>("billing.invoice.draft", {
      account: clinic.account,
      charges: [clinic.owe(1000)],
      recipient: firm?.id,
    });
    clinic.call("billing.invoice.issue", {
      invoice: draft.id,
      version: draft.version,
    });
    expect(clinic.pay(DECEMBER)).toBe(300);
  });

  it("is not earned with a cancelled one, and comes back when its month is agreed", () => {
    const clinic = openPayroll({ basis: "invoiced" });
    const invoice = (charge: string): string => {
      const draft = clinic.call<Row>("billing.invoice.draft", {
        account: clinic.account,
        charges: [charge],
      });
      clinic.call("billing.invoice.issue", {
        invoice: draft.id,
        version: draft.version,
      });
      return draft.id;
    };
    const cancel = (id: string) =>
      clinic.call("billing.invoice.cancel", { invoice: id, reason: "Yanlış" });
    const [first, second] = [clinic.owe(1000), clinic.owe(2000)];
    cancel(invoice(first));
    expect(clinic.pay(DECEMBER)).toBe(0);
    invoice(first);
    const wrong = invoice(second);
    expect(clinic.pay(DECEMBER)).toBe(900);
    clinic.approve(DECEMBER);
    clinic.later(20);
    cancel(wrong);
    expect(clinic.compute(JANUARY)).toMatchObject([
      { deductionAmount: -tl(600), payableAmount: 0 },
    ]);
  });
});

describe("a session its package paid", () => {
  it("earns its part of the package's price", () => {
    const clinic = openPayroll({});
    const card = clinic.add("services.package", {
      name: "10 seans",
      service: clinic.exam.id,
      sessions: 10,
      sale_price: 90_000_000,
      vat_rate: 1000,
    });
    clinic.call("plans.package.sell", {
      client: clinic.ayse.id,
      package: card.id,
      price: tl(9000),
    });
    const [encounter] = clinic.call<{ ids: string[] }>("encounters.open", {
      client: clinic.ayse.id,
      staff: clinic.elif.id,
      kind: "Seans",
    }).ids as [string];
    clinic.call("encounters.close", {
      encounter,
      services: [{ service: clinic.exam.id, quantity: 1 }],
    });
    const [entry] = clinic.compute(DECEMBER) as [Entry];
    expect(entry).toMatchObject({
      baseAmount: tl(900),
      payableAmount: tl(270),
      sources: [{ reference: "Ayşe Demir" }],
    });
    clinic.approve(DECEMBER);
    clinic.call("encounters.reopen", { encounter, reason: "Yanlış hizmet" });
    clinic.later(20);
    expect(clinic.compute(JANUARY)).toMatchObject([
      { deductionAmount: -tl(270), payableAmount: 0 },
    ]);
  });
});

describe("a work that turns out to be somebody else's", () => {
  /** The desk names one doctor; the next month another one sees them. */
  const open = (rule: Values = {}) => {
    const clinic = openPayroll(rule);
    const { add, call, elif } = clinic;
    const can = clinic.employee("Dr. Can Er");
    add("commission.rule", {
      name: "Diğer hekim",
      employee: can.id,
      ...(rule["method"] === "per_session" ? {} : { rate: 5000 }),
      ...rule,
    });
    const visit = call<{ id: string }>("reception.admit", {
      client: clinic.ayse.id,
      staff: elif.id,
      services: [{ service: clinic.exam.id }],
    }).id;
    return {
      ...clinic,
      seenByOther: () => {
        const [encounter] = call<{ ids: string[] }>("encounters.open", {
          client: clinic.ayse.id,
          reception: visit,
          staff: can.id,
          kind: "Muayene",
        }).ids;
        call("encounters.close", {
          encounter,
          services: [{ service: clinic.exam.id }],
        });
      },
      /** What a month says each earned, in lira. */
      shares: (days: typeof DECEMBER) =>
        Object.fromEntries(
          clinic
            .compute(days)
            .map(({ staffId, payableAmount }) => [
              staffId === can.id ? "Can" : "Elif",
              payableAmount / 100,
            ])
        ),
    };
  };

  it("leaves an agreed month, and gives and takes in the month it is said", () => {
    const clinic = open();
    expect(clinic.shares(DECEMBER)).toEqual({ Elif: 300 });
    clinic.approve(DECEMBER);
    const agreed = clinic.month(DECEMBER).entries;
    clinic.later(14);
    clinic.seenByOther();
    clinic.owe(2000);
    // Of 600 lira what December paid too much is kept back.
    expect(clinic.shares(JANUARY)).toEqual({ Can: 500, Elif: 300 });
    clinic.approve(JANUARY);
    expect(clinic.month(DECEMBER).entries).toEqual(agreed);
    expect(clinic.shares(FEBRUARY)).toEqual({});
  });

  it("says each month as it was, though none was agreed yet", () => {
    const clinic = open();
    clinic.later(14);
    clinic.seenByOther();
    expect(clinic.shares(DECEMBER)).toEqual({ Elif: 300 });
    clinic.approve(DECEMBER);
    expect(clinic.shares(JANUARY)).toEqual({ Can: 500, Elif: 0 });
  });

  it("pays nobody twice when the later month is agreed first", () => {
    const clinic = open();
    clinic.later(14);
    clinic.seenByOther();
    expect(clinic.shares(JANUARY)).toEqual({ Can: 500 });
    clinic.approve(JANUARY);
    expect(clinic.shares(DECEMBER)).toEqual({});
  });

  it("is only the last one's when that is said on the same day", () => {
    const clinic = open();
    clinic.seenByOther();
    expect(clinic.shares(DECEMBER)).toEqual({ Can: 500 });
  });

  it("goes over whole where a session is paid by the piece", () => {
    const clinic = open({ method: "per_session", amount: tl(200) });
    expect(clinic.shares(DECEMBER)).toEqual({ Elif: 200 });
    clinic.approve(DECEMBER);
    clinic.later(14);
    clinic.seenByOther();
    clinic.owe(1000);
    clinic.owe(1000);
    expect(clinic.shares(JANUARY)).toEqual({ Can: 200, Elif: 200 });
  });
});

describe("a session of a package", () => {
  it("is of the month it is closed in, though it was held in one agreed since", () => {
    const clinic = openPayroll({ method: "per_session", amount: tl(200) });
    const { add, call } = clinic;
    const pack = add("services.package", {
      name: "Muayene paketi",
      service: clinic.exam.id,
      sessions: 3,
      sale_price: 20_000_000,
      vat_rate: 1000,
      valid_days: 60,
    });
    call("plans.package.sell", { client: clinic.ayse.id, package: pack.id });
    const open = (more: Values = {}) =>
      call<{ ids: string[] }>("encounters.open", {
        client: clinic.ayse.id,
        staff: clinic.elif.id,
        kind: "Muayene",
        ...more,
      }).ids[0];
    const close = (encounter: string | undefined) =>
      call("encounters.close", {
        encounter,
        services: [{ service: clinic.exam.id }],
      });
    const late = open();
    close(open());
    expect(clinic.pay(DECEMBER)).toBe(200);
    clinic.approve(DECEMBER);
    clinic.later(14);
    close(late);
    expect(clinic.pay(JANUARY)).toBe(200);
  });
});

describe("a month of a file of many years", () => {
  it("is found by its days, never by reading the whole file", () => {
    const clinic = openPayroll({ basis: "less_cost" });
    clinic.owe(1000);
    const { raw } = clinic.engine().db;
    const asked = new Set<string>();
    // What a statement asks is read off it as it runs.
    const statement = StatementSync.prototype as unknown as Record<
      "all" | "get",
      (this: StatementSync, ...values: unknown[]) => unknown
    >;
    for (const name of ["all", "get"] as const) {
      const real = statement[name];
      vi.spyOn(statement, name).mockImplementation(function (
        this: StatementSync,
        ...values
      ) {
        asked.add(this.sourceSQL);
        return real.apply(this, values);
      });
    }
    for (const basis of ["charged", "less_cost", "collected", "invoiced"]) {
      raw.prepare("UPDATE commission_rule SET basis = ?").run(basis);
      clinic.month(DECEMBER);
      clinic.compute(DECEMBER);
    }
    vi.restoreAllMocks();
    const plans = [...asked]
      .filter((sql) =>
        /practice_charge|commission_line|entitlement_movement|party_allocation|commercialdocument_line/u.test(
          sql
        )
      )
      .map((sql) => ({
        sql,
        scans: (
          raw.prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as { detail: string }[]
        )
          .map(({ detail }) => detail)
          // A kind alone, or every day until one, is the whole file too; `t`, `touched` and `asked` are the
          // month's own works, already found.
          .filter((detail) =>
            /^SCAN (?!t$|touched$|asked )|\((?:\w*type=\?|charged_on<\?)\)/u.test(
              detail
            )
          ),
      }));
    expect(plans.some(({ sql }) => sql.includes("touched (id)"))).toBe(true);
    expect(plans.some(({ sql }) => sql.includes("touched (source)"))).toBe(
      true
    );
    expect(plans.some(({ sql }) => sql.includes("practice_lab_order"))).toBe(
      true
    );
    expect(plans.filter(({ scans }) => scans.length > 0)).toEqual([]);
  });
});
