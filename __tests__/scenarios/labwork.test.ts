import { definePracticeProgram } from "@handijitcom/engine-practice-management";
import { describe, expect, it } from "vitest";

import { DAY, openPractice, tl } from "../support/practice";
import type { Row, Values } from "../support/practice";

/** A dental clinic: an accepted crown of 5.000 lira, its fitting, and a laboratory. */
const openLab = () => {
  const practice = openPractice({
    program: definePracticeProgram({
      id: "dental",
      name: "Dental",
      glyph: "program-frame",
      terms: { planArea: "Diş no" },
      lists: { labWorkTypes: ["Zirkonyum kron"], labShades: ["A1", "A2"] },
    }),
  });
  const { add, answer, call, client, employee, institution, list } = practice;
  const doctor = employee("Dr. Elif Kaya");
  const crown = add("services.service", {
    name: "Kron",
    sale_price: 50_000_000,
    vat_rate: 1000,
    duration: 30,
  });
  const ayse = client("Ayşe Demir");
  const laboratory = institution("Ege Diş Laboratuvarı", {
    kind: "laboratory",
  });
  const plan = add("plans.plan", {
    client: ayse.id,
    title: "Tedavi",
    plan_kind: "treatment",
    staff: doctor.id,
  });
  const item = add("plans.item", {
    plan: plan.id,
    service: crown.id,
    quantity: 1,
    area: "16",
  });
  call("plans.present", { plan: plan.id });
  call("plans.decide", {
    plan: plan.id,
    items: [{ item: item.id, decision: "accepted" }],
  });
  return {
    ...practice,
    ayse,
    crown,
    doctor,
    item,
    laboratory,
    book: (startsAt: string, more: Values = {}): string =>
      call<{ id: string }>("calendar.book", {
        client: ayse.id,
        service: crown.id,
        staff: doctor.id,
        startsAt,
        ...more,
      }).id,
    send: (more: Values = {}): string =>
      call<{ id: string }>("labwork.send", {
        client: ayse.id,
        laboratory: laboratory.id,
        workType: "Zirkonyum kron",
        shade: "A2",
        planItem: item.id,
        expectedOn: "2026-12-28",
        ...more,
      }).id,
    /** What we owe the laboratory, in kuruş. */
    owed: (): number =>
      0 -
      call<{ balance: number }>("party.account.state", {
        account: laboratory.id,
      }).balance,
    orders: (filters: Values = {}): Row[] =>
      list("labwork.order", { filters }).rows,
    refusal: (channel: string, input: unknown): string => {
      const given = answer<{
        ok: boolean;
        code: string;
        message: string;
        fields: { message: string }[];
      }>(channel, input);
      expect(given.ok).toBe(false);
      return `${given.code}: ${given.fields[0]?.message ?? given.message}`;
    },
  };
};

describe("S05: a laboratory's work and the doctor's share", () => {
  it("holds the fitting, is owed when it is back, and comes off the share", () => {
    const clinic = openLab();
    const { call } = clinic;
    clinic.add("commission.rule", {
      name: "Hekim payı",
      employee: clinic.doctor.id,
      rate: 3000,
      basis: "less_cost",
    });
    const trial = clinic.book("2026-12-29T10:00");
    call("calendar.confirm", { appointment: trial });
    const order = clinic.send({ trial });
    // The promise given before is taken back with it.
    expect(clinic.get("calendar.appointment", trial)["status"]).not.toBe(
      "confirmed"
    );
    expect(
      clinic.refusal("calendar.confirm", { appointment: trial })
    ).toContain("BLOCKED");
    clinic.later(6);
    call("labwork.return", { order, cost: tl(1500) });
    call("calendar.confirm", { appointment: trial });
    expect(clinic.owed()).toBe(tl(1500));
    call("plans.item.advance", { item: clinic.item.id });
    const { period } = call<{ period: Row | null }>("commission.month", {
      month: "2026-12",
    });
    expect(period).toBeNull();
    call("commission.period.compute", {
      startsOn: "2026-12-01",
      endsOn: "2026-12-31",
    });
    const month = call<{
      period: Row;
      entries: { payableAmount: number }[];
    }>("commission.month", { month: "2026-12" });
    expect(month.entries.map((entry) => entry.payableAmount)).toEqual([
      tl(1050),
    ]);
    const { id, version } = month.period;
    const approved = call<Row>("commission.period.approve", { id, version });
    expect(
      clinic.refusal("commission.period.compute", {
        id,
        version: approved.version,
      })
    ).toContain("onaylı");
  });
});

describe("a laboratory's work", () => {
  it("is late after its day, and is put right, corrected and cancelled", () => {
    const clinic = openLab();
    const { call } = clinic;
    const order = clinic.send();
    clinic.later(8);
    expect(clinic.orders({ late: true })).toMatchObject([
      {
        id: order,
        work_type: "Zirkonyum kron",
        plan_item: "Kron",
        late_days: 2,
        is_late: true,
        lab_status: "sent",
      },
    ]);
    expect(clinic.orders({ late: false })).toEqual([]);
    call("labwork.change", {
      order,
      expectedOn: "2027-01-02",
      workType: "Porselen kron",
      shade: "A1",
      trial: null,
    });
    expect(clinic.orders({ late: true })).toEqual([]);
    expect(
      clinic.refusal("labwork.rework", {
        order,
        expectedOn: "2027-01-03",
        reason: "Renk tutmadı",
      })
    ).toContain("dönmüş");
    call("labwork.return", { order, cost: tl(1500) });
    // Written wrong, the cost is written again.
    call("labwork.return", { order, cost: tl(1200) });
    call("labwork.return", { order, cost: tl(1200) });
    expect(clinic.owed()).toBe(tl(1200));
    expect(clinic.refusal("labwork.change", { order, shade: "A3" })).toContain(
      "döndü"
    );
    call("labwork.rework", {
      order,
      expectedOn: "2027-01-05",
      reason: "Renk tutmadı",
    });
    expect(call("labwork.open", { order })).toMatchObject({
      status: "rework",
      returnedOn: null,
      cost: tl(1200),
    });
    call("labwork.return", { order, cost: 0 });
    expect(clinic.owed()).toBe(0);
    call("labwork.return", { order, cost: tl(900) });
    const statement = call<{ html: string }>("outputs.render", {
      output: "account-statement",
      record: clinic.laboratory.id,
    });
    expect(statement.html).toContain("Porselen kron");
    call("labwork.cancel", { order, reason: "Vazgeçildi" });
    expect(clinic.owed()).toBe(0);
    for (const [channel, more] of [
      ["labwork.cancel", { reason: "Yine" }],
      ["labwork.return", { cost: 1 }],
      ["labwork.change", { shade: "A1" }],
    ] as const)
      expect(clinic.refusal(channel, { order, ...more })).toContain("iptal");
    const spare = clinic.send({
      planItem: null,
      expectedOn: "2027-01-10",
    });
    call("labwork.cancel", { order: spare, reason: "Yanlış yazıldı" });
    expect(
      clinic.answer<{ ok: boolean }>("labwork.order:remove", {
        id: order,
        version: 1,
      }).ok
    ).toBe(false);
  });

  it("is sent with days, a file, an item and a fitting that belong together", () => {
    const clinic = openLab();
    const { ayse, refusal } = clinic;
    const other = clinic.client("Bora Can");
    const base = {
      client: ayse.id,
      laboratory: clinic.laboratory.id,
      workType: "Kron",
      expectedOn: "2026-12-28",
    };
    expect(
      refusal("labwork.send", { ...base, expectedOn: "2026-12-01" })
    ).toMatch(/gönderimden önce/);
    expect(refusal("labwork.send", { ...base, laboratory: ayse.id })).toMatch(
      /Laboratuvar bulunamadı/
    );
    expect(
      refusal("labwork.send", {
        ...base,
        client: other.id,
        planItem: clinic.item.id,
      })
    ).toMatch(/aynı dosyanın/);
    const trial = clinic.book("2026-12-29T10:00");
    expect(
      refusal("labwork.send", { ...base, client: other.id, trial })
    ).toMatch(/aynı dosyanın/);
    clinic.call("calendar.cancel", {
      appointment: trial,
      reason: "Gelemiyor",
      by: "client",
    });
    expect(refusal("labwork.send", { ...base, trial })).toMatch(/gelecek/);
    expect(refusal("labwork.open", { order: ayse.id })).toMatch(/bulunamadı/);
    const order = clinic.send({ sentOn: DAY });
    expect(
      refusal("labwork.return", { order, cost: 0, on: "2026-12-01" })
    ).toMatch(/gönderimden bugüne/);
    const next = clinic.book("2026-12-30T10:00");
    clinic.call("labwork.change", { order, trial: next });
    clinic.call("labwork.change", { order, trial: next });
    expect(refusal("calendar.confirm", { appointment: next })).toContain(
      "BLOCKED"
    );
  });

  it("goes with a paper that names the work and not the person", () => {
    const clinic = openLab();
    const order = clinic.send();
    const { html } = clinic.call<{ html: string }>("outputs.render", {
      output: "lab-form",
      record: order,
    });
    expect(html).toContain("Zirkonyum kron");
    expect(html).toContain("DİŞ NO");
    expect(html).toContain("16");
    expect(html).toContain("Dr. Elif Kaya");
    expect(html).not.toContain("Ayşe");
    const bare = clinic.send({ planItem: null, workType: "Gece plağı" });
    expect(
      clinic.call<{ html: string }>("outputs.render", {
        output: "lab-form",
        record: bare,
      }).html
    ).toContain("Gece plağı");
    expect(clinic.call("labwork.words", {})).toEqual({
      workTypes: ["Gece plağı", "Zirkonyum kron"],
      shades: ["A2", "A1"],
    });
    expect(
      JSON.stringify(clinic.call("party.timeline", { client: clinic.ayse.id }))
    ).toContain("Gece plağı");
    expect(
      clinic.refusal("party.client:remove", {
        id: clinic.ayse.id,
        version: clinic.get("party.client", clinic.ayse.id).version,
      })
    ).toBeTruthy();
  });
});
