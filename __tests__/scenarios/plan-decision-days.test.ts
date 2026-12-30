// "Plan kabulü": what was shown, agreed to and given up stands on its own day, and a month gone by
// says for good what it said.
import { practiceReports } from "@handijitcom/engine-practice-management";
import { initialValues } from "@handijitcom/report";
import { describe, expect, it } from "vitest";

import { WITHOUT_DISCOUNTS } from "../support/before";
import { openPractice, tl, versionOf } from "../support/practice";
import type { Row, Values } from "../support/practice";

const REPORT = practiceReports(String).find(
  ({ id }) => id === "plan-decisions"
) as never;
const FIGURES = [
  "offered",
  "amount",
  "accepted",
  "accepted_amount",
  "postponed",
  "declined",
  "given_up_amount",
] as const;
type Figures = Partial<Record<(typeof FIGURES)[number], number>>;

/** The clinic opens on 22 December 2026; a month is said by its first letters ("2027-01"). */
const open = () => {
  const clinic = openPractice();
  const { add, call, later, list } = clinic;
  const service = add("services.service", {
    name: "Dolgu",
    sale_price: 10_000_000,
    vat_rate: 1000,
    duration: 30,
  });
  const ayse = clinic.client("Ayşe Yılmaz");
  const plan = (title = "Tedavi planı"): string =>
    add("plans.plan", { client: ayse.id, title, plan_kind: "treatment" }).id;
  const item = (of: string, lira: number, more: Values = {}): Row =>
    add("plans.item", {
      plan: of,
      service: service.id,
      quantity: 1,
      unit_price: tl(lira),
      ...more,
    });
  const decide = (of: string, decision: string, ...items: Row[]): void => {
    call("plans.decide", {
      plan: of,
      items: items.map(({ id }) => ({
        item: id,
        decision,
        ...(decision === "accepted" || decision === "undecided"
          ? {}
          : { reason: "Fiyat", remindOn: "2029-01-01" }),
      })),
    });
  };
  const rows = (filters: Values = {}): Values[] =>
    call<{ rows: { values: Values }[] }>("dashboard.report.page", {
      id: "plan-decisions",
      request: {
        filters: {
          ...initialValues(REPORT, "2026-12-22"),
          period: { from: "2026-01-01", to: "2029-12-31" },
          ...filters,
        },
        limit: 200,
      },
    }).rows.map(({ values }) => values);
  /** What a month says, its zeros left out. */
  const month = (of: string): Figures => {
    const given = rows().filter(({ date }) => String(date).startsWith(of));
    return Object.fromEntries(
      FIGURES.map((key): [string, number] => [
        key,
        given.reduce((sum, row) => sum + (row[key] as number), 0),
      ]).filter(([, sum]) => sum !== 0)
    );
  };
  return {
    ...clinic,
    ayse,
    decide,
    item,
    month,
    plan,
    rows,
    service,
    itemsOf: (of: string): Row[] =>
      list("plans.item", { filters: { plan: [of] } }).rows,
    revise: (of: string): string =>
      call<{ id: string }>("plans.revise", { plan: of, reason: "Fiyat" }).id,
    present: (of: string): unknown => call("plans.present", { plan: of }),
    nextMonth: (): void => later(30),
  };
};
const SHOWN: Figures = { offered: 1, amount: tl(1000) };
const AGREED: Figures = { accepted: 1, accepted_amount: tl(1000) };

describe("a month of the plans' report", () => {
  it("keeps what was agreed to when it is given up later, and when that is taken back", () => {
    const { decide, item, month, nextMonth, plan, present } = open();
    const of = plan();
    const one = item(of, 1000);
    present(of);
    decide(of, "accepted", one);
    const december = { ...SHOWN, ...AGREED };
    expect(month("2026-12")).toEqual(december);
    nextMonth();
    decide(of, "declined", one);
    const january = { declined: 1, given_up_amount: tl(1000) };
    expect([month("2026-12"), month("2027-01")]).toEqual([december, january]);
    nextMonth();
    decide(of, "accepted", one);
    expect(["2026-12", "2027-01", "2027-02"].map(month)).toEqual([
      december,
      january,
      { declined: -1, given_up_amount: -tl(1000) },
    ]);
  });

  it("says a yes on the day it was said, not on the day the plan was shown", () => {
    const { decide, item, month, nextMonth, plan, present } = open();
    const of = plan();
    const [one, other] = [item(of, 1000), item(of, 2000)];
    present(of);
    nextMonth();
    decide(of, "accepted", one);
    decide(of, "postponed", other);
    expect([month("2026-12"), month("2027-01")]).toEqual([
      { offered: 2, amount: tl(3000) },
      { ...AGREED, postponed: 1 },
    ]);
  });

  it("says nothing of a slip of the hand, and gives up nothing nobody agreed to", () => {
    const { decide, item, month, nextMonth, plan, present } = open();
    const of = plan();
    const one = item(of, 1000);
    present(of);
    nextMonth();
    decide(of, "accepted", one);
    decide(of, "declined", one);
    expect(month("2027-01")).toEqual({ declined: 1 });
    decide(of, "undecided", one);
    expect(month("2027-01")).toEqual({});
    decide(of, "declined", one);
    nextMonth();
    decide(of, "accepted", one);
    expect([month("2027-01"), month("2027-02")]).toEqual([
      { declined: 1 },
      { ...AGREED, declined: -1 },
    ]);
    // Given up and agreed to again on one day, nothing of that day is left either.
    nextMonth();
    decide(of, "declined", one);
    decide(of, "accepted", one);
    expect(month("2027-03")).toEqual({});
    // A yes written by mistake is taken off the day it is taken back.
    decide(of, "undecided", one);
    expect([month("2027-02"), month("2027-03")]).toEqual([
      { ...AGREED, declined: -1 },
      { accepted: -1, accepted_amount: -tl(1000) },
    ]);
  });

  it("writes a discount agreed on later as its difference, and gives up what is left", () => {
    const { call, decide, item, month, nextMonth, plan, present } = open();
    const of = plan();
    const one = item(of, 1000);
    present(of);
    decide(of, "accepted", one);
    nextMonth();
    call("plans.discount.set", { plan: of, discount: { rate: 1000 } });
    expect([month("2026-12"), month("2027-01")]).toEqual([
      { ...SHOWN, ...AGREED },
      { accepted_amount: -tl(100) },
    ]);
    call("plans.discount.set", { plan: of, discount: null });
    expect(month("2027-01")).toEqual({});
    call("plans.discount.set", { plan: of, discount: { rate: 1000 } });
    nextMonth();
    decide(of, "declined", one);
    expect(month("2027-02")).toEqual({
      declined: 1,
      given_up_amount: tl(900),
    });
  });

  it("is not changed by the plan's next version, which counts nothing twice", () => {
    const at = open();
    const { change, decide, get, item, month, nextMonth, revise } = at;
    const of = at.plan();
    const [kept, dearer] = [item(of, 1000), item(of, 2000)] as [Row, Row];
    at.present(of);
    decide(of, "accepted", kept, dearer);
    const december = {
      offered: 2,
      amount: tl(3000),
      accepted: 2,
      accepted_amount: tl(3000),
    };
    nextMonth();
    const next = revise(of);
    change("plans.item", get("plans.item", dearer.id), {
      unit_price: tl(2500),
    });
    item(next, 400);
    // It is being prepared: nobody was shown anything yet.
    expect([month("2026-12"), month("2027-01")]).toEqual([december, {}]);
    at.present(next);
    expect([month("2026-12"), month("2027-01")]).toEqual([
      december,
      { offered: 1, amount: tl(900) },
    ]);
    nextMonth();
    decide(next, "accepted", dearer);
    expect([month("2026-12"), month("2027-02")]).toEqual([
      december,
      { accepted_amount: tl(500) },
    ]);
  });

  it("says an item taken out of the plan as given up that day, and puts it back", () => {
    const at = open();
    const { call, decide, get, item, month, nextMonth, revise } = at;
    const of = at.plan();
    const [one, other] = [item(of, 1000), item(of, 2000)] as [Row, Row];
    // Nobody saw it: it leaves nothing behind.
    const unseen = item(of, 50);
    call("plans.item:remove", versionOf(unseen));
    at.present(of);
    decide(of, "accepted", one, other);
    nextMonth();
    revise(of);
    call("plans.item:remove", versionOf(get("plans.item", one.id)));
    const december = {
      offered: 2,
      amount: tl(3000),
      accepted: 2,
      accepted_amount: tl(3000),
    };
    expect([month("2026-12"), month("2027-01")]).toEqual([
      december,
      { declined: 1, given_up_amount: tl(1000) },
    ]);
    expect(at.rows().find(({ declined }) => declined === 1)).toMatchObject({
      decision: "Vazgeçildi",
      reason: "Plandan çıkarıldı",
    });
    const [taken] = at.read<Row>(
      `SELECT id, version FROM practice_plan_item WHERE id = '${one.id}'`
    );
    call("plans.item:restore", versionOf(taken as Row));
    expect([month("2026-12"), month("2027-01")]).toEqual([december, {}]);
  });
});

/** The report as it was read before the days were kept. */
const BEFORE_SQL = `SELECT i.id AS id, p.presented_on AS date, i.status AS status,
    i.reason AS reason, p.staff_id AS staff_id, i.service_id AS service_id, 1 AS offered,
    i.unit_price * i.quantity - i.discount AS amount,
    i.status IN ('accepted', 'in_progress', 'done') AS accepted,
    CASE WHEN i.status IN ('accepted', 'in_progress', 'done')
      THEN i.unit_price * i.quantity - i.discount ELSE 0 END AS accepted_amount,
    i.status = 'postponed' AS postponed, i.status IN ('declined', 'cancelled') AS declined,
    0 AS given_up_amount
  FROM practice_plan_item i JOIN practice_plan p ON p.id = i.plan_id AND p.deleted_at IS NULL
    AND p.presented_on IS NOT NULL AND p.status <> 'superseded'
  WHERE i.deleted_at IS NULL ORDER BY i.id`;

it("a file of before says of every month what it said", () => {
  const at = open();
  const { call, decide, engine, item, nextMonth, plan, present, read } = at;
  const first = plan();
  const [agreed, waits, no, done, unasked] = [
    item(first, 1000, { discount: tl(50) }),
    item(first, 2000),
    item(first, 3000),
    item(first, 4000),
    item(first, 5000),
  ] as [Row, Row, Row, Row, Row];
  present(first);
  decide(first, "accepted", agreed, done, no);
  call("plans.item.advance", { item: done.id });
  nextMonth();
  decide(first, "postponed", waits);
  decide(first, "declined", no);
  const second = plan("İkinci");
  item(second, 600);
  present(second);
  at.revise(second);
  const third = plan("Üçüncü");
  const gone = item(third, 700);
  present(third);
  decide(third, "accepted", gone);
  present(at.revise(third));
  item(plan("Hazırlanan"), 800);
  const before = read<Values>(BEFORE_SQL);
  expect(before.map(({ status }) => status).sort()).toEqual([
    "accepted",
    "accepted",
    "declined",
    "done",
    "planned",
    "postponed",
  ]);
  engine().db.raw.exec(`${WITHOUT_DISCOUNTS}
    ALTER TABLE practice_encounter DROP COLUMN supplies_json;
    ALTER TABLE practice_encounter DROP COLUMN cancelled_on;
    ALTER TABLE practice_charge DROP COLUMN full_total;
    UPDATE practice_schema SET version = 8`);
  at.restart();
  expect(
    read<Values>(`SELECT plan_item_id AS id, changed_on AS date, status, reason, staff_id,
        service_id, offered, offered_amount AS amount, accepted, accepted_amount, postponed,
        declined, given_up_amount
      FROM practice_plan_item_decision_day ORDER BY plan_item_id`)
  ).toEqual(before);
  expect(at.rows()).toHaveLength(before.length);
  // And from then on a change is of its own day.
  const december = at.month("2026-12");
  nextMonth();
  decide(first, "declined", agreed);
  decide(first, "accepted", no, unasked);
  expect(at.month("2026-12")).toEqual(december);
  expect(at.month("2027-02")).toEqual({
    accepted: 2,
    accepted_amount: tl(8000),
    given_up_amount: tl(950),
  });
});

it("a person destroyed leaves no day of their plans", async () => {
  const at = open();
  const of = at.plan();
  const one = at.item(of, 1000);
  at.present(of);
  // A treatment that goes on holds the file.
  at.decide(of, "declined", one);
  const kept = () => at.read("SELECT id FROM practice_plan_item_decision_day");
  expect(kept()).toHaveLength(1);
  const { items } = await at.engine().privacy.disposal.execute({
    reason: "request",
    items: [
      {
        subject: "party.contact",
        id: at.ayse["contact_id"] as string,
        method: "delete",
      },
    ],
  });
  expect(items[0]).toMatchObject({ outcome: "done" });
  expect(kept()).toEqual([]);
});
