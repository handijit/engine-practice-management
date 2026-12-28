// What the screens said wrongly, or did not say, to somebody new to the program.
import { describe, expect, it } from "vitest";

import { DAY, openPractice, tl } from "../support/practice";
import type { Row, Values } from "../support/practice";

const refusalOf = (
  { answer }: Pick<ReturnType<typeof openPractice>, "answer">,
  channel: string,
  input: Values
) =>
  answer(channel, input) as unknown as {
    readonly ok: boolean;
    readonly message: string;
    readonly details?: { readonly accept?: string };
  };

const openClinic = () => {
  const clinic = openPractice();
  const doctor = clinic.employee("Dr. Elif Kaya");
  const exam = clinic.add("services.service", {
    name: "Muayene",
    sale_price: 10_000_000,
    duration: 30,
  });
  const ayse = clinic.client("Ayşe Demir", { birth_date: "1990-01-01" });
  const visit = (quantity = 1): string => {
    const id = clinic.call<{ ids: string[] }>("encounters.open", {
      client: ayse.id,
      staff: doctor.id,
      kind: "Görüşme",
    }).ids[0] as string;
    clinic.call("encounters.close", {
      encounter: id,
      services: [{ service: exam.id, quantity }],
    });
    return id;
  };
  return { ...clinic, ayse, doctor, exam, visit };
};

describe("the debtors of Danışanlar", () => {
  it("are people; what an institution owes is on its own page", () => {
    const clinic = openPractice();
    clinic.client("Ayşe Demir", { opening_balance: tl(100) });
    clinic.client("Zeki Can", { opening_balance: tl(50) });
    clinic.add("party.institution", {
      name: "MEB",
      opening_balance: tl(2200),
    });
    const debtors = (more: Values) =>
      clinic.call<{ total: number; rows: Row[] }>(
        "party.account.debtors",
        more
      );
    expect(debtors({}).total).toBe(3);
    const people = debtors({ institutions: false });
    expect(people.total).toBe(2);
    expect(people.rows.map((row) => row["name"])).toEqual([
      "Ayşe Demir",
      "Zeki Can",
    ]);
    expect(
      debtors({ institutions: false, offset: 1, limit: 1 }).rows
    ).toHaveLength(1);
  });
});

describe("a package given up", () => {
  it("is nobody's to be called for, neither now nor at the next look", () => {
    const clinic = openClinic();
    const { add, ayse, call, exam, visit } = clinic;
    const five = add("services.package", {
      name: "3 muayene",
      service: exam.id,
      sessions: 3,
      sale_price: 24_000_000,
      vat_rate: 1000,
    });
    const { id: sale } = call<{ id: string }>("plans.package.sell", {
      client: ayse.id,
      package: five.id,
    });
    visit(2);
    call("followups.scan");
    const low = () =>
      call<{ rows: { kind: string }[] }>("followups.list", {
        client: ayse.id,
      }).rows.filter(({ kind }) => kind === "entitlement_low");
    expect(low()).toHaveLength(1);
    call("plans.package.cancel", { sale, reason: "Taşınıyor" });
    expect(low()).toEqual([]);
    call("followups.scan");
    expect(low()).toEqual([]);
  });
});

describe("work agreed with instalments", () => {
  it("adds nothing to what its end says is owed", () => {
    const clinic = openClinic();
    const { add, ayse, call, doctor, exam } = clinic;
    const plan = add("plans.plan", {
      client: ayse.id,
      title: "Tedavi planı",
      plan_kind: "treatment",
    });
    const item = add("plans.item", {
      plan: plan.id,
      service: exam.id,
      quantity: 1,
    });
    call("plans.present", { plan: plan.id });
    call("plans.decide", {
      plan: plan.id,
      items: [{ item: item.id, decision: "accepted" }],
    });
    const encounter = call<{ ids: string[] }>("encounters.open", {
      client: ayse.id,
      staff: doctor.id,
      kind: "Görüşme",
    }).ids[0] as string;
    const preview = () =>
      call<{ client: number; lines: { isOwed: boolean }[] }>(
        "encounters.preview",
        {
          encounter,
          services: [{ service: exam.id, quantity: 1, planItem: item.id }],
        }
      );
    expect(preview()).toMatchObject({
      client: tl(1000),
      lines: [{ isOwed: false }],
    });
    call("billing.plan.create", {
      client: ayse.id,
      planItems: [item.id],
      count: 2,
      firstDue: "2027-02-01",
    });
    expect(preview()).toMatchObject({ client: 0, lines: [{ isOwed: true }] });
  });
});

describe("a measurement", () => {
  it("in metres is read in centimetres, and what looks wrong is asked first", () => {
    const clinic = openClinic();
    const { add, ayse, call } = clinic;
    const n = (value: number): number => Math.round(value * 10_000);
    const height = add("forms.measure-type", {
      name: "Boy",
      code: "boy",
      unit: "cm",
      min_value: n(30),
      max_value: n(250),
    });
    const weight = add("forms.measure-type", {
      name: "Kilo",
      code: "kilo",
      unit: "kg",
      min_value: n(1),
      max_value: n(400),
    });
    const given = (type: Row, value: number, on: string, accept = [""]) => ({
      client: ayse.id,
      on,
      items: [{ type: type.id, value: n(value) }],
      accept,
    });
    const save = "forms.measure.save";
    const values = () =>
      call<{ rows: { code: string; value: number; measured_on: string }[] }>(
        "forms.measure.list",
        { client: ayse.id }
      ).rows.map((row) => [row.measured_on, row.code, row.value / 10_000]);

    call(save, given(height, 1.65, "2026-10-01"));
    expect(values()).toEqual([["2026-10-01", "boy", 165]]);

    call(save, given(weight, 72, "2026-10-01"));
    const odd = refusalOf(clinic, save, given(weight, 27, "2026-11-01"));
    expect(odd).toMatchObject({ ok: false, details: { accept: "unusual" } });
    expect(odd.message).toContain("72 kg");
    call(save, given(weight, 70, "2026-11-01"));

    const again = given(weight, 71, "2026-11-01");
    expect(refusalOf(clinic, save, again).details).toEqual({
      accept: "same_day",
    });
    call(save, { ...again, accept: ["same_day"] });
    expect(
      values().filter(([on, code]) => on === "2026-11-01" && code === "kilo")
    ).toEqual([["2026-11-01", "kilo", 71]]);

    expect(
      refusalOf(clinic, save, given(weight, 700, "2026-11-02")).message
    ).toContain("1 ile 400 kg arasında");
  });
});

describe("what was written three years ago", () => {
  it("is in every list and statement before anybody chooses a day", () => {
    const clinic = openClinic();
    const { add, ayse, call, exam, list, visit } = clinic;
    const ministry = add("party.institution", { name: "İl Müdürlüğü" });
    const payer = ministry["account_id"] as string;
    const { accountId: account } = clinic.file(ayse.id);
    visit();
    call("billing.collect", { account, amount: tl(400), method: "cash" });
    add("services.coverage-rule", {
      institution: payer,
      rate: 10_000,
    });
    call("billing.charge.add", {
      client: ayse.id,
      product: exam.id,
      institution: payer,
    });
    clinic.later(3 * 365);

    for (const channel of [
      "encounters.encounter",
      "billing.charge",
      "billing.payment",
    ])
      expect([channel, list(channel).total]).not.toEqual([channel, 0]);
    const statement = (days: Values) =>
      call<{ opening: number; closing: number; rows: unknown[] }>(
        "party.account.statement",
        { account, ...days }
      );
    const whole = statement({});
    expect(whole).toMatchObject({ opening: 0, closing: tl(600) });
    expect(whole.rows).toHaveLength(2);
    // With a first day, what was before it is carried over.
    expect(statement({ from: "2029-12-01" })).toMatchObject({
      opening: tl(600),
      closing: tl(600),
      rows: [],
    });
    expect(
      call("billing.institution.statement", { account: payer })
    ).toMatchObject({ rows: [{ on: DAY }], share: tl(1000) });
    expect(
      call("billing.institution.statement", {
        account: payer,
        from: "2029-12-01",
      })
    ).toMatchObject({ rows: [] });
  });
});

describe("an instalment plan given up", () => {
  it("leaves what was owed on the days between as it was", () => {
    const clinic = openClinic();
    const { ayse, call, exam } = clinic;
    const { id: charge } = call<{ id: string }>("billing.charge.add", {
      client: ayse.id,
      product: exam.id,
    });
    const { accountId: account } = clinic.file(ayse.id);
    const owedOn = (day: string) => {
      const until = call<{ closing: number }>("party.account.statement", {
        account,
        to: day,
      }).closing;
      const { opening } = call<{ opening: number }>("party.account.statement", {
        account,
        from: day,
      });
      return { until, opening };
    };
    clinic.later(5);
    const { id: plan } = call<{ id: string }>("billing.plan.create", {
      client: ayse.id,
      charges: [charge],
      downPayment: 0,
      count: 2,
      firstDue: "2027-02-01",
    });
    clinic.later(10);
    const between = owedOn("2026-12-30");
    expect(between).toEqual({ until: tl(1000), opening: tl(1000) });
    call("billing.plan.cancel", { plan, reason: "Vazgeçti" });
    expect(owedOn("2026-12-30")).toEqual(between);
    clinic.later(5);
    expect(owedOn("2027-01-08")).toEqual(between);
  });
});
