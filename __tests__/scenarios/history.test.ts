import { definePracticeProgram } from "@handijitcom/engine-practice-management";
import { describe, expect, it } from "vitest";

import { attach } from "../support/documents";
import { DAY, openPractice, tl, versionOf } from "../support/practice";
import type { Row, Values } from "../support/practice";

describe("a file's history", () => {
  it("has its documents and measurements", () => {
    const clinic = openPractice();
    const client = clinic.client("Zeynep");
    attach(clinic, client.id, "Röntgen");
    const pulse = clinic.add("forms.measure-type", {
      name: "Nabız",
      code: "nabiz",
    });
    clinic.call("forms.measure.save", {
      client: client.id,
      on: DAY,
      items: [{ type: pulse.id, value: 1_300_000 }],
    });
    const { rows } = clinic.call<{ rows: Values[] }>("party.timeline", {
      client: client.id,
    });
    expect(rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "document", title: "Röntgen" }),
        expect.objectContaining({ kind: "measurement", title: "Nabız" }),
      ])
    );
  });
});

describe("the search over the whole program", () => {
  it("finds an animal, its owner and an institution, each with its own page", () => {
    const clinic = openPractice({
      program: definePracticeProgram({
        id: "vet",
        name: "Vet",
        glyph: "program-frame",
        clients: "animals",
      }),
    });
    clinic.animal("Nar Boncuk", clinic.owner("Nar Deniz"));
    clinic.institution("Nar Sigorta");
    const find = (text: string) =>
      clinic.call<
        { kind: string; id: string; title: string; subtitle: string }[]
      >("shell.search", { text });
    const found = find("nar");
    expect(found.map(({ title }) => title).sort()).toEqual([
      "Nar Boncuk",
      "Nar Deniz",
      "Nar Sigorta",
    ]);
    for (const { kind, id, title } of found)
      expect(clinic.get(`party.${kind}`, id)["name"]).toBe(title);
  });

  it("finds a file by its number and by its phone, whole, in part or by its end", () => {
    const clinic = openPractice();
    clinic.client("Zeynep Karadağ", { phone: "0532 555 44 33" });
    const gone = clinic.client("Zeynep Ak", { phone: "0533 111 22 00" });
    clinic.call("party.client:remove", versionOf(gone));
    const titles = (text: string) =>
      clinic
        .call<{ title: string }[]>("shell.search", { text })
        .map(({ title }) => title);
    for (const text of [
      "zeynep",
      "KARADAĞ zey",
      "00001",
      "0532 555 44 33",
      "+90 532 555 44 33",
      "0532 555",
      "555 44 33",
      "4433",
      "karadağ 00001",
    ])
      expect(titles(text), text).toEqual(["Zeynep Karadağ"]);
    for (const text of [" - ", "4434", "0533 111", "00002", "eynep"])
      expect(titles(text), text).toEqual([]);
  });
});

describe("an account", () => {
  it("whose day has passed is overdue, and its statement is printed and saved", () => {
    const clinic = openPractice();
    const client = clinic.client("Zeynep Karadağ");
    const { accountId } = clinic.file(client.id);
    const service = clinic.add("services.service", {
      name: "Muayene",
      sale_price: tl(400) * 100,
      vat_rate: 1000,
      duration: 30,
    });
    clinic.call("billing.charge.add", {
      client: client.id,
      product: service.id,
      dueOn: "2026-12-24",
    });
    const state = (): Values =>
      clinic.call("party.account.state", { account: accountId });
    expect(state()).toMatchObject({ overdueAmount: 0 });
    clinic.later(3);
    expect(state()).toMatchObject({
      overdueAmount: tl(400),
      dueDate: "2026-12-24",
    });
    const asked = {
      output: "account-statement",
      record: accountId,
      params: { from: "2026-12-01", to: "2026-12-31" },
    };
    const { html } = clinic.call<{ html: string }>("outputs.render", asked);
    expect(html).toContain("Zeynep Karadağ");
    // The document says what it is beside the letterhead (domain-party 1.16).
    expect(html.slice(html.indexOf("<body"))).toContain("Hesap dökümü");
    expect(
      clinic.call<{ html: string }>("outputs.render", {
        ...asked,
        params: {},
      }).html
    ).toContain("400,00");
    expect(clinic.call("outputs.excel", asked)).toMatchObject({
      fileName: expect.stringMatching(/\.xlsx$/) as unknown,
    });
    const nameless = clinic.owner("Ece Kaya", { phone: null });
    expect(
      clinic.call<{ html: string }>("outputs.render", {
        ...asked,
        record: nameless["account"],
      }).html
    ).toContain("Ece Kaya");
    expect(
      clinic.refusal("outputs.render", { ...asked, record: client.id })
    ).toBe("NOT_FOUND");
    expect(
      clinic.refusal("outputs.render", {
        output: "client-card",
        record: accountId,
      })
    ).toBe("NOT_FOUND");
  });
});

describe("the packages the later modules stand on", () => {
  it("know whose account a document and a payment are of", () => {
    const clinic = openPractice();
    const client = clinic.client("Zeynep Karadağ");
    const { accountId } = clinic.file(client.id);
    const { documents, treasury } = clinic.engine().services;
    const draft = documents.createDraft({
      type: "sales_invoice",
      date: DAY,
      accountId,
      lines: [
        {
          description: "Muayene",
          quantity: 10_000,
          unitCode: "C62",
          unitPrice: 10_000_000,
          vatRate: 1000,
        },
      ],
    } as never);
    const issued = documents.finalize(draft.id, draft.version);
    expect(JSON.stringify(issued)).toContain("Zeynep Karadağ");
    // The invoice writes nothing to the account: the charge line does (section 3.4).
    expect(clinic.file(client.id).account).toMatchObject({ balance: 0 });
    expect(treasury).toBeDefined();
  });
});

describe("what a file and its forms refuse", () => {
  it("an unknown record, another file's measurement, a version not told", () => {
    const clinic = openPractice();
    const [zeynep, ali] = [clinic.client("Zeynep"), clinic.client("Ali")];
    const type = clinic.add("forms.measure-type", {
      name: "Kilo",
      code: "kilo",
    });
    const measure = (client: Row, item: Values, on = DAY) =>
      clinic.refusal("forms.measure.save", {
        client: client.id,
        on,
        items: [{ type: type.id, value: 700_000, ...item }],
      });
    expect(measure(zeynep, { type: ali.id })).toBe("NOT_FOUND");
    expect(measure(zeynep, {})).toBeUndefined();
    const [row] = clinic.read<{ id: string; version: number }>(
      "SELECT id, version FROM practice_measurement"
    );
    expect(measure(ali, { ...row })).toBe("INVALID");
    expect(clinic.refusal("consent.notice:get", ali.id)).toBe("NOT_FOUND");
    expect(clinic.refusal("forms.template:get", ali.id)).toBe("NOT_FOUND");
    expect(
      clinic.list("consent.record", { filters: { client: [] } }).total
    ).toBe(0);
  });

  it("a completed form is opened again with its reason, and an answer emptied stays empty", () => {
    const clinic = openPractice();
    const { id } = clinic.call<{ id: string }>("forms.template.fields.save", {
      code: "f",
      name: "Form",
      kind: "scale",
      fields: [
        { kind: "yes_no", code: "agri", label: "Ağrı var mı?" },
        { kind: "number", code: "boy", label: "Boy" },
      ],
    });
    clinic.call(
      "forms.template.publish",
      versionOf(clinic.get("forms.template", id))
    );
    clinic.call("forms.profile.save", {
      template: id,
      version: null,
      requiredAtClose: false,
      scores: [{ name: "Boy", formula: "boy * 2" }],
    });
    const client = clinic.client("Zeynep");
    const of = { type: "practice.client", id: client.id };
    const response = clinic.call<string>("forms.response.start", {
      template: id,
      owner: of,
      target: of,
    });
    type Read = {
      response: Row & { answers: Values };
      scores: { value: number | null }[];
    };
    const read = (): Read =>
      clinic.call<Read>("forms.response.get", { id: response });
    const answer = (values: Values): void => {
      clinic.call("forms.response.answer", {
        id: response,
        version: read().response.version,
        values,
      });
    };
    answer({ agri: true, boy: 1_700_000 });
    expect(read().scores[0]?.value).toBe(34_000);
    answer({ agri: null, boy: 1_700_000 });
    expect(read().response.answers["agri"] ?? null).toBeNull();
    answer({ agri: true, boy: 1_700_000 });
    const { version } = clinic.call<Row>("forms.response.complete", {
      id: response,
      version: read().response.version,
    });
    const again = { id: response, version };
    expect(
      clinic.refusal("forms.response.reopen", { ...again, reason: " " })
    ).toBe("INVALID");
    clinic.call("forms.response.reopen", { ...again, reason: "Eksik yazıldı" });
    answer({ agri: false, boy: 1_700_000 });
    // A profile there already is saved only by who read it.
    expect(
      clinic.refusal("forms.profile.save", {
        template: id,
        version: null,
        requiredAtClose: true,
        scores: [],
      })
    ).toBe("CONFLICT");
    const { field } = clinic.call<{ field: Row }>("forms.custom-field.save", {
      entity: "client",
      field: { key: "is", label: "İş", type: "text" },
    });
    expect(
      clinic.refusal("forms.custom-field.save", {
        entity: "client",
        id: field.id,
        field: { label: "Meslek" },
      })
    ).toBe("CONFLICT");
  });
});
