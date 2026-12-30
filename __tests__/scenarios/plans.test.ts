import { describe, expect, it } from "vitest";

import { goalTree } from "@handijitcom/engine-practice-management";
import { createPlans } from "../../lib/sqlite/plans";
import { createRights } from "../../lib/sqlite/rights";
import { DAY, openPractice, tl, versionOf } from "../support/practice";
import type { Practice, Row, Values } from "../support/practice";

const price4 = (lira: number): number => lira * 10_000;

/** A clinic with two services and one file; its plan and its items one line away. */
const clinic = () => {
  const practice = openPractice();
  const { add, call, client, list } = practice;
  const service = (name: string, lira: number): Row =>
    add("services.service", {
      name,
      sale_price: price4(lira),
      vat_rate: 1000,
      duration: 30,
    });
  const filling = service("Dolgu", 1500);
  const crown = service("Kron", 6000);
  const ayse = client("Ayşe Yılmaz");
  const plan = (more: Values = {}): Row =>
    add("plans.plan", {
      client: ayse.id,
      title: "Tedavi planı",
      plan_kind: "treatment",
      ...more,
    });
  const item = (of: Row, more: Values = {}): Row =>
    add("plans.item", {
      plan: of.id,
      service: filling.id,
      quantity: 1,
      ...more,
    });
  const events: { readonly type: string }[] = [];
  const { events: bus } = practice.engine().hooks;
  for (const type of [
    "practice.plan.decided",
    "practice.plan_item.done",
    "practice.plan_item.undone",
    "practice.package.sold",
    "practice.package.cancelled",
  ] as const)
    bus.on(type, (event) => {
      events.push(event);
    });
  /** What the program says to a write it does not do. */
  const refusal = (channel: string, input: unknown) => {
    const given = practice.answer<{
      ok: boolean;
      code: string;
      message: string;
      fields: { message: string }[];
    }>(channel, input);
    expect(given.ok).toBe(false);
    return {
      code: given.code,
      message: given.fields[0]?.message ?? given.message,
    };
  };
  return {
    ...practice,
    refusal,
    undo: () => practice.engine().undo.undo(),
    ayse,
    crown,
    events,
    filling,
    item,
    plan,
    planOf: (id: string) => practice.get("plans.plan", id),
    itemsOf: (id: string) =>
      list("plans.item", { filters: { plan: [id] } }).rows,
    accept: (of: Row, ...items: readonly Row[]) =>
      call("plans.decide", {
        plan: of.id,
        items: items.map(({ id }) => ({ item: id, decision: "accepted" })),
      }),
  };
};
type Clinic = ReturnType<typeof clinic>;

const balanceOf = (practice: Pick<Practice, "call">, client: Row) =>
  practice.call<{
    services: { service: string; remaining: number }[];
    rights: {
      granted: number;
      used: number;
      state: string;
      startsOn: string;
      expiresOn: string | null;
      saleId: string | null;
      source: string;
    }[];
  }>("plans.entitlement.balance", { client: client.id });

type Right = {
  id: string;
  saleId: string | null;
  canRemove: boolean;
};
const rightsOf = (practice: Pick<Practice, "call">, client: Row): Right[] =>
  practice.call<{ rights: Right[] }>("plans.entitlement.balance", {
    client: client.id,
  }).rights;

describe("a plan from its first item to its end", () => {
  it("takes the service's price, adds up, and is presented once it has an item", () => {
    const { call, crown, item, plan, planOf, refusal } = clinic();
    const made = plan();
    expect(refusal("plans.present", { plan: made.id }).message).toBe(
      "Önce plana kalem ekleyin."
    );
    item(made, { quantity: 2 });
    item(made, { service: crown.id, discount: tl(500), unit_price: tl(5500) });
    expect(planOf(made.id)).toMatchObject({
      plan_status: "draft",
      total: tl(3000) + tl(5000),
      accepted_total: 0,
    });
    expect(call("plans.present", { plan: made.id })).toEqual({
      status: "presented",
    });
    expect(refusal("plans.present", { plan: made.id }).code).toBe(
      "WRONG_STATUS"
    );
  });

  it("is agreed to and given its hour in one go, whole or not at all", () => {
    const { ayse, call, employee, filling, item, itemsOf, list, ...more } =
      clinic();
    const { plan, planOf, refusal, undo } = more;
    const doctor = employee("Dr. Elif Kaya");
    const made = plan();
    const [one, two] = [item(made), item(made)];
    call("plans.present", { plan: made.id });
    const hour = {
      client: ayse.id,
      service: filling.id,
      staff: doctor.id,
      startsAt: `${DAY}T14:00`,
      planItem: one.id,
      accepts: { plan: made.id, items: [one.id, two.id] },
    };
    const states = () => itemsOf(made.id).map((row) => row["item_status"]);
    const visits = () => list("calendar.appointment").total;
    const before = states();
    // The doctor's hour is taken: the answer is not written either.
    call("calendar.book", {
      ...hour,
      client: more.client("Can Er").id,
      planItem: null,
      accepts: null,
    });
    expect(refusal("calendar.book", hour).code).toBe("CONFLICT");
    expect([states(), planOf(made.id)["plan_status"], visits()]).toEqual([
      before,
      "presented",
      1,
    ]);
    const later = { ...hour, startsAt: `${DAY}T16:00` };
    call("calendar.book", later);
    expect(states()).not.toEqual(before);
    expect([planOf(made.id)["accepted_total"], visits()]).toEqual([
      tl(3000),
      2,
    ]);
    undo();
    expect([states(), visits()]).toEqual([before, 1]);
  });

  it("keeps what each item was told: accepted, put off and declined with their reasons", () => {
    const { call, events, item, plan, planOf, refusal } = clinic();
    const made = plan();
    const [one, two, three] = [item(made), item(made), item(made)];
    const decide = (items: readonly Values[]) => ({ plan: made.id, items });
    expect(
      refusal(
        "plans.decide",
        decide([
          { item: one.id, decision: "postponed", remindOn: "2027-01-10" },
        ])
      ).message
    ).toBe("Nedenini yazın.");
    expect(
      refusal(
        "plans.decide",
        decide([
          {
            item: one.id,
            decision: "declined",
            reason: "Pahalı",
            remindOn: DAY,
          },
        ])
      ).message
    ).toBe("Hatırlatma için ileri bir gün seçin.");
    expect(
      call(
        "plans.decide",
        decide([
          { item: one.id, decision: "accepted" },
          {
            item: two.id,
            decision: "postponed",
            reason: "Bayramdan sonra",
            remindOn: "2027-01-10",
          },
          {
            item: three.id,
            decision: "declined",
            reason: "Pahalı",
            remindOn: "2027-03-01",
          },
        ])
      )
    ).toEqual({ status: "partially_accepted" });
    expect(planOf(made.id)).toMatchObject({
      accepted_total: tl(1500),
      open_total: tl(1500),
    });
    expect(events).toMatchObject([
      { type: "practice.plan.decided", planId: made.id },
    ]);
  });

  it("comes to what was not given up: the list, the paper and the Excel file say the same", () => {
    const at = clinic();
    const { call, crown, item, itemsOf, list, plan, planOf, undo } = at;
    const made = plan();
    const [first, second] = [item(made), item(made, { service: crown.id })];
    const decide = (decision: string, ...items: readonly Row[]) =>
      call("plans.decide", {
        plan: made.id,
        items: items.map(({ id }) => ({
          item: id,
          decision,
          ...(decision === "declined" ? { remindOn: "2027-03-01" } : {}),
        })),
      });
    /** What each place says the plan comes to, in kuruş. */
    const totals = (): unknown[] => {
      const html = call<{ html: string }>("outputs.render", {
        output: "plan",
        record: made.id,
      }).html.replace(/<[^>]+>/gu, " ");
      const printed = /Toplam\s+\(KDV dahil\)\s+([\d.]+),(\d\d)/u.exec(html);
      const sheet = at
        .engine()
        .hooks.dossier.flatMap((sheets) => sheets(at.ayse.id))
        .find(({ name }) => name === "Planlar");
      return [
        planOf(made.id)["total"],
        list("plans.plan").rows[0]?.["total"],
        Number(
          `${printed?.[1]?.replaceAll(".", "") ?? ""}${printed?.[2] ?? ""}`
        ),
        sheet?.rows
          .filter((row) => !row.includes("Vazgeçildi"))
          .reduce((sum, row) => sum + (row.at(-1) as number) * 100, 0),
      ];
    };
    const all = (lira: number) => [1, 2, 3, 4].map(() => tl(lira));
    call("plans.present", { plan: made.id });
    expect(totals()).toEqual(all(7500));
    decide("accepted", second);
    decide("declined", first);
    expect(totals()).toEqual(all(6000));
    // Its own row stays, with what it would have cost.
    expect(itemsOf(made.id)[0]).toMatchObject({
      item_status: "declined",
      total: tl(1500),
    });
    undo();
    expect(totals()).toEqual(all(7500));
    decide("declined", first);
    decide("undecided", first);
    expect(totals()).toEqual(all(7500));
  });

  it("comes to nothing when all of it is given up", () => {
    const { call, item, plan, planOf } = clinic();
    const made = plan();
    const items = [item(made), item(made)];
    call("plans.decide", {
      plan: made.id,
      items: items.map(({ id }) => ({
        item: id,
        decision: "declined",
        remindOn: "2027-03-01",
      })),
    });
    expect(planOf(made.id)).toMatchObject({ total: 0, discount: 0 });
    expect(
      call<{ html: string }>("outputs.render", {
        output: "plan",
        record: made.id,
      }).html.replace(/<[^>]+>/gu, " ")
    ).toMatch(/Toplam\s+\(KDV dahil\)\s+0,00/u);
  });

  it("says why when all of it is declined, and refuses another plan's item", () => {
    const { call, item, plan, planOf, refusal } = clinic();
    const made = plan();
    const other = item(plan({ title: "Öteki plan" }));
    const items = [item(made), item(made)].map(({ id }) => ({
      item: id,
      decision: "declined",
      reason: "Pahalı",
      remindOn: "2027-03-01",
    }));
    expect(call("plans.decide", { plan: made.id, items })).toEqual({
      status: "declined",
    });
    expect(planOf(made.id)["decline_reason"]).toBe("Pahalı");
    expect(
      refusal("plans.decide", {
        plan: made.id,
        items: [{ item: other.id, decision: "accepted" }],
      }).message
    ).toBe("Kalem bu planın değil.");
  });

  it("goes on stage by stage and ends with its last item", () => {
    const { accept, call, events, item, plan, planOf, refusal } = clinic();
    const made = plan();
    const crown = item(made, {
      stages: [{ title: "Ölçü" }, { title: "Prova" }, { title: "Teslim" }],
    });
    expect(refusal("plans.item.advance", { item: crown.id }).code).toBe(
      "WRONG_STATUS"
    );
    accept(made, crown);
    expect(planOf(made.id)["plan_status"]).toBe("accepted");
    const advance = () => call("plans.item.advance", { item: crown.id });
    expect(advance()).toMatchObject({ status: "in_progress", stage: 1 });
    expect(planOf(made.id)["plan_status"]).toBe("in_progress");
    expect(
      refusal("plans.decide", {
        plan: made.id,
        items: [{ item: crown.id, decision: "accepted" }],
      }).code
    ).toBe("WRONG_STATUS");
    advance();
    expect(advance()).toMatchObject({ status: "done", stage: 3 });
    expect(planOf(made.id)).toMatchObject({
      plan_status: "completed",
      open_total: 0,
    });
    expect(events.at(-1)).toMatchObject({
      type: "practice.plan_item.done",
      itemId: crown.id,
      on: DAY,
    });
  });

  it("steps back when what did it is opened again", () => {
    const { accept, engine, events, item, plan, planOf } = clinic();
    const made = plan();
    const one = item(made);
    accept(made, one);
    const plans = createPlans(engine());
    const within = (work: () => unknown) =>
      engine().operations.transaction(work as never);
    within(() => plans.advance(one.id));
    within(() => plans.retreat(one.id));
    expect(planOf(made.id)["plan_status"]).toBe("accepted");
    expect(events.at(-1)).toMatchObject({ type: "practice.plan_item.undone" });
    expect(() => plans.retreat(one.id)).toThrow("Kalem henüz başlamadı.");
  });

  it("is taken back step by step with Geri al", () => {
    const { accept, item, plan, planOf, undo } = clinic();
    const made = plan();
    accept(made, item(made));
    undo();
    expect(planOf(made.id)["plan_status"]).toBe("draft");
  });
});

describe("a plan's card, its items and its goals", () => {
  it("keeps a shown plan as it was shown", () => {
    const { ayse, call, change, client, item, plan, refusal } = clinic();
    const made = plan();
    const one = item(made);
    const values = {
      plan: made.id,
      service: one["service"],
      quantity: 3,
    };
    expect(change("plans.item", one, values)["quantity"]).toBe(3);
    call("plans.present", { plan: made.id });
    expect(
      refusal("plans.item:save", { ...versionOf(one), version: 2, ...values })
        .message
    ).toBe(
      "Sunulan planın kalemi doğrudan değişmez; önce Diğer işlemler'den “Planı değiştir” deyin."
    );
    const card = { title: "Yeni ad", plan_kind: "treatment" };
    const now = call<Row>("plans.plan:get", made.id);
    expect(
      refusal("plans.plan:save", {
        ...versionOf(now),
        ...card,
        client: client("Mehmet Kaya").id,
      }).message
    ).toBe("Planın dosyası değiştirilmez; yeni plan açın.");
    expect(
      refusal("plans.plan:save", {
        ...versionOf(now),
        ...card,
        client: ayse.id,
        valid_to: "2026-12-01",
      }).message
    ).toBe("Geçerlilik bugünden önce olamaz.");
    expect(refusal("plans.plan:remove", versionOf(now)).code).toBe("BLOCKED");
  });

  it("removes an empty plan only, and an item nothing hangs on", () => {
    const { call, item, plan, refusal } = clinic();
    const made = plan();
    const one = item(made);
    expect(refusal("plans.plan:remove", versionOf(made)).message).toBe(
      "Önce kalemlerini ve hedeflerini silin."
    );
    call("plans.item:remove", versionOf(one));
    call("plans.plan:remove", versionOf(made));
    expect(refusal("plans.item:save", { plan: made.id }).code).not.toBe("");
  });

  it("refuses a discount over the amount", () => {
    const { filling, plan, refusal } = clinic();
    expect(
      refusal("plans.item:save", {
        plan: plan().id,
        service: filling.id,
        quantity: 1,
        discount: tl(1501),
      }).message
    ).toBe("İskonto tutardan büyük olamaz.");
  });

  it("holds goals three levels deep, each under its own plan", () => {
    const { add, call, change, plan, refusal } = clinic();
    const made = plan();
    const goal = (text: string, parent: Row | null, of = made): Values => ({
      plan: of.id,
      text,
      level: "long",
      parent: parent?.id ?? null,
      goal_status: "open",
      progress: 0,
    });
    const long = add("plans.goal", goal("Yürüme", null));
    const short = add("plans.goal", goal("Adım atma", long));
    const target = add("plans.goal", goal("Beş adım", short));
    expect(
      refusal("plans.goal:save", goal("Altıncı adım", target)).message
    ).toBe("Hedefler en çok üç düzey olur.");
    expect(
      refusal("plans.goal:save", {
        ...versionOf(long),
        ...goal("Yürüme", short),
      }).message
    ).toBe("Hedef kendi altına taşınamaz.");
    expect(
      refusal("plans.goal:save", goal("Başka", long, plan())).message
    ).toBe("Üst hedef bu planın değil.");
    expect(refusal("plans.goal:remove", versionOf(short)).message).toBe(
      "Önce altındaki hedefleri silin."
    );
    expect(
      change("plans.goal", target, {
        ...goal("Beş adım", short),
        goal_status: "achieved",
      })["progress"]
    ).toBe(100);
    call("plans.goal:remove", { id: target.id, version: 2 });
  });

  it("reads a goal made of others as far as the last ones under it are", () => {
    const { add, call, change, plan } = clinic();
    const made = plan();
    const goal = (text: string, parent: Row | null, progress = 0): Row =>
      add("plans.goal", {
        plan: made.id,
        text,
        level: "long",
        parent: parent?.id ?? null,
        progress,
      });
    const long = goal("Yönerge izler", null, 10);
    const short = goal("İki basamak", long);
    const [, , given] = [80, 71, 0].map((progress, at) =>
      goal(`Hedef ${String(at)}`, short, progress)
    );
    const read = () =>
      call<{ rows: Row[] }>("plans.goal:list", {
        filters: { plan: [made.id] },
      }).rows;
    const progressOf = (of: Row) =>
      read().find(({ id }) => id === of.id)?.["progress"];
    expect([progressOf(long), progressOf(short)]).toEqual([50, 50]);
    change("plans.goal", given as Row, { goal_status: "dropped" });
    expect([progressOf(long), progressOf(short)]).toEqual([76, 76]);
    change("plans.goal", long, { goal_status: "achieved" });
    expect([progressOf(long), progressOf(short)]).toEqual([100, 76]);
    expect(
      goalTree(read()).map(({ goal: { id }, depth, isParent }) => [
        id === long.id,
        depth,
        isParent,
      ])
    ).toEqual([
      [true, 0, true],
      [false, 1, true],
      [false, 2, false],
      [false, 2, false],
      [false, 2, false],
    ]);
  });
});

/** S03 of the engine document: a revision keeps what hangs on the plan. */
describe("a plan's revision", () => {
  it("moves the items that go on and the goals, and keeps the old words", () => {
    const { accept, add, call, item, itemsOf, plan, planOf, refusal } =
      clinic();
    const made = plan();
    const [going, dropped, waiting] = [item(made), item(made), item(made)];
    const long = add("plans.goal", {
      plan: made.id,
      text: "Yürüme",
      level: "long",
      goal_status: "open",
      progress: 10,
    });
    add("plans.goal", {
      plan: made.id,
      text: "Adım",
      level: "short",
      parent: long.id,
      goal_status: "open",
      progress: 0,
    });
    expect(
      refusal("plans.revise", { plan: made.id, reason: "Yeni bulgu" }).code
    ).toBe("WRONG_STATUS");
    accept(made, going);
    call("plans.decide", {
      plan: made.id,
      items: [
        {
          item: dropped.id,
          decision: "declined",
          reason: "Pahalı",
          remindOn: "2027-02-01",
        },
        {
          item: waiting.id,
          decision: "postponed",
          reason: "Bayram",
          remindOn: "2027-02-01",
        },
      ],
    });
    const { id: next } = call<{ id: string }>("plans.revise", {
      plan: made.id,
      reason: "Yeni bulgu",
    });
    expect(planOf(next)).toMatchObject({
      plan_status: "draft",
      revision: 2,
      revision_reason: "Yeni bulgu",
    });
    expect(planOf(made.id)["plan_status"]).toBe("superseded");
    expect(
      itemsOf(next)
        .map(({ id }) => id)
        .sort()
    ).toEqual([going.id, waiting.id].sort());
    expect(itemsOf(made.id)).toHaveLength(3);
    for (const { id } of [made, { id: next }])
      expect(
        call<{ total: number }>("plans.goal:list", { filters: { plan: [id] } })
          .total
      ).toBe(2);
    // The accepted work goes on while the new revision is prepared.
    call("plans.item.advance", { item: going.id });
    expect(planOf(next)["plan_status"]).toBe("draft");
    expect(refusal("plans.present", { plan: made.id }).code).toBe("LOCKED");
    for (const id of [made.id, next])
      expect(
        call<{ rows: { revision: number }[] }>("plans.revisions", {
          plan: id,
        }).rows.map(({ revision }) => revision)
      ).toEqual([2, 1]);
  });
});

describe("the rights of a file", () => {
  const pack = ({ add, filling }: Clinic, more: Values = {}): Row =>
    add("services.package", {
      name: "10 seans",
      service: filling.id,
      sessions: 10,
      valid_days: 90,
      sale_price: price4(12_000),
      vat_rate: 1000,
      ...more,
    });

  it("grants what a package has, for as long as it lasts, and tells who bills it", () => {
    const practice = clinic();
    const { ayse, call, events, refusal } = practice;
    const { id } = pack(practice);
    const sale = call<{ id: string }>("plans.package.sell", {
      client: ayse.id,
      package: id,
    });
    expect(balanceOf(practice, ayse)).toMatchObject({
      services: [{ service: practice.filling.id, remaining: 10 }],
      rights: [
        {
          source: "package",
          saleId: sale.id,
          granted: 10,
          startsOn: DAY,
          expiresOn: "2027-03-21",
        },
      ],
    });
    expect(events.at(-1)).toMatchObject({
      type: "practice.package.sold",
      price: tl(12_000),
    });
    expect(
      refusal("plans.package.sell", {
        client: ayse.id,
        package: id,
        on: "2026-12-23",
      }).message
    ).toBe("Satış ileri bir güne yazılmaz.");
  });

  it("takes a package back whole, or what is left of it", () => {
    const practice = clinic();
    const { ayse, call, engine, events, refusal } = practice;
    const { id } = pack(practice, { valid_days: null });
    const sell = (): { id: string } =>
      call("plans.package.sell", { client: ayse.id, package: id });
    const cancel = (sale: string) =>
      call("plans.package.cancel", { sale, reason: "Taşındı" });
    expect(cancel(sell().id)).toMatchObject({ used: 0, granted: 10 });
    const second = sell();
    createRights(engine().services).use({
      client: ayse.id,
      service: practice.filling.id,
      quantity: 1,
      on: DAY,
      source: { type: "practice.encounter", id: "e1" },
    });
    expect(cancel(second.id)).toMatchObject({ used: 1, granted: 10 });
    expect(events.at(-1)).toMatchObject({
      type: "practice.package.cancelled",
      used: 1,
    });
    expect(
      refusal("plans.package.cancel", { sale: second.id, reason: "Yine" }).code
    ).toBe("WRONG_STATUS");
    expect(
      refusal("plans.package.cancel", { sale: ayse.id, reason: "Yok" }).code
    ).toBe("NOT_FOUND");
    expect(balanceOf(practice, ayse).services).toMatchObject([
      { remaining: 0 },
    ]);
  });

  it("deletes one given by mistake while nobody used it, and puts it back", () => {
    const practice = clinic();
    const { ayse, call, engine, filling, refusal } = practice;
    const grant = (more: Values = {}) =>
      call("plans.entitlement.grant", {
        client: ayse.id,
        service: filling.id,
        source: "report",
        amount: 8,
        from: DAY,
        note: "Rapor 12",
        ...more,
      });
    grant();
    const [{ id: right }] = rightsOf(practice, ayse) as [Right];
    expect(rightsOf(practice, ayse)).toMatchObject([{ canRemove: true }]);
    call("plans.entitlement.remove", { right });
    expect(rightsOf(practice, ayse)).toEqual([]);
    expect(refusal("plans.entitlement.remove", { right }).message).toBe(
      "Bu hak zaten silinmiş."
    );
    call("plans.entitlement.restore", { right });
    expect(rightsOf(practice, ayse)).toMatchObject([
      { granted: 8, startsOn: DAY, expiresOn: null, note: "Rapor 12" },
    ]);
    expect(refusal("plans.entitlement.restore", { right }).message).toBe(
      "Bu hak zaten duruyor."
    );

    const [{ id: back }] = rightsOf(practice, ayse) as [Right];
    createRights(engine().services).use({
      client: ayse.id,
      service: filling.id,
      quantity: 2,
      on: DAY,
      source: { type: "practice.encounter", id: "e1" },
    });
    expect(refusal("plans.entitlement.remove", { right: back }).message).toBe(
      "Bu haktan 2 seans kullanıldı; kullanılmış hak silinmez."
    );
    expect(refusal("plans.entitlement.remove", { right: ayse.id }).code).toBe(
      "NOT_FOUND"
    );
  });

  it("deletes one month of a monthly right, not one a sector's record or a package gave", () => {
    const practice = clinic();
    const { ayse, call, engine, filling, refusal } = practice;
    call("plans.entitlement.grant", {
      client: ayse.id,
      service: filling.id,
      source: "approval",
      amount: 8,
      from: DAY,
      to: "2027-01-31",
      monthly: true,
    });
    const [january] = rightsOf(practice, ayse) as [Right];
    call("plans.entitlement.remove", { right: january.id });
    expect(rightsOf(practice, ayse)).toMatchObject([{ startsOn: DAY }]);
    call("plans.entitlement.restore", { right: january.id });
    expect(rightsOf(practice, ayse)).toMatchObject([
      { startsOn: "2027-01-01", expiresOn: "2027-01-31" },
      { startsOn: DAY },
    ]);

    const rights = createRights(engine().services);
    rights.give({
      client: ayse.id,
      service: filling.id,
      source: "report",
      amount: 4,
      from: "2027-03-01",
      to: null,
      id: "report|service|2027-03",
    });
    const [ofReport] = rightsOf(practice, ayse) as [Right];
    expect(ofReport.canRemove).toBe(false);
    expect(
      refusal("plans.entitlement.remove", { right: ofReport.id }).message
    ).toBe("Bu hak yazıldığı yerden geri alınır.");

    call("plans.package.sell", { client: ayse.id, package: pack(practice).id });
    const sold = rightsOf(practice, ayse).find(
      ({ saleId }) => saleId !== null
    ) as Right;
    expect(sold.canRemove).toBe(false);
    expect(
      refusal("plans.entitlement.remove", { right: sold.id }).message
    ).toBe("Bu hak satılan paketin; paketi iptal edin.");
  });

  it("does not delete one that was closed", () => {
    const practice = clinic();
    const { ayse, call, engine, filling, refusal } = practice;
    call("plans.entitlement.grant", {
      client: ayse.id,
      service: filling.id,
      source: "report",
      amount: 8,
      from: DAY,
    });
    const [{ id: right }] = rightsOf(practice, ayse) as [Right];
    engine().services.entitlement.packages.close(right as never);
    expect(rightsOf(practice, ayse)).toMatchObject([{ canRemove: false }]);
    expect(refusal("plans.entitlement.remove", { right }).message).toBe(
      "Bu hak kapatılmış; silinmez."
    );
  });

  it("puts a package cancelled by mistake back with its charge and its payment day", () => {
    const practice = clinic();
    const { ayse, call } = practice;
    const { id: sale } = call<{ id: string }>("plans.package.sell", {
      client: ayse.id,
      package: pack(practice).id,
      dueOn: "2027-02-01",
    });
    const chargesOf = () =>
      call<{ rows: Values[] }>("billing.charge:list", {
        filters: { client: [ayse.id] },
      }).rows;
    const [charge] = chargesOf() as [Row];
    practice.later(1);
    const { right } = call<{ right: string }>("plans.package.cancel", {
      sale,
      reason: "Yanlış kişi",
    });
    expect(chargesOf()).toMatchObject([{ charge_status: "cancelled" }]);
    call("plans.entitlement.restore", { right });
    expect(rightsOf(practice, ayse)).toMatchObject([
      { saleId: sale, granted: 10, state: "active" },
    ]);
    expect(chargesOf()).toMatchObject([
      { id: charge.id, charge_status: "open", open: tl(12_000) },
    ]);
    expect(call("billing.charge.open", { charge: charge.id })).toMatchObject({
      debts: [{ dueOn: "2027-02-01" }],
    });
  });

  it("gives a monthly right each month of its own", () => {
    const practice = clinic();
    const { ayse, call, filling, refusal } = practice;
    const grant = {
      client: ayse.id,
      service: filling.id,
      source: "report",
      amount: 8,
      from: "2026-12-10",
      to: "2027-02-15",
      monthly: true,
    };
    expect(call("plans.entitlement.grant", grant)).toMatchObject({ count: 3 });
    expect(
      balanceOf(practice, ayse).rights.map(({ startsOn, expiresOn }) => [
        startsOn,
        expiresOn,
      ])
    ).toEqual([
      ["2027-02-01", "2027-02-15"],
      ["2027-01-01", "2027-01-31"],
      ["2026-12-10", "2026-12-31"],
    ]);
    for (const [wrong, message] of [
      [{ to: null }, "Aylık hakkın bitiş günü yazılır."],
      [{ to: "2026-12-01" }, "Bitiş başlangıçtan önce olamaz."],
      [{ to: "2030-12-10" }, "Aylık hak en çok üç yıl için yazılır."],
    ] as const)
      expect(
        refusal("plans.entitlement.grant", { ...grant, ...wrong }).message
      ).toBe(message);
    expect(
      call("plans.entitlement.grant", { ...grant, monthly: false, to: null })
    ).toMatchObject({ count: 1 });
  });
});

describe("sessions given within the rights of a file", () => {
  it("stop each month where its right ends, those already given counted", () => {
    const { ayse, call, employee, filling, refusal } = clinic();
    const elif = employee("Elif Demir");
    call("plans.entitlement.grant", {
      client: ayse.id,
      service: filling.id,
      source: "report",
      amount: 3,
      from: "2027-01-01",
      to: "2027-02-28",
      monthly: true,
    });
    const series = {
      client: ayse.id,
      service: filling.id,
      staff: elif.id,
      from: "2027-01-04",
      until: "2027-02-28",
      time: "10:00",
      weekdays: [1, 3],
      withinRights: true,
    };
    const daysOf = (question: object) =>
      call<{ booked: { startsAt: string }[] }>(
        "calendar.bookSeries",
        question
      ).booked.map(({ startsAt }) => startsAt.slice(0, 10));
    expect(daysOf(series)).toEqual([
      "2027-01-04",
      "2027-01-06",
      "2027-01-11",
      "2027-02-01",
      "2027-02-03",
      "2027-02-08",
    ]);
    expect(daysOf({ ...series, time: "14:00" })).toEqual([]);
    expect(
      refusal("calendar.bookSeries", { ...series, client: null })
    ).toMatchObject({ message: "Dosyayı seçin." });
    expect(
      daysOf({ ...series, time: "15:00", withinRights: false, count: 1 })
    ).toEqual(["2027-01-04"]);
  });
});

describe("what a plan adds to the file it is of", () => {
  it("stands in its history, its summary and its sheets, and keeps it from destruction", () => {
    const { accept, ayse, call, item, plan } = clinic();
    const made = plan();
    accept(made, item(made));
    expect(
      call<{ rows: { kind: string }[] }>("party.timeline", {
        client: ayse.id,
      }).rows.map(({ kind }) => kind)
    ).toContain("plan");
    expect(call("party.open", { client: ayse.id })).toMatchObject({
      plans: [{ id: made.id, status: "accepted" }],
      rights: [],
    });
  });

  it("goes to the ones who stay when its doctor leaves", () => {
    const { call, employee, plan, planOf } = clinic();
    const elif = employee("Elif Demir");
    const can = employee("Can Ak");
    const made = plan({ staff: elif.id });
    call("staff.handover.run", {
      staff: elif.id,
      targets: [can.id],
      leftOn: DAY,
    });
    expect(planOf(made.id)["staff"]).toBe(can.id);
  });
});

it("takes an item off a plan being prepared, and puts it back", () => {
  const { add, answer, call, client, list } = openPractice();
  const service = add("services.service", {
    name: "Dolgu",
    sale_price: 30_000_000,
    vat_rate: 1000,
    duration: 30,
  });
  const ayse = client("Ayşe Demir");
  const plan = add("plans.plan", { client: ayse.id, title: "Plan" });
  const item = add("plans.item", {
    plan: plan.id,
    service: service.id,
    quantity: 1,
  });
  const rows = () => list("plans.item", { filters: { plan: [plan.id] } }).rows;
  const gone = call<{ version: number }>("plans.item:remove", {
    id: item.id,
    version: item.version,
  });
  expect(rows()).toHaveLength(0);
  call("plans.item:restore", { id: item.id, version: gone.version });
  expect(rows()).toMatchObject([{ service_name: "Dolgu" }]);
  // Once it is agreed the plan is prepared again, and the item stays while it is in instalments.
  call("plans.present", { plan: plan.id });
  call("plans.decide", {
    plan: plan.id,
    items: [{ item: item.id, decision: "accepted" }],
  });
  call("billing.plan.create", {
    client: ayse.id,
    planItems: [item.id],
    count: 2,
    firstDue: "2027-06-01",
  });
  call("plans.revise", { plan: plan.id, reason: "Fiyat" });
  const moved = call<{ version: number; charged: number; total: number }>(
    "plans.item:get",
    item.id
  );
  expect(moved.charged).toBe(moved.total);
  expect(
    answer<{ message: string }>("plans.item:remove", {
      id: item.id,
      version: moved.version,
    }).message
  ).toContain("taksitlere yazılmış");
});
