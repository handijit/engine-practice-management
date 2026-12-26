// A till of years: "Gün sonu yap" and what stands beside it do not slow down with the past.
// Seven years of a clinic of six (`DAYS`); runs with `VOLUME=1` only.
import { StatementSync } from "node:sqlite";

import { describe, expect, it, vi } from "vitest";

import { openPractice, tl } from "../support/practice";
import type { Practice, Row, Values } from "../support/practice";
import {
  copier,
  DAYS,
  dayOf,
  keyed,
  moved,
  WORKS,
  WRITTEN,
} from "../support/years";

/** One in so many works is left open. */
const OPEN = 10;
/**
 * What a screen may take to open (engine document, S17), by the middle one of three goes. A till
 * never counted in seven years reads them all as one open day and comes near it, 292 ms on a quiet
 * machine, with a single go now and then over: no clinic at work leaves its till so, and a count
 * brings the next opening down to some 25 ms. The limit stays where it is.
 */
const SCREEN_MS = 300;

type Till = {
  readonly summary: {
    readonly session: { readonly id: string };
    readonly expected: number;
    readonly movementCount: number;
  };
  readonly comparisons: readonly {
    readonly label: string;
    readonly expected: number;
  }[];
  readonly lines: readonly {
    readonly label: string;
    readonly amount: number;
  }[];
};
type Amount = { readonly amount: number };

/** Fills the days before today with copies of today's work, straight into the tables. */
const fill = (clinic: Practice, isClosedDaily: boolean): void => {
  const raw = clinic.engine().data.db;
  const client = clinic.client("Ayşe Demir");
  const account = clinic.file(client.id).accountId;
  const service = clinic.add("services.service", {
    name: "Muayene",
    sale_price: tl(1000),
  });
  const { id: charge } = clinic.call<Row>("billing.charge.add", {
    client: client.id,
    product: service.id,
    price: tl(1000),
  });
  for (const method of ["cash", "card"])
    clinic.call("billing.collect", { account, amount: tl(300), method });
  clinic.call("treasury.expense", {
    amount: tl(50),
    method: "cash",
    kind: clinic.add("billing.expense-kind", { name: "Sarf" }).id,
  });
  const copy = copier(clinic);
  raw.exec("PRAGMA foreign_keys = OFF; BEGIN");
  copy("practice_charge", `t.id = '${charge}'`, {
    ...WRITTEN,
    id: keyed("id"),
    charged_on: dayOf("charged_on"),
    source_id: "k",
  });
  copy("party_movement", `t.source_id = '${charge}'`, {
    ...WRITTEN,
    id: keyed("id"),
    source_id: keyed("source_id"),
    date: dayOf("date"),
    due_date: dayOf("due_date"),
  });
  raw.exec(
    `INSERT INTO party_open_item (movement_id, account_id, currency, open_amount, side, date, due_date, kind)
     SELECT id, account_id, currency, amount, side, date, due_date, kind FROM party_movement
     WHERE source_type = 'practice.charge' AND source_id <> '${charge}'
       AND CAST(substr(id, -8) AS INTEGER) % ${String(OPEN)} = 0`
  );
  const { id: open } = raw
    .prepare("SELECT id FROM treasury_session")
    .get() as unknown as Row;
  copy("treasury_movement", "t.number IS NOT NULL OR t.kind = 'expense'", {
    ...WRITTEN,
    id: keyed("id"),
    number: "t.number || '-' || k",
    date: dayOf("date"),
    party_movement_id: "NULL",
    // Yesterday was not counted, or no day ever was.
    session_id: isClosedDaily
      ? "CASE WHEN t.session_id IS NULL OR back = 1 THEN t.session_id ELSE substr(t.session_id, 1, 28) || printf('%08d', back) END"
      : "t.session_id",
  });
  if (isClosedDaily)
    copy(
      "treasury_session",
      `t.id = '${open}' AND k > 1`,
      {
        ...WRITTEN,
        id: keyed("id"),
        status: "'closed'",
        opened_at: moved("opened_at"),
        opening_date: dayOf("opening_date"),
        closed_at: moved("opened_at").replace(" days'", " days', '+10 hours'"),
        closing_date: dayOf("opening_date"),
        expected: "0",
        counted: "0",
        difference: "0",
      },
      DAYS,
      "k"
    );
  raw.exec("COMMIT; PRAGMA foreign_keys = ON");
  clinic.engine().services.treasury.rebuildBalances();
};

/** The two sums as a day end meant them first: every charge and every payment since the count. */
const plainly = (clinic: Practice) => {
  const raw = clinic.engine().data.db;
  const { at } = raw
    .prepare(
      "SELECT COALESCE(MAX(closed_at), '') AS at FROM treasury_session WHERE status = 'closed'"
    )
    .get() as { at: string };
  const sum = (sql: string): number =>
    (raw.prepare(sql).get(at) as Amount).amount;
  return {
    unpaid:
      sum(`SELECT COALESCE(SUM(o.open_amount), 0) AS amount FROM practice_charge c
        JOIN party_movement m ON m.source_type = 'practice.charge' AND m.source_id = c.id
          AND m.side = 'debit' AND m.account_id = c.payer_account_id
        JOIN party_open_item o ON o.movement_id = m.id
        WHERE c.created_at > ? AND c.status = 'live' AND c.deleted_at IS NULL`),
    card: sum(`SELECT COALESCE(SUM(m.amount), 0) AS amount FROM treasury_movement m
        JOIN treasury_account a ON a.id = m.account_id AND a.kind = 'pos'
        WHERE m.created_at > ? AND m.party_account_id IS NOT NULL`),
  };
};

const read = (clinic: Practice): Till =>
  clinic.call<{ tills: [Till] }>("treasury.session.read", {}).tills[0];

/** The middle one of three goes. */
const took = (work: () => unknown): number =>
  [1, 2, 3]
    .map(() => {
      const from = performance.now();
      work();
      return performance.now() - from;
    })
    .sort((a, b) => a - b)[1] as number;

describe.each([
  ["counted every day", true],
  ["never counted", false],
])("a till of %s", (_, isClosedDaily) => {
  it("ends its day at once, whatever is behind it", () => {
    const clinic = openPractice();
    fill(clinic, isClosedDaily);

    const till = read(clinic);
    const { card, unpaid } = plainly(clinic);
    const works = (isClosedDaily ? 1 : DAYS) * WORKS;
    expect(till.comparisons).toEqual([{ label: "Kart", expected: card }]);
    expect(till.lines).toEqual([{ label: "Ödenmeyen", amount: unpaid }]);
    expect(card).toBe(tl(300) * (works + 1));
    expect(unpaid).toBe(tl(1000) * Math.floor(works / OPEN) + tl(400));
    expect(till.summary.movementCount).toBe(2 * (works + 1));

    const asked = new Set<string>();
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
    read(clinic);
    vi.restoreAllMocks();
    const raw = clinic.engine().data.db;
    const walks = [...asked]
      .filter((sql) =>
        /treasury_movement|practice_charge|party_movement/u.test(sql)
      )
      .flatMap((sql) =>
        (raw.prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as { detail: string }[])
          .map(({ detail }) => detail)
          // A kind or an account alone is every row of the years.
          .filter((detail) =>
            /^SCAN [mc]\b|\((?:source_type=\?|account_id=\?|party_account_id>\?)\)/u.test(
              detail
            )
          )
      );
    expect(walks).toEqual([]);

    const page =
      (channel: string, input: Values): (() => unknown) =>
      () =>
        clinic.call(channel, input);
    expect({
      dayEnd: took(() => read(clinic)),
      pastDays: took(page("treasury.session.list", { isClosed: true })),
      movements: took(page("treasury.movements", {})),
    }).toSatisfy((times: Readonly<Record<string, number>>) =>
      Object.values(times).every((ms) => ms <= SCREEN_MS)
    );

    const { expected, session } = till.summary;
    const from = performance.now();
    expect(
      clinic.call("treasury.session.close", {
        counts: [{ sessionId: session.id, counted: expected }],
      })
    ).toEqual([{ id: session.id, difference: 0 }]);
    expect(performance.now() - from).toBeLessThan(SCREEN_MS * 2);
    expect(read(clinic)).toMatchObject({ comparisons: [], lines: [] });
  }, 600_000);
});
