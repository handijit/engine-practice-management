// An appointment given to nobody in particular, to the wrong person, or never meant at all.
import { definePracticeProgram } from "@handijitcom/engine-practice-management";
import { describe, expect, it } from "vitest";

import { openPractice, tl } from "../support/practice";
import type { Practice, Row, Values } from "../support/practice";

/** What a refused write says. */
const sentence = (
  { answer }: Pick<Practice, "answer">,
  channel: string,
  input: Values
): string => (answer(channel, input) as unknown as { message: string }).message;

const openCalendar = () => {
  const clinic = openPractice();
  const { add, call, get } = clinic;
  const exam = add("services.service", {
    name: "Muayene",
    sale_price: 10_000_000,
    duration: 30,
  });
  const ayse = clinic.client("Ayşe Demir");
  const ask = (startsAt: string, more: Values = {}): Values => ({
    client: ayse.id,
    service: exam.id,
    startsAt,
    ...more,
  });
  return {
    ...clinic,
    exam,
    ayse,
    ask,
    book: (startsAt: string, more: Values = {}): string =>
      call<{ id: string }>("calendar.book", ask(startsAt, more)).id,
    staffOf: (appointment: string) =>
      get("calendar.appointment", appointment)["staff_name"],
    status: (appointment: string) =>
      get("calendar.appointment", appointment)["appointment_status"],
    booked: () =>
      clinic.list("calendar.appointment", {
        filters: { status: ["planned", "confirmed"] },
      }).total,
  };
};

describe("an hour asked with nobody named", () => {
  it("goes to whoever is free, and says whom to add while nobody works there", () => {
    const clinic = openCalendar();
    const { ask, book, staffOf } = clinic;
    const at = "2026-12-23T10:00";
    const other = () => ({ client: clinic.client("Başka Biri").id });
    expect(sentence(clinic, "calendar.book", ask(at))).toMatch(
      /Önce bir .* ekleyin/
    );
    clinic.employee("Elif Kaya");
    expect(staffOf(book(at))).toBe("Elif Kaya");
    // Where one person works the hour itself is said, and can be written over with a reason.
    expect(sentence(clinic, "calendar.book", ask(at, other()))).not.toMatch(
      /Bu saatte boş/
    );
    clinic.employee("Mert Can");
    expect(staffOf(book(at, other()))).toBe("Mert Can");
    expect(sentence(clinic, "calendar.book", ask(at, other()))).toMatch(
      /Bu saatte boş/
    );
    expect(
      sentence(clinic, "calendar.book", ask(at, { service: "yok", ...other() }))
    ).toMatch(/bulunamadı/);
  });
});

describe("an appointment given by mistake", () => {
  it("passes to the right person with its hour, and the calls follow", () => {
    const clinic = openCalendar();
    const { ask, ayse, book, call, get } = clinic;
    const { id: staff } = clinic.employee("Elif Kaya");
    const mert = clinic.client("Mert Can");
    const at = "2026-12-23T10:00";
    const appointment = book(at);
    call("calendar.book", ask(at, { appointment, client: mert.id, staff }));
    expect(get("calendar.appointment", appointment)["client"]).toBe(mert.id);
    expect(
      call<{ appointments: unknown[] }>("party.open", { client: ayse.id })
        .appointments
    ).toEqual([]);
  });

  it("is gone, with the absence that was written and its fee", () => {
    const clinic = openCalendar();
    const { ayse, book, call, list } = clinic;
    clinic.employee("Elif Kaya");
    call("core.settings.save", {
      key: "calendar.noShowFee",
      value: tl(200),
    });
    const { accountId: account } = clinic.file(ayse.id);
    const balance = () =>
      call<{ balance: number }>("party.account.state", { account }).balance;
    const missed = book("2026-12-22T09:00");
    clinic.later(1);
    call("calendar.noShow", { appointment: missed });
    expect(balance()).toBe(tl(200));
    call("calendar.remove", { appointment: missed });
    expect(balance()).toBe(0);
    const planned = book("2026-12-24T10:00");
    call("calendar.cancel", { appointment: planned, by: "practice" });
    call("calendar.remove", { appointment: planned });
    expect(list("calendar.appointment").total).toBe(0);

    const here = book("2026-12-24T10:00");
    call("calendar.arrive", { appointment: here });
    expect(sentence(clinic, "calendar.remove", { appointment: here })).toMatch(
      /işaretini kaldırın/
    );
  });

  it("of a series is given up with the ones after it", () => {
    const clinic = openCalendar();
    const { ayse, booked, call, exam } = clinic;
    const doctor = clinic.employee("Elif Kaya");
    const { booked: given } = call<{ booked: { id: string }[] }>(
      "calendar.bookSeries",
      {
        client: ayse.id,
        service: exam.id,
        staff: doctor.id,
        from: "2026-12-23",
        time: "10:00",
        count: 5,
      }
    );
    const second = given[1]?.id as string;
    expect(
      call<{ after: number }>("calendar.open", { appointment: second }).after
    ).toBe(3);
    call("calendar.cancel", {
      appointment: second,
      by: "practice",
      isRest: true,
    });
    expect(booked()).toBe(1);
  });
});

describe("somebody who did not come", () => {
  it("is still seen in the calendar where they were awaited", () => {
    const clinic = openCalendar();
    const { book, call } = clinic;
    clinic.employee("Elif Kaya");
    const missed = book("2026-12-22T09:00");
    clinic.clock.now += 3 * 3_600_000;
    call("calendar.noShow", { appointment: missed });
    expect(
      call<{ blocks: Row[] }>("calendar.board", {
        from: "2026-12-22",
        to: "2026-12-22",
      }).blocks
    ).toMatchObject([{ id: missed, status: "no_show" }]);
  });
});

describe("a file that passes to another owner", () => {
  it("leaves what was unpaid with the last one until it is taken along", () => {
    const clinic = openCalendar();
    const { call, change, exam, get } = clinic;
    const old = clinic.owner("Ayşe Kaya");
    const cat = clinic.animal("Boncuk", old, { species: "cat" });
    const { accountId: before } = clinic.file(cat.id);
    for (let at = 0; at < 2; at += 1)
      call("billing.charge.add", { client: cat.id, product: exam.id });
    const next = clinic.owner("Mert Can");
    change("party.animal", get("party.animal", cat.id), { owner: next.id });
    const { accountId: after } = clinic.file(cat.id);
    const balance = (account: string) =>
      call<{ balance: number }>("party.account.state", { account }).balance;
    expect(call("billing.charge.left", { client: cat.id })).toEqual({
      amount: tl(2_000),
      names: ["Ayşe Kaya"],
    });
    call("billing.collect", {
      account: before,
      amount: tl(1_000),
      method: "cash",
    });
    call("billing.charge.follow", { client: cat.id });
    // What the last owner paid stays theirs.
    expect([balance(before), balance(after)]).toEqual([0, tl(1_000)]);
    expect(call("billing.charge.left", { client: cat.id })).toEqual({
      amount: 0,
      names: [],
    });
  });
});

describe("a plan of the sector's own content", () => {
  const program = definePracticeProgram({
    id: "deneme",
    name: "Deneme",
    glyph: "program-frame",
    plans: { kind: "diet", isPriced: false },
  });

  const openPlan = (concerns: string[]) => {
    const clinic = openPractice({
      program,
      sector: {
        operations: ({ hooks }) => {
          hooks.planContent.push(() => 1);
          hooks.planConcerns.push(() => concerns[0] ?? null);
          return {};
        },
      },
    });
    const ayse = clinic.client("Ayşe Demir");
    const plan = clinic.add("plans.plan", {
      client: ayse.id,
      title: "Ocak",
      plan_kind: "diet",
    });
    return {
      ...clinic,
      plan,
      status: (id: string) => clinic.get("plans.plan", id)["plan_status"],
      remove: (id: string) =>
        clinic.call("plans.plan:remove", {
          id,
          version: clinic.get("plans.plan", id).version,
        }),
    };
  };

  it("asks about what looks forgotten before it is given", () => {
    const concerns = ["Öğle boş."];
    const { answer, call, plan, status } = openPlan(concerns);
    expect(answer("plans.give", { plan: plan.id })).toMatchObject({
      message: "Öğle boş.",
      details: { accept: "concerns" },
    });
    call("plans.give", { plan: plan.id, accept: ["concerns"] });
    expect(status(plan.id)).toBe("in_progress");
  });

  it("given to the wrong person is taken back and deleted", () => {
    const clinic = openPlan([]);
    const { call, get, list, plan, remove, status } = clinic;
    call("plans.give", { plan: plan.id });
    expect(
      sentence(clinic, "plans.plan:remove", {
        id: plan.id,
        version: get("plans.plan", plan.id).version,
      })
    ).toMatch(/Vermeyi geri al/);
    call("plans.takeBack", { plan: plan.id });
    expect(status(plan.id)).toBe("draft");
    expect(sentence(clinic, "plans.takeBack", { plan: plan.id })).toMatch(
      /verilmiş/
    );
    remove(plan.id);
    expect(list("plans.plan").total).toBe(0);
  });

  it("goes on when the revision after it is given up", () => {
    const { call, get, plan, remove, status } = openPlan([]);
    call("plans.give", { plan: plan.id });
    const { id: next } = call<{ id: string }>("plans.revise", {
      plan: plan.id,
      reason: "Deneme",
    });
    expect(status(plan.id)).toBe("superseded");
    const { version } = get("plans.plan", next);
    remove(next);
    expect(status(plan.id)).toBe("in_progress");
    call("plans.plan:restore", { id: next, version: version + 1 });
    expect([status(plan.id), status(next)]).toEqual(["superseded", "draft"]);
  });
});

describe("a grown person's height", () => {
  it("written once serves the days before it, and a child's does not", () => {
    const clinic = openPractice();
    const { add, call } = clinic;
    const kilo = add("forms.measure-type", { name: "Kilo", code: "kilo" });
    const boy = add("forms.measure-type", { name: "Boy", code: "boy" });
    add("forms.measure-type", {
      name: "BKİ",
      code: "bki",
      formula: "kilo / ((boy / 100) * (boy / 100))",
    });
    const measured = (client: string) => {
      const save = (on: string, type: string, value: number) =>
        call("forms.measure.save", {
          client,
          on,
          items: [{ type, qualifier: "", value: value * 10_000 }],
        });
      save("2026-11-28", kilo.id, 80);
      save("2026-12-20", boy.id, 200);
      return call<{ rows: Row[] }>("forms.measure.list", { client })
        .rows.filter((row) => row["code"] === "bki")
        .map((row) => row["value"]);
    };
    const grown = clinic.client("Ayşe Demir", { birth_date: "1990-01-01" });
    const child = clinic.client("Mert Demir", { birth_date: "2018-01-01" });
    expect(measured(grown.id)).toEqual([200_000, 200_000]);
    expect(measured(child.id)).toHaveLength(1);
  });
});
