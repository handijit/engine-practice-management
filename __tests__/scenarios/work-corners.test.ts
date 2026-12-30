import { describe, expect, it } from "vitest";

import { DAY, openPractice, tl, versionOf } from "../support/practice";
import type { Row, Values } from "../support/practice";

const TOMORROW = "2026-12-23";
const at = (time: string, day = TOMORROW): string => `${day}T${time}`;

/** A clinic with a doctor, a room, an examination and a file. */
const openClinic = () => {
  const practice = openPractice();
  const { add, answer, call, client, employee } = practice;
  const doctor = employee("Dr. Elif Kaya");
  const service = (name: string, more: Values = {}): Row =>
    add("services.service", {
      name,
      sale_price: 10_000_000,
      vat_rate: 1000,
      duration: 30,
      ...more,
    });
  const exam = service("Muayene");
  const ayse = client("Ayşe Demir");
  return {
    ...practice,
    ayse,
    doctor,
    exam,
    service,
    book: (more: Values = {}): string =>
      call<{ id: string }>("calendar.book", {
        client: ayse.id,
        service: exam.id,
        staff: doctor.id,
        startsAt: at("10:00"),
        ...more,
      }).id,
    see: (more: Values = {}): string =>
      call<{ ids: string[] }>("encounters.open", {
        client: ayse.id,
        staff: doctor.id,
        kind: "Muayene",
        ...more,
      }).ids[0] as string,
    charge: (lira: number, more: Values = {}): string =>
      call<{ id: string }>("billing.charge.add", {
        client: ayse.id,
        product: exam.id,
        price: tl(lira),
        ...more,
      }).id,
    account: practice.file(ayse.id).accountId,
    plan: (more: Values = {}): Row =>
      add("plans.plan", {
        client: ayse.id,
        title: "Tedavi planı",
        plan_kind: "treatment",
        ...more,
      }),
    print: (output: string, record?: string, params: Values = {}): string =>
      call<{ html: string }>("outputs.render", { output, record, params }).html,
    /** What the program says to a write it does not do. */
    says: (channel: string, input: Values): string => {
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

describe("the calendar", () => {
  it("opens with the service the file had last, else with the usual one", () => {
    const clinic = openClinic();
    const { call, client, service } = clinic;
    const usual = (of: string | null): unknown =>
      call<{ service: unknown }>("calendar.usualService", { client: of })
        .service;
    const veli = client("Veli Can");
    expect(usual(veli.id)).toBeNull();
    const control = service("Kontrol");
    clinic.book();
    clinic.book({ startsAt: at("11:00") });
    clinic.book({ startsAt: at("12:00"), service: control.id });
    expect(usual(clinic.ayse.id)).toEqual({ id: control.id, name: "Kontrol" });
    for (const of of [veli.id, null])
      expect(usual(of)).toMatchObject({ name: "Muayene" });
  });

  it("does not keep a stay longer than a season", () => {
    const clinic = openClinic();
    expect(
      clinic.says("calendar.book", {
        client: clinic.ayse.id,
        service: clinic.exam.id,
        staff: clinic.doctor.id,
        kind: "overnight",
        startsAt: at("10:00"),
        endsAt: "2027-06-01T10:00",
      })
    ).toBe("Bir kayıt en çok 90 gün sürer.");
  });

  it("gives a room without a person, and an hour nobody of it is asked for", () => {
    const clinic = openClinic();
    const { add, call, client } = clinic;
    const room = add("calendar.resource", { name: "Havuz", capacity: 2 });
    const held = clinic.book({ staff: null, resources: [room.id] });
    clinic.book({
      client: client("Veli Can").id,
      staff: null,
      resources: [room.id],
    });
    expect(call("calendar.open", { appointment: held })).toMatchObject({
      holds: [{ name: "Havuz", staff: null }],
    });
    expect(
      call<{ slots: Values[] }>("calendar.slots.suggest", {
        service: clinic.exam.id,
        from: TOMORROW,
        to: TOMORROW,
        client: clinic.ayse.id,
        kinds: ["room"],
        limit: 3,
      }).slots
    ).toHaveLength(3);
    // An hour that came free with nobody of the staff on it.
    expect(
      call("calendar.cancel", {
        appointment: held,
        reason: "Vazgeçti",
        by: "client",
      })
    ).toMatchObject({ waiting: [] });
  });

  it("suggests a group's hours too, and hands a group to the one who stays", () => {
    const clinic = openClinic();
    const { add, call, client, employee } = clinic;
    const group = add("party.group", {
      name: "Çift terapisi",
      members: [clinic.ayse.id, client("Mert Demir").id],
    });
    const session = clinic.book({ client: null, group: group.id });
    expect(
      call<{ slots: Values[] }>("calendar.slots.suggest", {
        service: clinic.exam.id,
        from: TOMORROW,
        to: TOMORROW,
        staff: clinic.doctor.id,
        appointment: session,
      }).slots.length
    ).toBeGreaterThan(0);
    const next = employee("Dr. Can Er");
    call("staff.handover.run", {
      staff: clinic.doctor.id,
      targets: [next.id],
      leftOn: DAY,
    });
    expect(
      call<{ holds: { name: string }[] }>("calendar.open", {
        appointment: session,
      }).holds
    ).toMatchObject([{ name: "Dr. Can Er" }]);
  });

  it("tells what a closed day leaves without an hour, and a person's days away in order", () => {
    const clinic = openClinic();
    const { call } = clinic;
    clinic.book();
    expect(
      call("calendar.closedDays.save", { date: TOMORROW, name: "Eğitim" })
    ).toMatchObject({ appointments: 1 });
    for (const day of ["2027-02-10", "2027-01-10"])
      call("staff.absence.add", {
        staff: clinic.doctor.id,
        from: day,
        to: day,
      });
    expect(
      call<{ rows: { date: string }[] }>("staff.absence.list", {
        staff: clinic.doctor.id,
      }).rows.map(({ date }) => date)
    ).toEqual(["2027-01-10", "2027-02-10"]);
  });

  it("asks nobody who waits for another person or another day", () => {
    const clinic = openClinic();
    const { add, call, client, employee } = clinic;
    const wait = (name: string, more: Values): string =>
      add("calendar.waitlist", {
        client: client(name).id,
        service: clinic.exam.id,
        ...more,
      }).id;
    const free = wait("Ali Ak", {});
    const hers = wait("Banu Ak", { staff: clinic.doctor.id });
    wait("Cem Ak", { staff: employee("Dr. Can Er").id });
    const hour = clinic.book();
    expect(
      call("calendar.cancel", {
        appointment: hour,
        by: "client",
        reason: "Gelemiyor",
      })
    ).toMatchObject({ waiting: [{ id: free }, { id: hers }] });
  });
});

describe("a payment plan", () => {
  it("takes a debt that is open and the file's own", () => {
    const clinic = openClinic();
    const { call, client } = clinic;
    const other = client("Veli Can");
    const terms = {
      client: other.id,
      planItems: [],
      downPayment: 0,
      count: 2,
      firstDue: "2027-01-10",
    };
    const charge = clinic.charge(100);
    expect(
      clinic.says("billing.plan.create", { ...terms, charges: [charge] })
    ).toBe("Ücret başka bir dosyanın.");
    const plan = clinic.plan();
    const item = clinic.add("plans.item", {
      plan: plan.id,
      service: clinic.exam.id,
      quantity: 1,
    });
    expect(
      clinic.says("billing.plan.create", {
        ...terms,
        charges: [],
        planItems: [item.id],
      })
    ).toBe("Kalem başka bir dosyanın.");
    call("billing.charge.cancel", { charge, reason: "Yanlış" });
    expect(
      clinic.says("billing.plan.create", {
        ...terms,
        client: clinic.ayse.id,
        charges: [charge],
      })
    ).toMatch(/borcu yok/u);
  });

  it("splits what is owed and leaves out what costs nothing", () => {
    const clinic = openClinic();
    const plan = clinic.plan();
    const item = (more: Values): string =>
      clinic.add("plans.item", {
        plan: plan.id,
        service: clinic.exam.id,
        quantity: 1,
        ...more,
      }).id;
    const items = [item({}), item({ unit_price: tl(100), discount: tl(100) })];
    clinic.call("plans.present", { plan: plan.id });
    clinic.call("plans.decide", {
      plan: plan.id,
      items: items.map((id) => ({ item: id, decision: "accepted" })),
    });
    const made = clinic.call<{ id: string }>("billing.plan.create", {
      client: clinic.ayse.id,
      charges: [],
      planItems: items,
      downPayment: 0,
      count: 2,
      firstDue: "2027-01-10",
      note: "Aylık",
    });
    expect(
      clinic.call<{ balance: number }>("party.account.state", {
        account: clinic.account,
      }).balance
    ).toBe(tl(1000));
    expect(clinic.call("billing.plan.open", { plan: made.id })).toMatchObject({
      lines: [{ open: tl(500) }, { open: tl(500) }],
    });
  });
});

describe("a plan's own refusals", () => {
  it("names a plan, an item and a package that are not there", () => {
    const clinic = openClinic();
    expect(clinic.says("plans.present", { plan: "yok" })).toBe(
      "Plan bulunamadı."
    );
    expect(clinic.says("plans.item.advance", { item: "yok" })).toBe(
      "Plan kalemi bulunamadı."
    );
    expect(
      clinic.says("plans.package.sell", {
        client: clinic.ayse.id,
        package: "yok",
      })
    ).toBe("Paket bulunamadı.");
  });

  it("keeps a begun item in the next revision as it is", () => {
    const clinic = openClinic();
    const { add, call } = clinic;
    const plan = clinic.plan();
    const item = add("plans.item", {
      plan: plan.id,
      service: clinic.exam.id,
      quantity: 1,
      phase: "1. faz",
      stages: [{ title: "Ölçü" }, { title: "Teslim" }],
    });
    call("plans.present", { plan: plan.id });
    call("plans.decide", {
      plan: plan.id,
      items: [{ item: item.id, decision: "accepted" }],
    });
    call("plans.item.advance", { item: item.id });
    const { id } = call<{ id: string }>("plans.revise", {
      plan: plan.id,
      reason: "Yeni kalem",
    });
    const [moved] = clinic.list("plans.item", { filters: { plan: [id] } }).rows;
    expect(
      clinic.says("plans.item:save", {
        ...versionOf(moved as Row),
        quantity: 2,
      })
    ).toBe("Başlamış ya da yapılmış kalem değiştirilmez.");
    // Both stages back, one after the other.
    call("plans.item.advance", { item: (moved as Row).id });
    for (const status of ["in_progress", "accepted"])
      expect(
        call("plans.item.retreat", { item: (moved as Row).id })
      ).toMatchObject({ status });
  });

  it("holds a tree of goals when its top is moved", () => {
    const clinic = openClinic();
    const { add, change } = clinic;
    const plan = clinic.plan();
    const goal = (text: string, level: string, parent?: Row): Row =>
      add("plans.goal", {
        plan: plan.id,
        text,
        level,
        ...(parent === undefined ? {} : { parent: parent.id }),
      });
    const long = goal("Yürümek", "long");
    const short = goal("Ayakta durmak", "short");
    goal("10 saniye", "target", short);
    expect(change("plans.goal", short, { parent: long.id })).toMatchObject({
      parent: long.id,
    });
    expect(clinic.print("plan", plan.id)).toContain("Ayakta durmak");
  });
});

describe("the till", () => {
  it("writes neither a day to come nor a payment that is not one", () => {
    const clinic = openClinic();
    const { call } = clinic;
    const { id } = call<{ id: string }>("billing.collect", {
      account: clinic.account,
      amount: tl(50),
      method: "cash",
      accept: ["over_debt"],
    });
    expect(
      clinic.says("treasury.transfer", {
        from: "cash",
        amount: tl(10),
        on: TOMORROW,
      })
    ).toBe("İleri bir gün seçilmez.");
    expect(
      clinic.says("treasury.pay.reverse", { payment: id, reason: "Yanlış" })
    ).toBe("Bu bir ödeme değil.");
    const cash = { from: "cash", amount: tl(60), note: "Bankaya" };
    // More than the till has written in it: it is asked, not refused.
    expect(clinic.says("treasury.transfer", cash)).toContain(
      "Yine de kaydedilsin mi?"
    );
    expect(
      call<{ movements: string[] }>("treasury.transfer", {
        ...cash,
        accept: ["insufficient_balance"],
      }).movements
    ).toHaveLength(2);
  });

  it("keeps a file's own debt when a refund leaves only a part of its receipt", () => {
    const clinic = openClinic();
    const { call } = clinic;
    const first = clinic.charge(100);
    const second = clinic.charge(100);
    const { id } = call<{ id: string }>("billing.collect", {
      account: clinic.account,
      amount: tl(200),
      method: "cash",
    });
    call("billing.refund", {
      payment: id,
      amount: tl(100),
      method: "cash",
      reason: "Fazla alındı",
    });
    const open = (charge: string): number =>
      call<{ debts: { open: number }[] }>("billing.charge.open", { charge })
        .debts[0]?.open ?? 0;
    expect([open(first), open(second)]).toEqual([0, tl(100)]);
    expect(
      JSON.stringify(call("party.timeline", { client: clinic.ayse.id }))
    ).toContain("Tahsilat");
  });
});

describe("the desk", () => {
  it("does not take a group's appointment, and asks an encounter what it owes", () => {
    const clinic = openClinic();
    const { add, call, client } = clinic;
    const group = add("party.group", {
      name: "Aile",
      members: [clinic.ayse.id, client("Mert Demir").id],
    });
    const session = clinic.book({
      client: null,
      group: group.id,
      startsAt: at("15:00", DAY),
    });
    expect(clinic.says("reception.admit", { appointment: session })).toMatch(
      /Grup randevusu/u
    );
    const visit = call<{ id: string }>("reception.admit", {
      client: clinic.ayse.id,
      services: [{ service: clinic.exam.id }],
    });
    expect(clinic.print("queue-slip", visit.id)).toContain("1");
    const encounter = clinic.see({ reception: visit.id });
    call("encounters.close", {
      encounter,
      services: [{ service: clinic.exam.id, quantity: 1 }],
    });
    expect(
      JSON.stringify(call("billing.encounter.debt", { encounter }))
    ).toContain(String(tl(1000)));
  });
});

describe("a charge", () => {
  it("names the papers it stands on, and falls due by the practice's rule", () => {
    const clinic = openClinic();
    const { call } = clinic;
    call("core.settings.save", { key: "billing.dueDays", value: 15 });
    const charge = clinic.charge(100, { staff: clinic.doctor.id });
    const { id } = call<{ id: string }>("billing.invoice.draft", {
      account: clinic.account,
      charges: [charge],
    });
    expect(call("billing.charge.open", { charge })).toMatchObject({
      debts: [{ dueOn: "2027-01-06" }],
      invoices: [{ id }],
      staffName: "Dr. Elif Kaya",
    });
  });
});

describe("what a merge moves", () => {
  it("is not held by an encounter that is locked", () => {
    const clinic = openClinic();
    const { call, client, later } = clinic;
    const other = client("Ayşe Demir");
    const fever = clinic.add("forms.measure-type", {
      code: "ates",
      name: "Ateş",
      unit: "°C",
    });
    const encounter = clinic.see({ client: other.id });
    call("encounters.save", {
      encounter,
      version: 1,
      diagnoses: [{ text: "Farenjit" }],
      medications: [{ name: "Parasetamol" }],
      measurements: [{ type: fever.id, value: 385_000 }],
    });
    call("encounters.close", { encounter, services: [] });
    later(3);
    call("party.duplicates.merge", {
      keep: clinic.ayse.id,
      merge: other.id,
      version: clinic.get("party.client", other.id).version,
    });
    expect(call("encounters.get", { encounter })).toMatchObject({
      client: clinic.ayse.id,
      isLocked: true,
      diagnoses: [{ text: "Farenjit" }],
      measurements: [{ value: 385_000 }],
    });
  });
});

describe("the lists", () => {
  it("narrow by their days and states", () => {
    const clinic = openClinic();
    const { list } = clinic;
    clinic.charge(100);
    const days = { from: DAY, to: DAY };
    for (const channel of ["stock.receipt", "stock.usage", "reception.visit"])
      expect(list(channel, { filters: { date: days } }).total).toBe(0);
    expect(list("labwork.order", { filters: { status: ["sent"] } }).total).toBe(
      0
    );
  });
});

describe("a share", () => {
  const payroll = (rule: Values) => {
    const clinic = openClinic();
    const { add, call } = clinic;
    add("commission.rule", {
      name: "Hekim payı",
      employee: clinic.doctor.id,
      ...(rule["method"] === "per_session" ? {} : { rate: 3000 }),
      ...rule,
    });
    type Month = {
      period: Row | null;
      entries: { payableAmount: number }[];
    };
    const month = (of: string): Month =>
      call<Month>("commission.month", { month: of });
    return {
      ...clinic,
      month,
      pay: (of: string, last: string): number => {
        const { period } = month(of);
        call(
          "commission.period.compute",
          period === null
            ? { startsOn: `${of}-01`, endsOn: `${of}-${last}` }
            : versionOf(period)
        );
        return month(of).entries.reduce(
          (sum, { payableAmount }) => sum + payableAmount,
          0
        );
      },
      agree: (of: string): Row =>
        call<Row>("commission.period.approve", {
          ...versionOf(month(of).period as Row),
        }),
    };
  };

  it("does not pay a work twice once a later one was agreed", () => {
    const clinic = payroll({ basis: "collected" });
    clinic.charge(1000, { staff: clinic.doctor.id });
    clinic.later(20);
    clinic.call("billing.collect", {
      account: clinic.account,
      amount: tl(400),
      method: "cash",
    });
    expect(clinic.pay("2027-01", "31")).toBe(tl(120));
    clinic.agree("2027-01");
    expect(clinic.pay("2026-12", "31")).toBe(0);
  });

  it("goes back from the latest month first, and is paid from the bank", () => {
    const clinic = payroll({ basis: "collected" });
    const { call, later } = clinic;
    clinic.charge(1000, { staff: clinic.doctor.id });
    const collect = (lira: number): string =>
      call<{ id: string }>("billing.collect", {
        account: clinic.account,
        amount: tl(lira),
        method: "cash",
      }).id;
    collect(400);
    expect(clinic.pay("2026-12", "31")).toBe(tl(120));
    call("commission.period.pay", {
      ...versionOf(clinic.agree("2026-12")),
      paidOn: DAY,
      method: "transfer",
    });
    later(20);
    const second = collect(200);
    expect(clinic.pay("2027-01", "31")).toBe(tl(60));
    clinic.agree("2027-01");
    later(31);
    call("billing.refund", {
      payment: second,
      amount: tl(50),
      method: "cash",
      reason: "Fazla alındı",
    });
    const other = clinic.charge(500, { staff: clinic.doctor.id });
    call("billing.collect", {
      account: clinic.account,
      amount: tl(500),
      method: "cash",
      charges: [{ charge: other, amount: tl(500) }],
    });
    // 150 for the new work, less the 15 of what went back.
    expect(clinic.pay("2027-02", "28")).toBe(tl(135));
  });

  it("by the piece is not paid again for a month agreed after it", () => {
    const clinic = payroll({ method: "per_session", amount: tl(150) });
    clinic.charge(1000, { staff: clinic.doctor.id });
    clinic.later(20);
    expect(clinic.pay("2027-01", "31")).toBe(0);
    clinic.agree("2027-01");
    expect(clinic.pay("2026-12", "31")).toBe(tl(150));
  });
});

describe("the rules of Takip", () => {
  it("call by their steps alone, and not at all while switched off", () => {
    const clinic = openClinic();
    const { add, call, change, get } = clinic;
    const rule = add("followups.rule", {
      name: "Pansuman",
      trigger: "service_done",
      steps: "3, 7",
    });
    const dressing = clinic.service("Pansuman", { followup_rule: rule.id });
    const later = (): Values[] =>
      call<{ rows: Values[] }>("followups.list", { view: "later" }).rows;
    const visit = (): void => {
      call("encounters.close", {
        encounter: clinic.see(),
        services: [{ service: dressing.id }],
      });
    };
    visit();
    expect(later()).toMatchObject([{ nextOn: "2026-12-25" }]);
    change("followups.rule", get("followups.rule", rule.id), { active: false });
    call("followups.scan");
    visit();
    expect(later()).toEqual([]);
    expect(() => get("followups.rule", clinic.ayse.id)).toThrow();
  });

  it("say so when one of them cannot be read", () => {
    const clinic = openClinic();
    clinic
      .engine()
      .data.db.prepare(
        "UPDATE reminder_followup_rule SET trigger_code = 'yok' WHERE trigger_code = 'absence'"
      )
      .run();
    expect(() => clinic.call("followups.scan")).toThrow();
  });
});

describe("what is left of the corners", () => {
  it("moves a room's hour, prints it, and writes a waiting request again", () => {
    const clinic = openClinic();
    const { add, call, change } = clinic;
    const room = add("calendar.resource", { name: "Havuz" });
    const held = clinic.book({ staff: null, resources: [room.id] });
    call("calendar.move", { appointment: held, startsAt: at("13:00") });
    expect(clinic.print("day-list", TOMORROW)).toContain("BELİRTİLMEMİŞ");
    const wait = add("calendar.waitlist", {
      client: clinic.ayse.id,
      service: clinic.exam.id,
    });
    expect(change("calendar.waitlist", wait, { note: "Sabah" })).toMatchObject({
      note: "Sabah",
    });
    call("calendar.confirm", { appointment: held });
    expect(
      call("calendar.closedDays.save", { date: TOMORROW, name: "Eğitim" })
    ).toMatchObject({ appointments: 1 });
    // A month is drawn with the days around it: six weeks at the most.
    expect(
      call("calendar.board", { from: "2026-11-30", to: "2027-01-10" })
    ).toMatchObject({ closed: expect.arrayContaining([TOMORROW]) as string[] });
    // The whole of what is asked for is closed: the grid keeps its own hours.
    expect(
      call("calendar.board", { from: TOMORROW, to: TOMORROW })
    ).toMatchObject({ closed: [TOMORROW], opensAt: null, closesAt: null });
  });

  it("knows a member who came to the group after its hour was given", () => {
    const clinic = openClinic();
    const { add, call, change, client } = clinic;
    const members = [clinic.ayse.id, client("Oya Ak").id];
    const group = add("party.group", { name: "Aile", members });
    const session = clinic.book({ client: null, group: group.id });
    change("party.group", group, {
      members: [...members, client("Mert Demir").id],
    });
    expect(
      call<{ members: { mark: string }[] }>("calendar.open", {
        appointment: session,
      }).members.map(({ mark }) => mark)
    ).toEqual(["enrolled", "enrolled", "enrolled"]);
  });

  it("says how many of a service were done, and sells one without VAT", () => {
    const clinic = openClinic();
    const { call } = clinic;
    const encounter = clinic.see();
    const free = clinic.service("Muafiyetli hizmet", { vat_rate: 0 });
    call("encounters.close", {
      encounter,
      services: [
        { service: clinic.exam.id, quantity: 2 },
        { service: free.id, quantity: 1 },
      ],
    });
    expect(clinic.print("session-sheet", encounter)).toContain("Muayene × 2");
    const waiting = call<{ charge: string; what: string }[]>(
      "billing.invoice.waiting",
      { account: clinic.account }
    );
    const { id } = call<{ id: string }>("billing.invoice.draft", {
      account: clinic.account,
      charges: waiting
        .filter(({ what }) => what === "Muafiyetli hizmet")
        .map(({ charge }) => charge),
    });
    expect(call("billing.invoice:get", id)).toMatchObject({ vat_total: 0 });
  });

  it("has no debt of the client's to plan where the institution pays all", () => {
    const clinic = openClinic();
    const { add, call, institution } = clinic;
    const axa = institution("AXA Sigorta");
    add("party.coverage", { client: clinic.ayse.id, institution: axa.id });
    add("services.coverage-rule", {
      institution: axa["account_id"],
      share_kind: "percent",
      rate: 10_000,
    });
    const charge = clinic.charge(100);
    expect(
      clinic.says("billing.plan.create", {
        client: clinic.ayse.id,
        charges: [charge],
        planItems: [],
        downPayment: 0,
        count: 2,
        firstDue: "2027-01-10",
      })
    ).toMatch(/borcu yok/u);
    const lab = institution("Örnek Laboratuvarı", { kind: "laboratory" });
    expect(
      call("party.account.holder", { account: lab["account_id"] })
    ).toMatchObject({ page: { view: "institution" } });
    // A mother who paid until today has an account and no card of her own.
    const child = clinic.client("Can Ak");
    const mother = add("party.relation", {
      client: child.id,
      name: "Oya Ak",
      phone: "0533 111 22 33",
      is_payer: true,
    });
    const paidBy = clinic.file(child.id).accountId;
    clinic.change("party.relation", mother, { is_payer: false });
    expect(call("party.account.holder", { account: paidBy })).toMatchObject({
      name: "Oya Ak",
      files: [],
      // Who pays for nobody is found on the page of whose relative they are.
      page: { view: "client", id: child.id },
    });
    // Once that file is removed there is no page to open.
    call(
      "party.client:remove",
      versionOf(clinic.get("party.client", child.id))
    );
    expect(call("party.account.holder", { account: paidBy })).toMatchObject({
      name: "Oya Ak",
      page: null,
    });
  });

  it("keeps a file whose laboratory work or agreed plan is not over", () => {
    const clinic = openClinic();
    const { add, call, institution } = clinic;
    const holds = (): string =>
      clinic
        .engine()
        .hooks.disposalHolds.flatMap((find) => find(clinic.ayse.id) ?? [])
        .join(" ");
    const { id: order } = call<{ id: string }>("labwork.send", {
      client: clinic.ayse.id,
      laboratory: institution("Örnek Laboratuvarı", { kind: "laboratory" })[
        "account_id"
      ],
      workType: "Kron",
      expectedOn: "2026-12-29",
    });
    call("labwork.change", { order, shade: "A2" });
    const plan = clinic.plan();
    const item = add("plans.item", {
      plan: plan.id,
      service: clinic.exam.id,
      quantity: 1,
    });
    clinic.change("plans.plan", clinic.get("plans.plan", plan.id), {
      title: "Kron planı",
    });
    call("plans.present", { plan: plan.id });
    call("plans.decide", {
      plan: plan.id,
      items: [{ item: item.id, decision: "accepted" }],
    });
    expect(holds()).toMatch(/Bitmemiş plan var\..*Laboratuvardan dönmemiş iş/u);
    clinic.book({ planItem: item.id });
    const { id: next } = call<{ id: string }>("plans.revise", {
      plan: plan.id,
      reason: "Renk değişti",
    });
    const [moved] = clinic.list("plans.item", {
      filters: { plan: [next] },
    }).rows;
    expect(clinic.says("plans.item:remove", versionOf(moved as Row))).toMatch(
      /randevusu/u
    );
  });

  it("gives a person all that is kept of them, and lets their hours go with them", async () => {
    const clinic = openClinic();
    const { add, call } = clinic;
    clinic.book();
    const plan = clinic.plan();
    add("plans.item", { plan: plan.id, service: clinic.exam.id, quantity: 1 });
    add("plans.goal", { plan: plan.id, text: "Yürümek", level: "long" });
    for (const months of [6, null]) {
      const pack = add("services.package", {
        name: `Paket ${String(months)}`,
        sale_price: 10_000_000,
        vat_rate: 1000,
        valid_days: months,
        service: clinic.exam.id,
        sessions: 1,
      });
      call("plans.package.sell", { client: clinic.ayse.id, package: pack.id });
    }
    const sheets = clinic
      .engine()
      .hooks.dossier.flatMap((find) => find(clinic.ayse.id));
    for (const name of ["Randevular", "Planlar", "Hedefler"])
      expect(
        sheets.find((sheet) => sheet.name === name)?.rows,
        name
      ).toHaveLength(1);
    const encounter = clinic.see();
    const { id: form } = call<{ id: string }>("forms.template.fields.save", {
      code: "anamnez",
      name: "Anamnez",
      kind: "session",
      fields: [{ kind: "text", code: "not", label: "Not" }],
    });
    call(
      "forms.template.publish",
      versionOf(clinic.get("forms.template", form))
    );
    call("forms.response.start", {
      template: form,
      owner: { type: "practice.encounter", id: encounter },
      target: { type: "practice.client", id: clinic.ayse.id },
    });
    call("encounters.close", { encounter, services: [] });
    const done = await clinic.engine().privacy.disposal.execute({
      reason: "request",
      items: [
        {
          subject: "party.contact",
          id: clinic.ayse["contact_id"] as string,
          method: "anonymize",
        },
      ],
    });
    expect(done.items).toHaveLength(1);
  });

  it("calls the relative who is called first", () => {
    const clinic = openClinic();
    const { add, call, client } = clinic;
    const child = client("Can Ak", { phone: null, birth_date: "2020-01-01" });
    for (const [name, phone, isPrimary] of [
      ["Oya Ak", "0533 111 22 33", false],
      ["Efe Ak", "0533 111 22 44", true],
    ] as const)
      add("party.relation", {
        client: child.id,
        name,
        phone,
        can_be_informed: true,
        is_primary: isPrimary,
      });
    call("followups.add", {
      client: child.id,
      dueOn: DAY,
      detail: "Sonuç soracak",
    });
    expect(
      call<{ rows: { recipient: { name: string } }[] }>("followups.list", {})
        .rows[0]?.recipient.name
    ).toBe("Efe Ak");
  });

  it("offers every report with its choices", () => {
    const clinic = openClinic();
    const groups = clinic.call<{ reports: { id: string }[] }[]>(
      "dashboard.report.list"
    );
    for (const { id } of groups.flatMap(({ reports }) => reports))
      expect(clinic.call("dashboard.report.get", { id })).toBeDefined();
  });

  it("tells a right used up, and calls again every so often", () => {
    const clinic = openClinic();
    const { add, call, later } = clinic;
    const pack = add("services.package", {
      name: "Tek seans",
      sale_price: 10_000_000,
      vat_rate: 1000,
      service: clinic.exam.id,
      sessions: 1,
    });
    call("plans.package.sell", { client: clinic.ayse.id, package: pack.id });
    const rule = add("followups.rule", {
      name: "Pansuman",
      trigger: "service_done",
      steps: "0, 3",
      every: 5,
    });
    const dressing = clinic.service("Pansuman", { followup_rule: rule.id });
    const encounter = clinic.see();
    const services = [
      { service: clinic.exam.id, quantity: 1 },
      { service: dressing.id, quantity: 1 },
    ];
    call("encounters.close", { encounter, services });
    const waiting = () =>
      call<{ rows: Row[] }>("followups.list", {}).rows.map(({ id }) => id);
    const today = waiting();
    expect(today).not.toHaveLength(0);
    // Closed again after a correction, the same calls wait: none is lost or doubled.
    call("encounters.reopen", { encounter, reason: "Not eksik" });
    call("encounters.close", { encounter, services });
    expect(waiting()).toEqual(today);
    later(20);
    call("followups.scan");
    const { rows } = call<{ rows: { detail: string }[] }>("followups.list", {});
    expect(rows.map(({ detail }) => detail).join(" ")).toMatch(/bitti/u);
  });

  it("calls nobody for a report's sessions of the month running out", () => {
    const clinic = openClinic();
    const { call } = clinic;
    call("plans.entitlement.grant", {
      client: clinic.ayse.id,
      service: clinic.exam.id,
      amount: 1,
      from: "2026-01-01",
      to: null,
      source: "report",
    });
    call("encounters.close", {
      encounter: clinic.see(),
      services: [{ service: clinic.exam.id, quantity: 1 }],
    });
    call("followups.scan");
    const { rows } = call<{ rows: { detail: string }[] }>("followups.list", {});
    expect(rows.filter(({ detail }) => /bitti|kaldı/u.test(detail))).toEqual(
      []
    );
  });

  it("keeps the called day of a control that was already tried", () => {
    const clinic = openClinic();
    const { call } = clinic;
    const encounter = clinic.see();
    call("encounters.close", {
      encounter,
      services: [],
      nextControlOn: "2027-03-22",
    });
    const calls = () =>
      call<{ rows: (Row & { nextOn: string })[] }>("followups.list", {
        view: "later",
      }).rows;
    const again = (nextControlOn: string): void => {
      call("encounters.reopen", { encounter, reason: "Gün yanlış" });
      call("encounters.close", { encounter, nextControlOn });
    };
    again("2027-03-22");
    call("followups.result", {
      ...versionOf(calls()[0] as Row),
      outcome: "unreachable",
      note: "",
      nextOn: "2027-01-05",
    });
    again("2027-04-22");
    again("2027-04-22");
    expect(calls()[0]?.nextOn).toBe("2027-01-05");
  });

  it("asks a recipe's products lot by lot, without the one that is gone", () => {
    const clinic = openClinic();
    const { add, call, list } = clinic;
    const group = list("catalog.group").rows[0]?.id;
    const product = (name: string, more: Values = {}): Row =>
      add("catalog.product", { name, group, vat_rate: 2000, ...more });
    const vaccine = product("Aşı", { track_lots: true });
    const gone = product("Eldiven");
    const gauze = product("Gazlı bez");
    const service = clinic.service("Aşılama", {
      supplies: [
        { product: vaccine.id, quantity: 10_000 },
        { product: gone.id, quantity: 10_000 },
        { product: gauze.id, quantity: 20_000 },
      ],
    });
    call("stock.receive", {
      lines: [
        {
          product: vaccine.id,
          quantity: 50_000,
          lot: "A1",
          expiresOn: "2027-09-30",
        },
        { product: gauze.id, quantity: 90_000 },
      ],
    });
    call("catalog.product:remove", versionOf(gone));
    expect(
      JSON.stringify(
        call("stock.recipe", { services: [{ service: service.id }] })
      )
    ).toContain('"lotNo":"A1"');
  });
});
