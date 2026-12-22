import { findText } from "@handijitcom/domain-privacy/testing";
import { describe, expect, it, vi } from "vitest";

import { openPractice, tl, versionOf } from "../support/practice";
import type { Practice, Row, Values } from "../support/practice";

const RULE = {
  subject: "party.contact",
  period: 1,
  unit: "year",
  legal_basis: "Kurumun saklama politikası",
};
const contact = (client: Row, method?: string) => ({
  subject: "party.contact",
  id: client["contact_id"] as string,
  ...(method === undefined ? {} : { method }),
});
type Due = { rows: (Values & { id: string })[]; hasMore: boolean };
const due = (clinic: Practice): Due =>
  clinic.call<Due>("retention.due.list", {});
type Run = {
  finishedAt: string | null;
  reason: string;
  items: { id: string; outcome: string | null; method: string }[];
};
/** Waits for the run that goes on behind the answer. */
const finished = async (clinic: Practice, run: string): Promise<Run> => {
  await vi.waitFor(() => {
    expect(
      clinic.call<Run>("retention.run.get", { id: run }).finishedAt
    ).not.toBeNull();
  });
  return clinic.call<Run>("retention.run.get", { id: run });
};

describe("how long a file is kept", () => {
  it("is nothing until the practice writes its own period with its ground", () => {
    const clinic = openPractice();
    clinic.client("Zeynep");
    clinic.later(20 * 365);
    expect(clinic.list("retention.rule").total).toBe(0);
    expect(clinic.call("retention.status")).toMatchObject({
      hasRule: false,
      dueCount: 0,
    });
    expect(due(clinic).rows).toEqual([]);
    expect(
      clinic.refusal("retention.rule:save", { ...RULE, legal_basis: "" })
    ).toBe("INVALID");
    const rule = clinic.add("retention.rule", RULE);
    expect(rule).toMatchObject({
      ...RULE,
      from_year_end: false,
      disposal_method: "anonymize",
      active: true,
    });
    expect(clinic.refusal("retention.rule:save", RULE)).toBe("CONFLICT");
    expect(
      clinic.refusal("retention.rule:save", {
        ...versionOf(rule),
        subject: "practice.client",
      })
    ).toBe("INVALID");
    expect(due(clinic).rows).toHaveLength(1);
    const longer = clinic.change("retention.rule", rule, {
      period: 50,
      from_year_end: true,
    });
    expect(longer).toMatchObject({ period: 50, from_year_end: true });
    expect(due(clinic).rows).toEqual([]);
    clinic.call("retention.rule:remove", versionOf(longer));
    expect(clinic.call("retention.status")).toMatchObject({ hasRule: false });
  });
});

describe("S13: destroying those whose period is over", () => {
  it("one made anonymous, two deleted; the record names nobody", async () => {
    const clinic = openPractice();
    const [kept, first, second] = [
      clinic.client("Zeynep Karadağ"),
      clinic.client("Mehmet Çınar"),
      clinic.client("Selin Uçar"),
    ];
    clinic.later(400);
    const young = clinic.client("Yeni Gelen");
    clinic.add("retention.rule", RULE);
    const { rows, hasMore } = due(clinic);
    expect(hasMore).toBe(false);
    expect(rows.map((row) => row["name"]).toSorted()).toEqual([
      "Mehmet Çınar",
      "Selin Uçar",
      "Zeynep Karadağ",
    ]);
    expect(rows[0]).toMatchObject({
      method: "anonymize",
      client: expect.any(String) as unknown,
      file_no: expect.any(String) as unknown,
    });
    expect(
      clinic.call("retention.dispose.plan", contact(young, "delete"))
    ).toMatchObject({
      name: "Yeni Gelen",
      outcome: "blocked",
      holds: [{ code: "not_due" }],
    });

    const { run } = clinic.call<{ run: string }>("retention.dispose", {
      reason: "retention",
      items: [
        contact(kept),
        contact(first, "delete"),
        contact(second, "delete"),
      ],
    });
    const record = await finished(clinic, run);
    expect(record.reason).toBe("retention");
    expect(record.items.map(({ outcome }) => outcome)).toEqual([
      "done",
      "done",
      "done",
    ]);
    const { data } = clinic.engine();
    expect(
      findText(data.db, "Karadağ", "Mehmet", "Çınar", "Selin", "Uçar")
    ).toEqual([]);
    expect(clinic.get("party.client", kept.id)["name"]).toBe("Anonim kişi");
    expect(clinic.list("party.client").total).toBe(2);
    expect(due(clinic).rows).toEqual([]);
    expect(
      clinic.call<{ rows: Values[] }>("retention.runs", {}).rows
    ).toMatchObject([{ id: run, counts: { done: 3 } }]);
    expect(clinic.refusal("retention.run.get", { id: young.id })).toBe(
      "NOT_FOUND"
    );
  });

  it("what is held says why, and stays", async () => {
    const clinic = openPractice();
    const client = clinic.client("Zeynep", { opening_balance: tl(400) });
    expect(
      clinic.call("retention.dispose.plan", {
        ...contact(client, "anonymize"),
      })
    ).toMatchObject({ outcome: "blocked", holds: [{ code: "open_account" }] });
    const { run } = clinic.call<{ run: string }>("retention.dispose", {
      reason: "request",
      items: [contact(client, "anonymize")],
    });
    expect((await finished(clinic, run)).items[0]?.outcome).toBe("blocked");
    expect(clinic.get("party.client", client.id)["name"]).toBe("Zeynep");
  });

  it("an animal goes by itself", async () => {
    const clinic = openPractice();
    const owner = clinic.owner("Deniz Ak");
    const animal = clinic.animal("Boncuk", owner);
    const item = {
      subject: "practice.client",
      id: animal.id,
      method: "delete",
    };
    expect(clinic.call("retention.dispose.plan", item)).toMatchObject({
      name: "Boncuk",
      outcome: "ready",
    });
    const { run } = clinic.call<{ run: string }>("retention.dispose", {
      reason: "request",
      items: [item],
    });
    await finished(clinic, run);
    expect(clinic.call("retention.dispose.plan", item)).toMatchObject({
      name: null,
    });
    expect(clinic.list("party.owner").total).toBe(1);
  });
});

describe("a destruction cut short", () => {
  it("is finished at the next opening, or when asked", async () => {
    const clinic = openPractice();
    const [first, second] = [clinic.client("Zeynep"), clinic.client("Mehmet")];
    const start = (client: Row): string =>
      clinic.engine().privacy.disposal.start({
        reason: "request",
        items: [contact(client, "delete") as never],
      });
    const run = start(first);
    expect(clinic.call("retention.status")).toMatchObject({ unfinished: 1 });
    clinic.restart();
    expect((await finished(clinic, run)).items[0]?.outcome).toBe("done");
    const other = start(second);
    expect(clinic.call("retention.resume")).toEqual({ unfinished: 1 });
    expect((await finished(clinic, other)).items[0]?.outcome).toBe("done");
    expect(clinic.list("party.client").total).toBe(0);
  });
});

describe("a backup older than a destruction", () => {
  it("brings back nobody: those destroyed after it are destroyed again", async () => {
    const clinic = openPractice();
    const client = clinic.client("Zeynep Karadağ");
    clinic.add("party.relation", {
      client: client.id,
      name: "Hüseyin Karadağ",
      relation_kind: "spouse",
    });
    const hidden = clinic.client("Selin Uçar");
    const owner = clinic.owner("Deniz Ak");
    const animal = clinic.animal("Boncuk", owner);
    const relative = clinic
      .engine()
      .services.party.links.list(client["contact_id"] as never)[0]
      ?.relatedId as string;
    const row = (
      table: string,
      id: string,
      anonymized: string[] | null = null
    ) => ({
      table,
      id,
      anonymized,
    });
    const { run } = clinic.call<{ run: string }>("retention.repeat", {
      destroyed: [
        row("party_contact", relative),
        row("practice_client", animal.id),
        row("practice_client", client.id),
        row("party_contact", client["contact_id"] as string),
        row("party_contact", hidden["contact_id"] as string, ["name"]),
        row("party_contact", animal.id),
        row("practice_note", animal.id),
      ],
    });
    const { items } = await finished(clinic, run);
    expect(items.map(({ outcome, method }) => [method, outcome])).toEqual([
      ["delete", "done"],
      ["anonymize", "done"],
      ["delete", expect.stringMatching(/^(already|missing)$/)],
      ["delete", "done"],
    ]);
    const { data } = clinic.engine();
    expect(findText(data.db, "Karadağ", "Uçar", "Boncuk")).toEqual([]);
    expect(clinic.call("retention.repeat", { destroyed: [] })).toEqual({
      run: null,
    });
  });
});
