// What happens seldom in a practice, and still has one right answer.
import { definePracticeProgram } from "@handijitcom/engine-practice-management";
import type { SectorEngine } from "@handijitcom/engine-practice-management/sqlite";
import { describe, expect, it } from "vitest";

import { MODULE_LIST } from "../../lib/shared/modules";
import { spreadDiscount } from "../../lib/shared/discount";
import { withoutPlanMoves } from "../../lib/sqlite/statement";
import { barModule } from "../../lib/sqlite/modules/bar";
import type { PracticeWorld } from "../../lib/sqlite/world";
import { insuredVisit } from "../support/insured";
import { DAY, openPractice, tl, versionOf } from "../support/practice";
import type { Row, Values } from "../support/practice";

const HOUR = 3_600_000;

const openClinic = (options: Parameters<typeof openPractice>[0] = {}) => {
  const engines: SectorEngine[] = [];
  const clinic = openPractice({
    sector: {
      operations: (_, engine) => {
        engines.push(engine);
        return {};
      },
    },
    ...options,
  });
  const { add, answer, call } = clinic;
  const service = (name: string, lira: number, more: Values = {}): Row =>
    add("services.service", {
      name,
      sale_price: lira * 10_000,
      vat_rate: 1000,
      duration: 30,
      ...more,
    });
  const exam = service("Muayene", 1000);
  const doctor = clinic.employee("Dr. Elif Kaya");
  const ayse = clinic.client("Ayşe Demir");
  return {
    ...clinic,
    account: clinic.file(ayse.id).accountId,
    ayse,
    doctor,
    exam,
    service,
    /** What the program's own part is given of the engine. */
    sector: (): SectorEngine => engines.at(-1) as SectorEngine,
    write: <T>(work: () => T): T =>
      (clinic.engine() as PracticeWorld).data.transaction(work),
    begin: (more: Values = {}): string =>
      call<{ ids: string[] }>("encounters.open", {
        client: ayse.id,
        staff: doctor.id,
        kind: "Görüşme",
        ...more,
      }).ids[0] as string,
    book: (more: Values = {}): string =>
      call<{ id: string }>("calendar.book", {
        client: ayse.id,
        service: exam.id,
        staff: doctor.id,
        startsAt: "2026-12-23T10:00",
        ...more,
      }).id,
    charge: (what: Row = exam, more: Values = {}): string =>
      call<{ id: string }>("billing.charge.add", {
        client: ayse.id,
        product: what.id,
        ...more,
      }).id,
    plan: (...works: readonly Row[]): string => {
      const { id } = add("plans.plan", {
        client: ayse.id,
        title: "Tedavi planı",
        plan_kind: "treatment",
      });
      for (const work of works)
        add("plans.item", { plan: id, service: work.id, quantity: 1 });
      return id;
    },
    items: (plan: string): Row[] =>
      clinic.list("plans.item", { filters: { plan: [plan] } }).rows,
    owes: (): number =>
      (clinic.file(ayse.id).account as { balance: number }).balance,
    says: (channel: string, input: Values): string => {
      const given = answer<{
        ok: boolean;
        message: string;
        fields: { message: string }[];
      }>(channel, input);
      expect(given.ok).toBe(false);
      return given.fields[0]?.message ?? given.message;
    },
    print: (output: string, record: string, params: Values = {}): string =>
      call<{ html: string }>("outputs.render", { output, record, params }).html,
  };
};

describe("a discount", () => {
  it("has no part in work that costs nothing", () => {
    expect(spreadDiscount(500, [0, 0])).toEqual([0, 0]);
  });

  it("is said by its share in the statement, as long as it is the only one", () => {
    const { account, call, charge } = openClinic();
    const id = charge();
    const row = () =>
      call<{ rows: { description: string }[] }>("party.account.statement", {
        account,
      }).rows.at(-1)?.description;
    call("billing.discount.set", { charges: [id], discount: { rate: 1000 } });
    expect(row()).toMatch(/%10/u);
    call("billing.discount.set", {
      charges: [id],
      discount: { amount: tl(50) },
    });
    expect(row()).not.toMatch(/%/u);
  });

  it("of a plan leaves what is charged as it is", () => {
    const { ayse, call, exam, items, plan, says, service } = openClinic();
    const filling = service("Dolgu", 3000);
    const id = plan(exam, filling);
    call("plans.present", { plan: id });
    const [first, second] = items(id) as [Row, Row];
    call("plans.decide", {
      plan: id,
      items: [{ item: first.id, decision: "accepted" }],
    });
    call("plans.item.advance", { item: first.id });
    expect(
      says("plans.discount.set", { plan: id, discount: { amount: tl(9000) } })
    ).toBe("İskonto toplamdan büyük olamaz.");
    call("plans.discount.set", { plan: id, discount: { amount: tl(400) } });
    expect(items(id).map((row) => row["whole_discount"])).toEqual([0, tl(400)]);
    call("plans.decide", {
      plan: id,
      items: [{ item: second.id, decision: "accepted" }],
    });
    // Not done yet, and all of it already written to instalments.
    call("billing.plan.create", {
      client: ayse.id,
      charges: [],
      planItems: [second.id],
      downPayment: 0,
      count: 2,
      firstDue: "2026-12-30",
      method: null,
    });
    expect(
      says("plans.discount.set", { plan: id, discount: { amount: tl(100) } })
    ).toMatch(/Tahsilat ve kasa/u);
  });
});

describe("the calendar", () => {
  it("keeps a group's appointment the group's, and gives back a cancelled one", () => {
    const { add, ayse, book, call, client, get, says } = openClinic();
    const group = add("party.group", {
      name: "Öfke grubu",
      members: [ayse.id, client("Veli Can").id],
    });
    const id = book({ client: null, group: group.id });
    expect(
      says("calendar.book", {
        appointment: id,
        client: ayse.id,
        service: (get("calendar.appointment", id)["service"] ?? "") as string,
        startsAt: "2026-12-23T11:00",
      })
    ).toMatch(/Grubun randevusu/u);
    call("calendar.cancel", {
      appointment: id,
      reason: "Vazgeçildi",
      by: "practice",
    });
    call("calendar.restore", { appointment: id });
    expect(call("calendar.open", { appointment: id })).toMatchObject({
      status: "planned",
    });
  });

  it("is of somebody or of some place", () => {
    const { ayse, book, exam, says } = openClinic();
    expect(
      says("calendar.book", {
        appointment: book(),
        client: ayse.id,
        service: exam.id,
        staff: null,
        startsAt: "2026-12-23T10:00",
      })
    ).toBe("Kimin ya da nerenin randevusu?");
  });

  it("takes away an appointment cancelled late, its fee asked about or not", () => {
    const { book, call, clock, says } = openClinic();
    const id = book();
    clock.now = new Date("2026-12-23T09:30:00+03:00").getTime();
    call("calendar.cancel", {
      appointment: id,
      reason: "Gelemiyor",
      by: "client",
    });
    call("calendar.remove", { appointment: id });
    expect(says("calendar.open", { appointment: id })).toBe(
      "Randevu bulunamadı."
    );
  });
});

describe("a visit", () => {
  it("says its hours on paper once it ended on its own day", () => {
    const { begin, call, clock, exam, print } = openClinic();
    const encounter = begin();
    clock.now += HOUR;
    call("encounters.close", {
      encounter,
      services: [{ service: exam.id }],
    });
    expect(print("session-sheet", encounter)).toMatch(
      /\d\d:\d\d\s*[–-]\s*\d\d:\d\d/u
    );
  });

  it("comes back once, unless its appointment has another", () => {
    const { begin, book, call, says } = openClinic();
    const appointment = book({ startsAt: `${DAY}T16:00` });
    const first = begin({ appointment });
    expect(says("encounters.restore", { encounter: first })).toBe(
      "Bu görüşme iptal edilmemiş."
    );
    call("encounters.cancel", { encounter: first, reason: "Yanlış" });
    const second = begin({ appointment });
    expect(says("encounters.restore", { encounter: first })).toMatch(
      /başka bir görüşme açılmış/u
    );
    call("encounters.cancel", { encounter: second, reason: "Yanlış" });
    call("encounters.restore", { encounter: first });
  });

  it("gives a report's sessions back when the report goes", () => {
    const clinic = openClinic();
    const { add, ayse, begin, call, exam, owes, sector, service, write } =
      clinic;
    const sgk = clinic.institution("SGK");
    add("party.coverage", { client: ayse.id, institution: sgk.id });
    const other = service("Film", 200);
    const { rights, sessions } = sector();
    write(() => {
      rights.give({
        client: ayse.id,
        service: exam.id,
        source: "report",
        amount: 2,
        from: "2026-12-01",
        to: "2026-12-31",
        id: "r1",
        note: "",
      });
    });
    const encounter = begin();
    call("encounters.close", {
      encounter,
      services: [{ service: exam.id }, { service: other.id }],
    });
    expect(owes()).toBe(tl(200));
    const release = () =>
      write(() =>
        sessions.release({
          client: ayse.id,
          services: [exam.id, other.id],
          from: "2026-12-01",
          to: "2026-12-31",
          reason: "Rapor silindi",
        })
      );
    expect(release()).toEqual([{ encounter, service: exam.id }]);
    expect(release()).toEqual([]);
    // Nobody owes them until the right is given again or they are written to the person.
    expect(owes()).toBe(tl(200));
  });
});

describe("a debt written by hand", () => {
  it("is called a debt where nothing is said of it, and owes nothing taken back", () => {
    const { account, call, says } = openClinic();
    const { id } = call<{ id: string }>("party.charge", {
      account,
      amount: tl(100),
    });
    expect(
      call<{ rows: { label: string }[] }>("party.account.statement", {
        account,
      }).rows.at(-1)?.label
    ).toBe("Borç");
    call("party.charge.reverse", { charge: id });
    expect(call("party.charge.open", { charge: id })).toMatchObject({
      isCancelled: true,
      open: 0,
    });
    expect(says("party.charge.open", { charge: "yok" })).toBe(
      "Borç bulunamadı."
    );
  });
});

describe("a paper", () => {
  it("of an institution without work says the days it is of", () => {
    const clinic = openClinic();
    const { account_id: account } = clinic.institution("SGK");
    expect(clinic.print("institution-statement", account as string)).toContain(
      "22.12.2026"
    );
  });

  it("of an open till is not kept as the day's", () => {
    const clinic = openClinic();
    const { account, call, print } = clinic;
    call("billing.collect", {
      account,
      amount: tl(100),
      method: "cash",
      accept: ["over_debt"],
    });
    const [till] = clinic.read<{ id: string }>(
      "SELECT id FROM treasury_session"
    ) as [{ id: string }];
    expect(print("cash-close", till.id)).toContain("100,00");
  });

  it("offers no quote in a program without quotes", () => {
    const clinic = openClinic({
      program: definePracticeProgram({
        id: "deneme",
        name: "Deneme",
        glyph: "program-frame",
        modules: MODULE_LIST.filter((module) => module !== "quotes"),
      }),
    });
    expect(
      clinic.says("outputs.render", { output: "quote", record: "1" })
    ).toBe("Bu belge çıktısı tanımlı değil.");
  });
});

describe("a figure of the strip", () => {
  const PROGRAM = definePracticeProgram({
    id: "deneme",
    name: "Deneme",
    glyph: "program-frame",
    clients: "animals",
    bar: ["active"],
  });

  it("counts the animals where the files are theirs", () => {
    const clinic = openPractice({ program: PROGRAM });
    clinic.animal("Pamuk", clinic.owner("Ayşe Demir"), { species: "cat" });
    expect(clinic.call("dashboard.bar")).toEqual({ active: 1 });
  });

  it("says which list refused it", () => {
    const { engine } = openPractice({ program: PROGRAM });
    const bar = barModule(
      engine() as PracticeWorld,
      () =>
        ({
          "party.animal:list": () => ({ ok: false, message: "Olmadı." }),
        }) as never
    );
    expect(bar["dashboard.bar"]?.(undefined)).toMatchObject({
      ok: false,
      message: "party.animal:list: Olmadı.",
    });
  });
});

describe("a measure", () => {
  it.each([
    [{ min_value: 10_000 }, "en az 1 kg"],
    [{ max_value: 500_000 }, "en çok 50 kg"],
  ])("says the one end it has (%o)", (ends, words) => {
    const { add, ayse, says } = openClinic();
    const type = add("forms.measure-type", {
      name: "Kilo deneme",
      code: "trial_weight",
      unit: "kg",
      ...ends,
    });
    expect(
      says("forms.measure.save", {
        client: ayse.id,
        on: DAY,
        items: [
          { type: type.id, value: "min_value" in ends ? 1_000 : 9_000_000 },
        ],
      })
    ).toContain(words);
  });
});

describe("money", () => {
  it("given back is no receipt to take back again", () => {
    const { account, call, charge, says } = openClinic();
    charge();
    const { id } = call<{ id: string }>("billing.collect", {
      account,
      amount: tl(100),
      method: "cash",
    });
    call("billing.collect.reverse", { payment: id, reason: "Yanlış" });
    const rows = call<{ rows: { id: string; amount: number }[] }>(
      "treasury.movements",
      { limit: 10 }
    ).rows;
    const back = rows.find(({ amount }) => amount < 0)?.id;
    expect(back).toBeDefined();
    expect(
      says("billing.refund", {
        payment: back,
        amount: tl(10),
        method: "cash",
        reason: "Yanlış",
      })
    ).toBe("Tahsilat bulunamadı.");
  });

  it("is printed for whoever has no phone too", () => {
    const { add, call, print } = openClinic();
    const bare = add("party.client", { name: "Telefonsuz Kişi", phone: "" });
    const { accountId } = {
      accountId: (
        call<{ accountId: string }>("party.open", { client: bare.id }) as {
          accountId: string;
        }
      ).accountId,
    };
    const { id } = call<{ id: string }>("billing.collect", {
      account: accountId,
      amount: tl(10),
      method: "cash",
      accept: ["over_debt"],
    });
    expect(print("receipt", id)).toContain("Telefonsuz Kişi");
  });

  it("collected from the person leaves the institution's part", () => {
    const { account, ayse, collect, file } = insuredVisit();
    collect(account, 400);
    expect(file(ayse.id).account).toMatchObject({ balance: 0 });
  });
});

describe("a plan's item", () => {
  it("is asked about by the sector's rules, again when its place changes", () => {
    const { change, engine, exam, items, plan } = openClinic();
    const asked: string[] = [];
    (engine() as PracticeWorld).hooks.planItemRules.push(({ area }) => {
      asked.push(area);
    });
    const id = plan(exam);
    const [item] = items(id) as [Row];
    change("plans.item", item, { quantity: 2 });
    const [now] = items(id) as [Row];
    change("plans.item", now, { area: "16" });
    expect(asked).toEqual(["", "16"]);
  });

  it("agreed on again keeps what the insurer pays of it", () => {
    const { add, ayse, call, file, list, payer } = insuredVisit();
    const [exam] = list("services.service").rows as [Row];
    const { id: plan } = add("plans.plan", {
      client: ayse.id,
      title: "Tedavi planı",
      plan_kind: "treatment",
    });
    const { id: item } = add("plans.item", {
      plan,
      service: exam.id,
      quantity: 1,
    });
    const agree = () =>
      call("plans.decide", { plan, items: [{ item, decision: "accepted" }] });
    call("plans.present", { plan });
    agree();
    call("billing.plan.create", {
      client: ayse.id,
      charges: [],
      planItems: [item],
      downPayment: 0,
      count: 2,
      firstDue: "2026-12-30",
      method: null,
    });
    const owed = () => [
      (file(ayse.id).account as { balance: number }).balance,
      call<{ balance: number }>("party.account.state", { account: payer })
        .balance,
    ];
    const before = owed();
    agree();
    expect(owed()).toEqual(before);
  });
});

describe("an empty plan", () => {
  it("deleted by mistake comes back", () => {
    const { call, get, plan } = openClinic();
    const id = plan();
    const { version } = get("plans.plan", id);
    call("plans.plan:remove", { id, version });
    call("plans.plan:restore", { id, version: (version as number) + 1 });
    expect(get("plans.plan", id)["plan_status"]).toBe("draft");
  });
});

describe("the end of a visit", () => {
  it("names the lot its supply came from", () => {
    const { add, begin, call, list, read } = openClinic();
    const [group] = list("catalog.group").rows as [Row];
    const glove = add("catalog.product", {
      name: "Eldiven",
      group: group.id,
      sale_price: 10_000,
      vat_rate: 2000,
    });
    call("stock.receive", {
      lines: [{ product: glove.id, quantity: 100_000 }],
    });
    call("encounters.close", {
      encounter: begin(),
      services: [],
      supplies: [{ product: glove.id, quantity: 10_000, lot: null }],
    });
    expect(read("SELECT id FROM practice_usage")).toHaveLength(1);
  });

  it("begins with what the desk charged and with the plan's item of its hour", () => {
    const clinic = openClinic();
    const { ayse, book, call, doctor, exam, items, plan, service } = clinic;
    const film = service("Film", 200);
    const id = plan(exam);
    call("plans.present", { plan: id });
    const [item] = items(id) as [Row];
    call("plans.decide", {
      plan: id,
      items: [{ item: item.id, decision: "accepted" }],
    });
    const startOf = (who: Row, more: Values, services: readonly Row[]) => {
      const appointment = book({
        client: who.id,
        startsAt: `${DAY}T16:00`,
        ...more,
      });
      const { id: reception } = call<{ id: string }>("reception.admit", {
        client: who.id,
        staff: doctor.id,
        appointment,
        services: services.map((each) => ({ service: each.id })),
      });
      const start = call<Values>("encounters.closing", { reception });
      return { start, reception };
    };
    expect(startOf(ayse, { planItem: item.id }, [film]).start).toMatchObject({
      services: [{ service: film.id }],
      planItems: [item.id],
    });
    expect(
      startOf(
        clinic.client("Veli Can"),
        { startsAt: `${DAY}T17:00`, service: film.id },
        [film]
      ).start
    ).toMatchObject({ services: [{ service: film.id }], planItems: [] });
  });

  it("is not guessed at when nobody says whose it is, nor hides what broke", () => {
    const { answer, begin, call, engine, exam } = openClinic();
    expect(answer("encounters.closing", {})).toMatchObject({
      ok: false,
      message: "Neyin bittiği anlaşılmadı.",
    });
    const ask = { encounter: begin(), services: [{ service: exam.id }] };
    (engine() as PracticeWorld).hooks.events.on(
      "practice.encounter.closed",
      () => {
        throw new TypeError("broken");
      }
    );
    expect(() => call("encounters.preview", ask)).toThrow();
  });

  it("writes a right's part to the institution and the rest to the person", () => {
    const clinic = openClinic();
    const { add, ayse, begin, call, exam, owes, sector, write } = clinic;
    const sgk = clinic.institution("SGK");
    const insurer = sgk["account_id"] as string;
    add("party.coverage", { client: ayse.id, institution: sgk.id });
    const { rights, sessions } = sector();
    const give = (id: string, amount: number) => {
      write(() => {
        rights.give({
          client: ayse.id,
          service: exam.id,
          source: "report",
          amount,
          from: "2026-12-01",
          to: "2026-12-31",
          id,
          note: "",
        });
      });
    };
    give("r1", 1);
    const first = begin();
    const one = { encounter: first, services: [{ service: exam.id }] };
    expect(call("encounters.preview", one)).toMatchObject({
      client: 0,
      institutions: [{ name: "SGK", amount: tl(1000) }],
    });
    call("encounters.close", one);
    const owed = () =>
      call<{ balance: number }>("party.account.state", { account: insurer })
        .balance;
    expect([owes(), owed()]).toEqual([0, tl(1000)]);

    // Three without a right, one of them covered later: the person owes two.
    const second = begin();
    call("encounters.close", {
      encounter: second,
      services: [{ service: exam.id, quantity: 3 }],
    });
    expect(owes()).toBe(tl(3000));
    give("r2", 1);
    write(() => sessions.cover(second, exam.id, "Rapor"));
    expect([owes(), owed()]).toEqual([tl(2000), tl(2000)]);
  });

  it("gives back only what the report gave of it, and writes the rest to the person", () => {
    const clinic = openClinic();
    const { add, ayse, begin, call, exam, owes, sector, service, write } =
      clinic;
    const sgk = clinic.institution("SGK");
    add("party.coverage", { client: ayse.id, institution: sgk.id });
    const film = service("Film", 200);
    const { rights, sessions } = sector();
    const give = (id: string, of: Row, amount: number) => {
      write(() => {
        rights.give({
          client: ayse.id,
          service: of.id,
          source: "report",
          amount,
          from: "2026-12-01",
          to: "2026-12-31",
          id,
          note: "",
        });
      });
    };
    give("r1", exam, 2);
    give("r2", film, 1);
    const encounter = begin();
    call("encounters.close", {
      encounter,
      services: [{ service: exam.id, quantity: 2 }, { service: film.id }],
    });
    const owed = () =>
      call<{ balance: number }>("party.account.state", {
        account: sgk["account_id"],
      }).balance;
    expect([owes(), owed()]).toEqual([0, tl(2200)]);
    write(() =>
      sessions.release({
        client: ayse.id,
        services: [exam.id],
        from: "2026-12-01",
        to: "2026-12-31",
        reason: "Rapor silindi",
      })
    );
    expect([owes(), owed()]).toEqual([0, tl(200)]);
    // The next report gives one: the institution pays that, and the person the other.
    write(() => {
      rights.takeBack(ayse.id, "report", "r1", "Rapor silindi");
    });
    give("r3", exam, 1);
    write(() => sessions.cover(encounter, exam.id, "Rapor"));
    expect([owes(), owed()]).toEqual([tl(1000), tl(1200)]);
  });

  it("paid by an advance waits for no day, written again too", () => {
    const { account, begin, call, exam, owes } = openClinic();
    call("billing.collect", {
      account,
      amount: tl(2000),
      method: "cash",
      accept: ["over_debt"],
    });
    const encounter = begin();
    const work = { encounter, services: [{ service: exam.id }] };
    call("encounters.close", work);
    call("encounters.reopen", { encounter, reason: "Yanlış" });
    call("encounters.close", work);
    expect(owes()).toBe(-tl(1000));
  });
});

describe("instalments of a plan's work", () => {
  const spread = (count = 4) => {
    const clinic = openClinic();
    const { ayse, call, exam, items, plan, service } = clinic;
    const id = plan(exam, service("Dolgu", 3000));
    call("plans.present", { plan: id });
    const [first, second] = items(id) as [Row, Row];
    call("plans.decide", {
      plan: id,
      items: [first, second].map((item) => ({
        item: item.id,
        decision: "accepted",
      })),
    });
    call("billing.plan.create", {
      client: ayse.id,
      charges: [],
      planItems: [first.id, second.id],
      downPayment: 0,
      count,
      firstDue: "2026-12-30",
      method: null,
    });
    return {
      ...clinic,
      decide: (item: Row, decision: string): void => {
        call("plans.decide", {
          plan: id,
          items: [
            {
              item: item.id,
              decision,
              reason: "Vazgeçti",
              remindOn: "2027-03-01",
            },
          ],
        });
      },
      first,
      second,
      instalments: () =>
        call<{ instalments: Values[] }>("party.account.statement", {
          account: clinic.account,
        }).instalments,
    };
  };

  it("say nothing more once all of them are paid", () => {
    const { account, call, instalments, owes } = spread();
    expect(instalments()).toHaveLength(4);
    call("billing.collect", { account, amount: tl(4000), method: "cash" });
    expect([owes(), instalments()]).toEqual([0, []]);
  });

  it("are done when what is left is given up", () => {
    const { account, call, decide, first, instalments, owes } = spread();
    call("billing.collect", { account, amount: tl(3000), method: "cash" });
    decide(first, "declined");
    expect([owes(), instalments()]).toEqual([0, []]);
  });

  it("written anew after the first is late, are due today at the soonest", () => {
    const { decide, instalments, later, owes, second } = spread(2);
    later(20);
    decide(second, "declined");
    expect(owes()).toBe(tl(1000));
    expect(instalments()).toMatchObject([
      { dueOn: "2026-12-30", open: tl(1000) },
    ]);
  });

  it("follow an agreement changed after the first is late, and stay when nothing changes", () => {
    const { decide, first, later, owes, second } = spread();
    decide(second, "accepted");
    expect(owes()).toBe(tl(4000));
    later(20);
    decide(first, "declined");
    expect(owes()).toBe(tl(3000));
  });
});

describe("a statement", () => {
  it("keeps every row of a day whose plan stands alone", () => {
    const row = {
      id: "1",
      date: DAY,
      document: "instalmentPlan",
      documentId: "p",
      number: "",
      label: "Taksit",
      type: "Taksit",
      description: "",
      debit: 500,
      credit: 0,
      balance: 500,
    };
    const statement = { opening: 0, closing: 500, rows: [row] } as never;
    expect(
      withoutPlanMoves(statement, {
        changesOf: () => [],
        isLive: () => true,
        isMarked: false,
      }).rows
    ).toEqual([row]);
  });
});

describe("a quote", () => {
  it("says a plan's discount as an amount, or by its lines when it is not spread over them", () => {
    const { call, exam, items, plan, service } = openClinic();
    const id = plan(exam, service("Dolgu", 3000));
    call("plans.discount.set", { plan: id, discount: { amount: tl(400) } });
    call("plans.present", { plan: id });
    const quoted = () =>
      call<{ id: string }>("quotes.fromPlan", {
        plan: id,
        validUntil: "2027-01-22",
      });
    expect(quoted().id).toBeTruthy();
    const [first] = items(id) as [Row];
    call("plans.decide", {
      plan: id,
      items: [{ item: first.id, decision: "accepted" }],
    });
    expect(quoted().id).toBeTruthy();
  });
});

describe("a sale without a file", () => {
  it("opens as nobody's", () => {
    const { add, call, list, read } = openClinic();
    const [group] = list("catalog.group").rows as [Row];
    const food = add("catalog.product", {
      name: "Mama",
      group: group.id,
      sale_price: 2_000_000,
      vat_rate: 2000,
    });
    call("stock.receive", { lines: [{ product: food.id, quantity: 100_000 }] });
    call("stock.sell", {
      client: null,
      lines: [{ product: food.id, quantity: 10_000, price: tl(200) }],
      method: "cash",
    });
    const [charge] = read<{ id: string }>("SELECT id FROM practice_charge") as [
      { id: string },
    ];
    expect(call("billing.charge.open", { charge: charge.id })).toMatchObject({
      client: null,
    });
  });
});

describe("a package", () => {
  it("cancelled leaves the calls that are about something else", () => {
    const { add, ayse, call, exam } = openClinic();
    call("followups.add", {
      client: ayse.id,
      dueOn: DAY,
      detail: "Tahlil sonucu",
    });
    const pack = add("services.package", {
      name: "10 seans",
      service: exam.id,
      sessions: 10,
      sale_price: 50_000_000,
      valid_days: null,
    });
    const { id: sale } = call<{ id: string }>("plans.package.sell", {
      client: ayse.id,
      package: pack.id,
    });
    call("plans.package.cancel", { sale, reason: "Taşındı" });
    expect(call("followups.list", {})).toMatchObject({ total: 1 });
  });

  it("cancelled before its price was kept comes back at what its sessions cost", () => {
    const clinic = openClinic();
    const { add, ayse, call, engine, exam, owes } = clinic;
    const pack = add("services.package", {
      name: "10 seans",
      service: exam.id,
      sessions: 10,
      sale_price: 50_000_000,
      valid_days: null,
    });
    const { id: sale } = call<{ id: string }>("plans.package.sell", {
      client: ayse.id,
      package: pack.id,
    });
    expect(sale).toBeTruthy();
    const total = owes();
    call("encounters.close", {
      encounter: clinic.begin(),
      services: [{ service: exam.id }],
    });
    const { right } = call<{ right: string }>("plans.package.cancel", {
      sale,
      reason: "Taşındı",
    });
    expect(owes()).toBeLessThan(total);
    (engine() as PracticeWorld).data.db
      .prepare("UPDATE practice_charge SET full_total = NULL")
      .run();
    call("plans.entitlement.restore", { right });
    expect(owes()).toBe(total);
  });
});

describe("an earlier choice", () => {
  it("of a program that broke is not hidden when an hour comes back", () => {
    const { ayse, book, change, engine, get } = openClinic();
    book();
    const gone = change("party.client", get("party.client", ayse.id), {
      client_status: "deceased",
    });
    (engine() as PracticeWorld).hooks.events.on(
      "practice.appointment.restored",
      () => {
        throw new TypeError("broken");
      }
    );
    expect(() =>
      change("party.client", gone, { client_status: "active" })
    ).toThrow();
  });

  it("leaves the calls that were finished before finished", () => {
    const { ayse, call, change, get } = openClinic();
    call("followups.add", {
      client: ayse.id,
      dueOn: DAY,
      detail: "Tahlil sonucu",
    });
    const [row] = call<{ rows: Row[] }>("followups.list", {}).rows as [Row];
    call("followups.close", { ...versionOf(row), note: "Arandı" });
    const gone = change("party.client", get("party.client", ayse.id), {
      client_status: "deceased",
    });
    change("party.client", gone, { client_status: "active" });
    expect(call("followups.list", {})).toMatchObject({ total: 0 });
  });
});

describe("a new file", () => {
  it("of somebody without a phone, or of one who works here, is opened unasked", () => {
    const { add, call } = openClinic();
    call("party.enroll", { client: { name: "Ali Can" } });
    add("staff.employee", { name: "Zeynep Ak", phone: "0532 444 55 66" });
    call("party.enroll", {
      client: { name: "Zeynep Ak", phone: "0532 444 55 66" },
    });
  });
});
