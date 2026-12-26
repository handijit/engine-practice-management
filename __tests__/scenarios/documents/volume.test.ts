// The lists of the invoices and the quotes of many years: every filter and every order they have,
// from the records' own definitions. Runs with `VOLUME=1` only; `LIST_TIMES` names a file for what
// each took.
import { appendFileSync } from "node:fs";

import { INVOICE, QUOTE } from "@handijitcom/engine-practice-management";
import { expect, it } from "vitest";

import { DAY, openPractice, tl } from "../../support/practice";
import type { Practice, Row, Values } from "../../support/practice";
import {
  copier,
  DAYS,
  dayOf,
  keyed,
  moved,
  WRITTEN,
} from "../../support/years";

/** What a list may take to open (engine document, S17), by the middle one of three goes. */
const SCREEN_MS = 300;
/** Papers of a day: nine in ten of them are written, some 63.000 in seven years. */
const INVOICES_A_DAY = 27;
const QUOTES_A_DAY = 8;
const PEOPLE = 9000;

const NAME = `'Kişi ' || (k % ${String(PEOPLE)}) || ' Demir'`;

const fill = (clinic: Practice) => {
  const { add, call } = clinic;
  const raw = clinic.engine().data.db;
  const copy = copier(clinic);
  const client = clinic.client("Ayşe Demir").id;
  const { accountId: account } = clinic.file(client);
  const service = add("services.service", {
    name: "Muayene",
    sale_price: tl(1000),
  }).id;

  const invoice = (): Row => {
    const charge = call<Row>("billing.charge.add", {
      client,
      product: service,
      price: tl(1000),
    }).id;
    const draft = call<Row>("billing.invoice.draft", {
      account,
      charges: [charge],
    });
    return draft;
  };
  const issue = ({ id, version }: Row): string =>
    call<Row>("billing.invoice.issue", { invoice: id, version }).id;
  /** One in twenty is a draft, one in twenty cancelled; some have no e-document yet. */
  const draft = invoice().id;
  const issued = issue(invoice());
  const cancelled = issue(invoice());
  call("billing.invoice.cancel", { invoice: cancelled });
  const returned = issue(invoice());
  // Given back on a later day, it is a paper of its own.
  clinic.later(1);
  const givenBack = call<Row>("billing.invoice.return", {
    invoice: returned,
    reason: "Yanlış",
  }).id;

  const quote = (): { plan: string; quote: string } => {
    const plan = add("plans.plan", {
      client,
      title: "Plan",
      plan_kind: "treatment",
    }).id;
    add("plans.item", { plan, service, quantity: 1 });
    return {
      plan,
      quote: call<Row>("quotes.fromPlan", {
        plan,
        validUntil: "2027-01-05",
        note: "",
      }).id,
    };
  };
  const waiting = quote();
  const accepted = quote();
  call("quotes.accept", { quote: accepted.quote });

  raw.exec("PRAGMA foreign_keys = OFF; BEGIN");
  const papers = (
    id: string,
    kind: number,
    [every, at]: readonly [number, number],
    aDay: number,
    more: Readonly<Record<string, string>> = {}
  ): void => {
    // Each kind of paper has its own place among the numbers, so an id is given once.
    const key = `(k * 10 + ${String(kind)})`;
    const count = Math.floor((DAYS * aDay) / every);
    const back = `((k - 1) * ${String(every)} + ${String(at)}) / ${String(aDay)} + 1`;
    copy(
      "commercialdocument_document",
      `t.id = '${id}'`,
      {
        ...WRITTEN,
        id: keyed("id", key),
        number: `CASE WHEN t.number IS NULL THEN NULL ELSE t.number || '-' || ${key} END`,
        date: dayOf("date"),
        due_date: dayOf("due_date"),
        valid_until: dayOf("valid_until"),
        finalized_at: moved("finalized_at"),
        party_name: NAME,
        payable_amount: "t.payable_amount + k",
        ...more,
      },
      count,
      back
    );
    copy(
      "commercialdocument_event",
      `t.document_id = '${id}'`,
      {
        ...WRITTEN,
        id: keyed("id", key),
        document_id: keyed("document_id", key),
        date: dayOf("date"),
      },
      count,
      back
    );
    copy(
      "commercialdocument_line",
      `t.document_id = '${id}'`,
      {
        ...WRITTEN,
        id: keyed("id", key),
        document_id: keyed("document_id", key),
        origin_id: keyed("origin_id", key),
        finalized_at: moved("finalized_at"),
      },
      count,
      back
    );
  };
  const written = {
    edocument_number: `CASE WHEN k % 50 = 0 THEN NULL
      ELSE 'ABC2026' || printf('%09d', k) END`,
  };
  papers(draft, 1, [20, 0], INVOICES_A_DAY);
  papers(cancelled, 2, [20, 1], INVOICES_A_DAY, written);
  papers(returned, 3, [40, 2], INVOICES_A_DAY, written);
  papers(givenBack, 0, [40, 2], INVOICES_A_DAY, written);
  papers(issued, 4, [8, 3], INVOICES_A_DAY, written);
  papers(issued, 5, [8, 4], INVOICES_A_DAY, written);
  papers(issued, 6, [8, 5], INVOICES_A_DAY, written);
  papers(issued, 7, [8, 6], INVOICES_A_DAY, written);
  papers(issued, 8, [8, 7], INVOICES_A_DAY, written);
  papers(issued, 9, [8, 7], INVOICES_A_DAY, written);
  for (const [each, kind] of [
    [waiting, 1],
    [accepted, 2],
  ] as const) {
    const key = `(k * 10 + ${String(kind)})`;
    papers(each.quote, kind, [2, kind], QUOTES_A_DAY, {
      origin_id: keyed("origin_id", key),
    });
    copy(
      "practice_plan",
      `t.id = '${each.plan}'`,
      { ...WRITTEN, id: keyed("id", key) },
      (DAYS * QUOTES_A_DAY) / 2,
      `(k - 1) / ${String(QUOTES_A_DAY / 2)} + 1`
    );
  }
  raw.exec("COMMIT; PRAGMA foreign_keys = ON");
  return { plan: waiting.plan };
};

type List = {
  readonly columns: readonly {
    readonly field: string;
    readonly sortable?: boolean;
  }[];
  readonly filters?: readonly { readonly id: string }[];
};

it("lists the invoices and the quotes at once, whatever is asked", () => {
  const clinic = openPractice();
  const { plan } = fill(clinic);
  const week = { from: "2026-12-01", to: DAY };
  /** What each filter is asked for; a filter with no line here fails the test. */
  const ASKED: Readonly<Record<string, Readonly<Record<string, unknown[]>>>> = {
    "billing.invoice": {
      date: [week, { from: "2010-01-01", to: DAY }],
      status: [["final"], ["draft"], ["cancelled"], ["closed"]],
      type: [["sales_invoice"], ["sales_return"]],
      "no-e-document": [true, false],
    },
    "quotes.quote": {
      plan: [[plan]],
      date: [week, { from: "2010-01-01", to: DAY }],
      decision: [
        ["waiting"],
        ["accepted"],
        ["rejected"],
        ["replaced"],
        ["expired"],
      ],
    },
  };
  /** The filters whose values asked for here part the list among them. */
  const WHOLE = new Set(["status", "type", "no-e-document", "decision"]);
  const slow: string[] = [];
  for (const { channel, list } of [INVOICE, QUOTE] as unknown as {
    channel: string;
    list: List;
  }[]) {
    const ask = (name: string, query: Values): number => {
      let total = 0;
      const ms = [1, 2, 3].map(() => {
        const from = performance.now();
        ({ total } = clinic.list(channel, { limit: 50, ...query }));
        return performance.now() - from;
      });
      const [, middle = 0] = ms.toSorted((a, b) => a - b);
      const line = `${channel} (${name}): ${middle.toFixed(0)} ms, ${String(total)}`;
      if (process.env["LIST_TIMES"] !== undefined)
        appendFileSync(process.env["LIST_TIMES"], `${line}\n`);
      if (middle > SCREEN_MS) slow.push(line);
      return total;
    };
    const orders = list.columns
      .filter(({ sortable }) => sortable !== false)
      .flatMap(({ field }) =>
        ["asc", "desc"].map((direction) => ({ field, direction }))
      );
    const everything = ask("açılış", {});
    ask("arama", { search: "kişi 321" });
    ask("bulunmayan arama", { search: "kimse yok" });
    for (const sort of orders) {
      const name = `${sort.field} ${sort.direction}`;
      ask(name, { sort });
      ask(`${name}, 100. sayfa`, { sort, cursor: "5000" });
    }
    const asked = ASKED[channel] as Readonly<Record<string, unknown[]>>;
    expect((list.filters ?? []).map(({ id }) => id)).toEqual(
      Object.keys(asked)
    );
    for (const [id, values] of Object.entries(asked)) {
      const found = values.map((value) => {
        const name = `${id} ${JSON.stringify(value).slice(0, 40)}`;
        const filters = { [id]: value };
        for (const sort of orders)
          ask(`${name}, ${sort.field} ${sort.direction}`, { filters, sort });
        return ask(name, { filters });
      });
      // Its values between them name every paper once.
      if (WHOLE.has(id))
        expect(found.reduce((sum, each) => sum + each, 0)).toBe(everything);
    }
  }
  expect(slow).toEqual([]);
}, 1_800_000);
