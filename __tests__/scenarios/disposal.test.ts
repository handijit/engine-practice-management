import { rmSync } from "node:fs";
import { join } from "node:path";

import { createDataKey, openEncryptedCopy } from "@handijitcom/data/node";
import { packJournal } from "@handijitcom/data/sqlite";
import { findText } from "@handijitcom/domain-privacy/testing";
import { describe, expect, it } from "vitest";

import { attach } from "../support/documents";
import { openPractice, tl } from "../support/practice";
import type { Practice, Row } from "../support/practice";

const execute = async (
  clinic: Practice,
  client: Row,
  method: "delete" | "anonymize",
  subject = "party.contact"
) =>
  (
    await clinic.engine().privacy.disposal.execute({
      reason: "request",
      items: [
        {
          subject,
          id: (subject === "party.contact"
            ? client["contact_id"]
            : client.id) as string,
          method,
        },
      ],
    })
  ).items[0];

describe("a person destroyed", () => {
  it("leaves none of their words, nor of the relative only they had", async () => {
    const clinic = openPractice();
    const { data, privacy } = clinic.engine();
    const institution = clinic.institution("Güven Sigorta");
    const client = clinic.client("Zeynep Karadağ", {
      tax_number: "10000000146",
      email: "zeynep@ornek.com",
      address: "Nar Sokak 5",
      alert_note: "Penisilin alerjisi",
      birth_date: "1990-01-01",
    });
    clinic.add("party.relation", {
      client: client.id,
      name: "Hüseyin Karadağ",
      phone: "0532 999 88 77",
      relation_kind: "spouse",
    });
    clinic.add("party.coverage", {
      client: client.id,
      institution: institution["account_id"],
      policy_no: "POL-7788",
    });
    attach(clinic, client.id, "Akciğer grafisi");
    const { revision } = privacy.notices.publish("Metin", {
      code: "photo",
      kind: "consent",
    });
    privacy.consents.record({
      contactId: client["contact_id"] as string,
      revisionId: revision.id,
      channel: "signature",
      note: "Dergide yayımlanır",
    });
    const words = [
      "Zeynep",
      "Karadağ",
      "karadag",
      "Hüseyin",
      "5329998877",
      "10000000146",
      "Nar Sokak",
      "Penisilin",
      "POL-7788",
      "Akciğer",
      "Dergide",
    ];
    expect(findText(data.db, ...words)).not.toEqual([]);
    expect(await execute(clinic, client, "delete")).toMatchObject({
      outcome: "done",
    });
    expect(findText(data.db, ...words)).toEqual([]);
    expect(clinic.get("party.institution", institution.id)["name"]).toBe(
      "Güven Sigorta"
    );
  });

  it("takes the forms with every answer they ever held, the journal's packed ones too", async () => {
    const { dataKey } = createDataKey();
    const clinic = openPractice({ dataKey });
    const { data } = clinic.engine();
    const client = clinic.client("Zeynep Karadağ");
    const { id: template } = clinic.call<Row>("forms.template.fields.save", {
      code: "oyku",
      name: "Öykü",
      kind: "session",
      fields: [{ kind: "text", code: "not", label: "Not" }],
    });
    const { version } = clinic.get("forms.template", template);
    clinic.call("forms.template.publish", { id: template, version });
    const of = { type: "practice.client", id: client.id };
    const id = clinic.call<string>("forms.response.start", {
      template,
      owner: of,
      target: of,
    });
    const versionNow = (): number =>
      clinic.call<{ response: Row }>("forms.response.get", { id }).response
        .version;
    const first = versionNow();
    for (const text of ["Mercankaya köyünde büyümüş", "Zeytinburcu okulu"])
      clinic.call("forms.response.answer", {
        id,
        version: versionNow(),
        values: { not: text },
      });
    // A copy opened before the second save writes over nothing.
    expect(
      clinic.refusal("forms.response.answer", {
        id,
        version: first,
        values: { not: "Eski kopya" },
      })
    ).toBe("VERSION_CONFLICT");
    clinic.call("forms.response.complete", { id, version: versionNow() });
    expect(
      clinic.refusal("forms.response.answer", {
        id,
        version: versionNow(),
        values: { not: "Sonradan" },
      })
    ).toBe("CONFLICT");

    data.transaction(() => {
      for (let count = 0; count < 2000; count += 1)
        data.journal.event({
          type: "test.filler",
          table: "data_node",
          rowId: String(count),
        });
    });
    expect(
      packJournal(data.db, data.transaction, {
        before: "9999-01-01T00:00:00.000Z",
        limit: 1,
      })
    ).toBe(1000);
    /** The whole file decrypted, page by page, and every journal entry unpacked. */
    const file = (): string => {
      const path = join(clinic.directory, `kopya-${String(Date.now())}.db`);
      clinic.request({ type: "copy-to", path });
      const copy = openEncryptedCopy(path, dataKey);
      const pages = Buffer.from(copy.raw.serialize()).toString("utf8");
      copy.close();
      rmSync(path);
      return `${pages} ${JSON.stringify(data.journal.read({ limit: Number.MAX_SAFE_INTEGER }))}`;
    };
    for (const word of ["Mercankaya", "Zeytinburcu"])
      expect(file()).toContain(word);
    expect(await execute(clinic, client, "delete")).toMatchObject({
      outcome: "done",
    });
    for (const word of ["Mercankaya", "Zeytinburcu", "Karadağ"])
      expect(file()).not.toContain(word);
    expect(data.journal.verify()).toMatchObject({ ok: true });
  });

  it("who owes, or was ever charged, is not deleted; made anonymous the figures stay", async () => {
    const clinic = openPractice();
    const client = clinic.client("Zeynep Karadağ", {
      opening_balance: tl(400),
    });
    expect(await execute(clinic, client, "delete")).toMatchObject({
      outcome: "blocked",
      causes: expect.arrayContaining([
        expect.objectContaining({ code: "open_account" }),
        expect.objectContaining({ code: "has_money" }),
      ]) as unknown,
    });
    const { party } = clinic.engine().services;
    party.ledger.post({
      accountId: client["account_id"],
      date: "2026-12-22",
      kind: "collection",
      side: "credit",
      amount: tl(400),
      currency: "TRY",
    } as never);
    expect(await execute(clinic, client, "delete")).toMatchObject({
      outcome: "blocked",
      causes: expect.arrayContaining([
        expect.objectContaining({ code: "has_money" }),
      ]) as unknown,
    });
    // The reason is said in the user's words: no table is named.
    const { holds } = clinic.call<{ holds: { code: string }[] }>(
      "retention.dispose.plan",
      {
        subject: "party.contact",
        id: client["contact_id"],
        method: "delete",
      }
    );
    expect(holds.map(({ code }) => code)).toEqual(["has_money"]);
    expect(await execute(clinic, client, "anonymize")).toMatchObject({
      outcome: "done",
    });
    const { data } = clinic.engine();
    expect(findText(data.db, "Zeynep", "Karadağ")).toEqual([]);
    expect(clinic.get("party.client", client.id)).toMatchObject({
      name: "Anonim kişi",
      phone: null,
      client_status: "passive",
    });
    expect(
      clinic.call("party.account.statement", { account: client["account_id"] })
    ).toMatchObject({ debitTotal: tl(400), creditTotal: tl(400) });
  });

  it("a relative an invoice was made out to stays with the invoice", async () => {
    const clinic = openPractice();
    const client = clinic.client("Zeynep Karadağ");
    const service = clinic.add("services.service", {
      name: "Muayene",
      sale_price: 10_000_000,
      duration: 30,
    });
    clinic.add("party.relation", {
      client: client.id,
      name: "Mehmet Karadağ",
      relation_kind: "spouse",
    });
    const { rows } = clinic.call<{ rows: { id: string }[] }>(
      "billing.invoice.recipients",
      { search: "Mehmet" }
    );
    const { accountId } = clinic.file(client.id);
    const { id: charge } = clinic.call<{ id: string }>("billing.charge.add", {
      client: client.id,
      product: service.id,
    });
    const draft = clinic.call<Row>("billing.invoice.draft", {
      account: accountId,
      charges: [charge],
      recipient: rows[0]?.id,
    });
    clinic.call("billing.invoice.issue", {
      invoice: draft.id,
      version: draft.version,
    });
    clinic.call("billing.collect", {
      account: accountId,
      amount: clinic
        .engine()
        .services.party.ledger.accountSummary(accountId as never).balance,
      method: "cash",
    });
    expect(await execute(clinic, client, "anonymize")).toMatchObject({
      outcome: "done",
    });
    expect(
      clinic.read("SELECT 1 FROM party_contact WHERE id = ?", rows[0]?.id ?? "")
    ).toHaveLength(1);
  });

  it("takes the card that was merged into theirs along", async () => {
    const clinic = openPractice();
    const [kept, going] = [
      clinic.client("Ali Can", { alert_note: "Astım" }),
      clinic.client("Ali Canan"),
    ];
    clinic.call("party.duplicates.merge", {
      keep: kept.id,
      merge: going.id,
      version: going.version,
    });
    expect(await execute(clinic, kept, "delete")).toMatchObject({
      outcome: "done",
    });
    expect(findText(clinic.engine().data.db, "Canan", "Astım")).toEqual([]);
  });

  it("a relative of someone else's file is held until that bond goes", async () => {
    const clinic = openPractice();
    const child = clinic.client("Efe Can");
    const parent = clinic.client("Ali Can", { phone: "0532 555 44 33" });
    clinic.add("party.relation", {
      client: child.id,
      name: "Ali Can",
      phone: "0532 555 44 33",
      relation_kind: "parent",
    });
    expect(await execute(clinic, parent, "delete")).toMatchObject({
      outcome: "blocked",
      causes: [{ code: "relative" }],
    });
  });

  it("a later module holds a file and adds its own rows", async () => {
    const clinic = openPractice();
    const client = clinic.client("Ali Can");
    const { hooks } = clinic.engine();
    const asked: unknown[] = [];
    hooks.disposalGroups.push(({ files, method }) => {
      asked.push({ files, method });
      return [];
    });
    hooks.disposalHolds.push(() => "Süren planı var.");
    hooks.disposalHolds.push(() => null);
    expect(await execute(clinic, client, "delete")).toMatchObject({
      outcome: "blocked",
      causes: [{ code: "in_progress" }],
    });
    expect(asked).toContainEqual({ files: [client.id], method: "delete" });
  });

  it("a table nobody destroys holds the file, and the user is not told its name", () => {
    const clinic = openPractice();
    const client = clinic.client("Ali Can");
    const { db } = clinic.engine().data;
    db.exec(
      "CREATE TABLE practice_later (id TEXT PRIMARY KEY, contact_id TEXT REFERENCES party_contact(id))"
    );
    db.prepare("INSERT INTO practice_later VALUES ('x', ?)").run(
      client["contact_id"] as string
    );
    const plan = clinic.call<{
      outcome: string;
      holds: { message: string }[];
    }>("retention.dispose.plan", {
      subject: "party.contact",
      id: client["contact_id"],
      method: "delete",
    });
    expect(plan.outcome).toBe("blocked");
    expect(plan.holds).toHaveLength(1);
    expect(plan.holds[0]?.message).toContain("1 kayıt");
    expect(plan.holds[0]?.message).not.toContain("practice_later");
  });
});

describe("an animal destroyed", () => {
  it("goes by itself; its owner and their other animals stay", async () => {
    const clinic = openPractice();
    const owner = clinic.owner("Ece Er");
    const [cat, dog] = [
      clinic.animal("Boncuk", owner, { alert_note: "Isırır" }),
      clinic.animal("Karabaş", owner),
    ];
    attach(clinic, cat.id, "Boncuk kan tahlili");
    expect(
      await execute(clinic, cat, "delete", "practice.client")
    ).toMatchObject({ outcome: "done" });
    expect(findText(clinic.engine().data.db, "Boncuk", "Isırır")).toEqual([]);
    expect(
      await execute(clinic, dog, "anonymize", "practice.client")
    ).toMatchObject({ outcome: "done" });
    expect(clinic.get("party.animal", dog.id)["name"]).toBe("Anonim hayvan");
    expect(clinic.get("party.owner", owner.id)["name"]).toBe("Ece Er");
  });

  it("goes with its owner", async () => {
    const clinic = openPractice();
    const owner = clinic.owner("Ece Er");
    clinic.animal("Boncuk", owner);
    expect(
      await clinic.engine().privacy.disposal.execute({
        reason: "request",
        items: [
          { subject: "party.contact", id: owner.id, method: "anonymize" },
        ],
      })
    ).toMatchObject({ items: [{ outcome: "done" }] });
    expect(findText(clinic.engine().data.db, "Boncuk", "Ece Er")).toEqual([]);
  });

  it("a person's file is not destroyed without the person", async () => {
    const clinic = openPractice();
    expect(
      await execute(
        clinic,
        clinic.client("Ali Can"),
        "delete",
        "practice.client"
      )
    ).toMatchObject({ outcome: "blocked", causes: [{ code: "person_file" }] });
  });
});
