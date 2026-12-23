import { describe, expect, it } from "vitest";

import { DAY, openPractice, tl, versionOf } from "../support/practice";
import type { Practice, Row, Values } from "../support/practice";

type Listed = { readonly rows: Row[]; readonly total: number };
type Sheet = { readonly name: string; readonly rows: readonly unknown[] };

const times = <T>(count: number, make: (at: number) => T): T[] =>
  Array.from({ length: count }, (_, at) => make(at));
/** The rows of a list read page by page, as a screen's "Daha fazla göster" does. */
const pages = (
  clinic: Practice,
  channel: string,
  input: Values,
  limit: number
): Listed => {
  const rows: Row[] = [];
  for (;;) {
    const page = clinic.call<Listed>(channel, {
      ...input,
      limit,
      offset: rows.length,
    });
    rows.push(...page.rows);
    if (page.rows.length === 0 || rows.length >= page.total)
      return { rows, total: page.total };
  }
};
const distinct = (rows: readonly Row[]): number =>
  new Set(rows.map(({ id }) => id)).size;

// A list that grows with the years is never cut without a word: a screen reads it a page at a time,
// a file, a paper or a sum reads it whole.
describe("a list longer than one read", () => {
  it("of a person's forms and policies is read on, and goes whole into their file", () => {
    const clinic = openPractice();
    const client = clinic.client("Zeynep Demir");
    const { id } = clinic.call<{ id: string }>("forms.template.fields.save", {
      code: "gunluk",
      name: "Günlük",
      kind: "scale",
      fields: [
        {
          code: "uyku",
          label: "Uyku",
          kind: "number",
          decimals: 0,
          required: false,
        },
      ],
    });
    const form = clinic.get("forms.template", id);
    clinic.call("forms.template.publish", versionOf(form));
    const target = { type: "practice.client", id: client.id };
    times(1_001, () =>
      clinic.call("forms.response.start", {
        template: form.id,
        owner: target,
        target,
      })
    );
    const ask = { client: client.id };
    const { rows, total } = pages(clinic, "forms.response.list", ask, 400);
    expect([rows.length, distinct(rows), total]).toEqual([1_001, 1_001, 1_001]);
    const of = (template: string) =>
      clinic.call<Listed>("forms.response.list", { ...ask, template }).total;
    expect([of(form.id), of(client.id)]).toEqual([1_001, 0]);
    expect(
      clinic.call<{ rows: unknown[]; hasMore: boolean }>("party.timeline", {
        ...ask,
        limit: 1_200,
      })
    ).toMatchObject({ hasMore: false });

    const { account_id } = clinic.institution("Güven Sigorta");
    times(501, (at) =>
      clinic.add("party.coverage", {
        client: client.id,
        institution: account_id,
        policy_no: `POL-${String(at)}`,
      })
    );
    const { tables } = clinic.call<{ tables: Sheet[] }>("outputs.excel", {
      output: "client-card",
      record: client.id,
    });
    const sheet = (name: string) =>
      tables.find((table) => table.name === name)?.rows;
    expect(sheet("Formlar")).toHaveLength(1_001);
    expect(sheet("Poliçeler")).toHaveLength(501);
  });

  it("of whom to call goes whole onto the paper", () => {
    const clinic = openPractice();
    times(501, (at) =>
      clinic.call("followups.add", {
        client: clinic.client(`Danışan ${String(at)}`).id,
        dueOn: DAY,
        detail: "Aranacak",
      })
    );
    const { html } = clinic.call<{ html: string }>("outputs.render", {
      output: "call-list",
      record: DAY,
    });
    expect(html).toContain("ARANACAK 501 KİŞİ");
  });

  it("of what an invoice may be written of has the charges no invoice names", () => {
    const clinic = openPractice();
    const client = clinic.client("Zeynep Demir");
    const account = clinic.file(client.id).accountId;
    const exam = clinic.add("services.service", {
      name: "Muayene",
      sale_price: 10_000_000,
      vat_rate: 1000,
      duration: 30,
    });
    const charges = times(
      502,
      () =>
        clinic.call<{ id: string }>("billing.charge.add", {
          client: client.id,
          product: exam.id,
          price: tl(100),
        }).id
    );
    const waiting = () =>
      clinic.call<{ charge: string }[]>("billing.invoice.waiting", { account });
    expect(waiting()).toHaveLength(502);
    const { id, version } = clinic.call<{ id: string; version: number }>(
      "billing.invoice.draft",
      { account, charges: charges.slice(0, 100) }
    );
    clinic.call("billing.invoice.issue", { invoice: id, version });
    expect(new Set(waiting().map(({ charge }) => charge))).toEqual(
      new Set(charges.slice(100))
    );
  });

  it("of the closed days leaves out the open one, and is read on", () => {
    const clinic = openPractice();
    const till = () =>
      clinic.call<{
        tills: { summary: { expected: number; session: { id: string } } }[];
      }>("treasury.session.read", {}).tills[0]?.summary as {
        expected: number;
        session: { id: string };
      };
    const closed = times(3, () => {
      const { expected, session } = till();
      clinic.call("treasury.session.close", {
        counts: [{ sessionId: session.id, counted: expected }],
      });
      clinic.later(1);
      return session.id;
    });
    const list = (input: Values) =>
      pages(clinic, "treasury.session.list", input, 2);
    const newest = [...closed].reverse();
    expect(list({ isClosed: true }).rows.map(({ id }) => id)).toEqual(newest);
    till();
    expect(list({ isClosed: true })).toMatchObject({
      total: 3,
      rows: newest.map((id) => ({ id })),
    });
    expect(list({}).total).toBe(4);
  });

  it("of the files whose period is over and of the destructions says how many there are", async () => {
    const clinic = openPractice();
    const clients = times(5, (at) => clinic.client(`Danışan ${String(at)}`));
    clinic.add("retention.rule", {
      subject: "party.contact",
      period: 1,
      unit: "year",
      legal_basis: "Kurumun saklama politikası",
    });
    clinic.later(3 * 365);
    const due = () => pages(clinic, "retention.due.list", {}, 2);
    expect([due().total, distinct(due().rows)]).toEqual([5, 5]);
    for (const client of clients.slice(0, 3)) {
      const { run } = clinic.call<{ run: string }>("retention.dispose", {
        reason: "retention",
        items: [{ subject: "party.contact", id: client["contact_id"] }],
      });
      await expect
        .poll(
          () =>
            clinic.call<{ finishedAt: string | null }>("retention.run.get", {
              id: run,
            }).finishedAt
        )
        .not.toBeNull();
    }
    const runs = pages(clinic, "retention.runs", {}, 2);
    expect([runs.total, distinct(runs.rows)]).toEqual([3, 3]);
    expect(due().total).toBe(2);
  });

  it("of what there is to count is read on, each line once", () => {
    const clinic = openPractice();
    const group = clinic.list("catalog.group").rows[0]?.id;
    times(5, () =>
      clinic.add("catalog.product", { name: "Eldiven", group, vat_rate: 2000 })
    );
    const { rows, total } = pages(clinic, "stock.count.sheet", {}, 2);
    expect([total, distinct(rows)]).toEqual([5, 5]);
  });
});
