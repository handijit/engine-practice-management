import { findText } from "@handijitcom/domain-privacy/testing";
import { describe, expect, it } from "vitest";

import { attach } from "../support/documents";
import { DAY, openPractice, tl, versionOf } from "../support/practice";
import type { Practice, Row, Values } from "../support/practice";

const setUp = (clinic: Practice): void => {
  const { version } = clinic.call<Row>("core.company.get");
  clinic.call("core.company.save", {
    version,
    name: "Nar Klinik",
    legal_name: "Nar Sağlık Ltd. Şti.",
    address: "Çınar Sokak 4, Kayapınar",
    phone: "0412 000 00 00",
  });
};
/** A printout's words, without its marks and styles. */
const print = (
  clinic: Practice,
  output: string,
  record: string,
  params: Values = {}
): string =>
  clinic
    .call<{ html: string }>("outputs.render", { output, record, params })
    .html.replace(/<style[\s\S]*?<\/style>/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");
const refused = (
  clinic: Practice,
  output: string,
  record: string,
  params: Values = {}
) => clinic.refusal("outputs.render", { output, record, params });
/** Yazdır or PDF kaydet: the paper is out, and the engine keeps it as it was given. */
const handOut = (
  clinic: Practice,
  output: string,
  record: string,
  params: Values = {}
): void => {
  clinic.call("outputs.keep", { items: [{ output, record, params }] });
};
/** Ayarlar › Belge seçenekleri: everything that can be switched off is. */
const choose = (clinic: Practice, note: string): void => {
  clinic.call("core.document.choices.save", {
    logo: false,
    phone: false,
    signs: false,
    vat: false,
    note,
  });
};
const topic = (
  clinic: Practice,
  code: string,
  kind: "notice" | "consent",
  text: string
): Row =>
  clinic.add("consent.notice", { code, title: code, notice_kind: kind, text });

describe("the notice and a consent", () => {
  it("are two papers; the notice is read, never agreed to", () => {
    const clinic = openPractice();
    setUp(clinic);
    const client = clinic.client("Zeynep Karadağ");
    const notice = topic(
      clinic,
      "kvkk",
      "notice",
      "{kurum}, {adres}, {telefon}"
    );
    const photo = topic(
      clinic,
      "foto",
      "consent",
      "fotoğrafımın {yer} yerinde"
    );
    const paper = print(clinic, "notice", client.id, { notice: notice.id });
    expect(paper).toContain(
      "Nar Sağlık Ltd. Şti., Çınar Sokak 4, Kayapınar, 0412 000 00 00"
    );
    expect(paper).toContain("Bu metni okudum, bilgilendirildim.");
    expect(paper).not.toMatch(/kabul ediyorum|onaylıyorum|rıza veriyorum/);
    const consent = { notice: photo.id };
    expect(refused(clinic, "consent", client.id, consent)).toBe("INVALID");
    const form = print(clinic, "consent", client.id, {
      ...consent,
      blanks: { yer: "dergi" },
    });
    expect(form).toContain("Ben Zeynep Karadağ, fotoğrafımın dergi yerinde:");
    expect(form).toContain("rıza vermiyorum");
    expect(form).toContain("Çınar Sokak 4");
    // Neither prints as the other, nor without a text.
    expect(refused(clinic, "notice", client.id, consent)).toBe("INVALID");
    expect(refused(clinic, "notice", client.id)).toBe("NOT_FOUND");
    expect(refused(clinic, "notice", client.id, { notice: 5 })).toBe("INVALID");
  });

  it("without the practice's address the notice is not printed", () => {
    const clinic = openPractice();
    const client = clinic.client("Zeynep");
    const notice = topic(clinic, "kvkk", "notice", "{kurum}, {adres}");
    expect(refused(clinic, "notice", client.id, { notice: notice.id })).toBe(
      "INVALID"
    );
  });

  it("a child's parent signs, and the paper says for whom", () => {
    const clinic = openPractice();
    setUp(clinic);
    const child = clinic.client("Can Er", { birth_date: "2018-01-01" });
    const photo = topic(clinic, "foto", "consent", "fotoğrafımın");
    expect(refused(clinic, "consent", child.id, { notice: photo.id })).toBe(
      "INVALID"
    );
    const parent = clinic.add("party.relation", {
      client: child.id,
      name: "Ayşe Er",
      relation_kind: "parent",
      can_consent: true,
    });
    expect(
      print(clinic, "consent", child.id, {
        notice: photo.id,
        givenBy: parent.id,
      })
    ).toContain("Ben Ayşe Er (Can Er adına, Anne ya da baba), fotoğrafımın:");
  });

  it("the paper of a decision stays as it was, and goes with the person", async () => {
    const clinic = openPractice();
    setUp(clinic);
    const client = clinic.client("Zeynep Karadağ");
    const photo = topic(clinic, "foto", "consent", "eski metin");
    const kept = clinic.add("consent.record", {
      client: client.id,
      notice: photo.id,
      given_channel: "signature",
      decision: "refused",
    });
    const again = () =>
      print(clinic, "consent", client.id, { record: kept.id });
    const first = again();
    expect(first).toContain("eski metin");
    expect(first).toContain("22.12.2026");
    // Looking at it kept nothing: until it is handed out it follows its person.
    const { data, privacy } = clinic.engine();
    const renamed = clinic.change(
      "party.client",
      clinic.get("party.client", client.id),
      { name: "Zeynep Can" }
    );
    expect(again()).toContain("Zeynep Can");
    clinic.change("party.client", renamed, { name: "Zeynep Karadağ" });
    expect(again()).toBe(first);
    handOut(clinic, "consent", client.id, { record: kept.id });
    clinic.change("consent.notice", photo, { text: "yeni metin" });
    clinic.change("party.client", clinic.get("party.client", client.id), {
      name: "Zeynep Ak",
    });
    expect(again()).toBe(first);
    expect(refused(clinic, "consent", client.id, { record: photo.id })).toBe(
      "NOT_FOUND"
    );
    expect(findText(data.db, "Karadağ")).not.toEqual([]);
    await privacy.disposal.execute({
      reason: "request",
      items: [
        {
          subject: "party.contact",
          id: client["contact_id"] as string,
          method: "delete",
        },
      ],
    });
    expect(findText(data.db, "Karadağ")).toEqual([]);
  });
});

describe("Ayarlar › Belge seçenekleri", () => {
  it("never switches off what the law asks of a notice or a consent", () => {
    const clinic = openPractice();
    setUp(clinic);
    const client = clinic.client("Zeynep Karadağ");
    const notice = topic(clinic, "kvkk", "notice", "{kurum}, {telefon}");
    const photo = topic(clinic, "foto", "consent", "fotoğrafımın");
    const service = clinic.add("services.service", {
      name: "Diş çekimi",
      sale_price: 10_000_000,
      vat_rate: 1000,
    });
    choose(clinic, "Belgenin altındaki not");
    const papers = [
      ["notice", { notice: notice.id }],
      ["consent", { notice: photo.id }],
      [
        "procedure-consent",
        { service: service.id, topics: { consent_risks: "Kanama" } },
      ],
    ] as const;
    for (const [output, params] of papers) {
      const { html } = clinic.call<{ html: string }>("outputs.render", {
        output,
        record: client.id,
        params,
      });
      const body = html.replace(/<style[\s\S]*?<\/style>/g, "");
      expect(body, output).toContain("hd-signs");
      expect(body, output).not.toContain("hd-without-signs");
      expect(body, output).not.toContain("Belgenin altındaki not");
    }
    // The text's own phone is the practice's, not the letterhead's line.
    expect(print(clinic, "notice", client.id, { notice: notice.id })).toContain(
      "Nar Sağlık Ltd. Şti., 0412 000 00 00"
    );
  });

  it("changes a consent only looked at, and never the one handed out", () => {
    const clinic = openPractice();
    setUp(clinic);
    const client = clinic.client("Zeynep Karadağ");
    const photo = topic(clinic, "foto", "consent", "fotoğrafımın");
    const decide = (): string =>
      clinic.add("consent.record", {
        client: client.id,
        notice: photo.id,
        given_channel: "signature",
        decision: "given",
      }).id;
    const page = (record: string): string =>
      clinic.call<{ html: string }>("outputs.render", {
        output: "consent",
        record: client.id,
        params: { record },
      }).html;
    const given = decide();
    const seen = decide();
    const before = page(given);
    const looked = page(seen);
    handOut(clinic, "consent", client.id, { record: given });
    choose(clinic, "");
    expect(page(given)).toBe(before);
    expect(page(seen)).not.toBe(looked);
  });
});

describe("a procedure's form", () => {
  it("is not printed until the doctor wrote the risks; two copies are", () => {
    const clinic = openPractice();
    setUp(clinic);
    const doctor = clinic.employee("Dr. Ece Er");
    const client = clinic.client("Zeynep", { tax_number: "10000000146" });
    const service = clinic.add("services.service", {
      name: "Diş çekimi",
      sale_price: 10_000_000,
      vat_rate: 1000,
    });
    const asked = {
      service: service.id,
      informedBy: doctor.id,
      performedBy: doctor.id,
    };
    expect(refused(clinic, "procedure-consent", client.id, asked)).toBe(
      "INVALID"
    );
    const paper = print(clinic, "procedure-consent", client.id, {
      ...asked,
      topics: { consent_risks: "Kanama olabilir" },
      interpreter: "Ali Can",
    });
    expect(paper.match(/Kanama olabilir/g)).toHaveLength(2);
    for (const word of [
      "10000000146",
      "Dr. Ece Er",
      "Ali Can",
      "hastaya verilir",
    ])
      expect(paper).toContain(word);
    expect(paper).not.toContain("Öteki tanı ve tedavi seçenekleri");
    expect(
      refused(clinic, "procedure-consent", client.id, {
        ...asked,
        performedBy: client.id,
        topics: { consent_risks: "Kanama" },
      })
    ).toBe("NOT_FOUND");
    expect(
      refused(clinic, "procedure-consent", client.id, { service: client.id })
    ).toBe("NOT_FOUND");
  });

  it("of an animal is the owner's approval, with the estimated cost", () => {
    const clinic = openPractice();
    setUp(clinic);
    const animal = clinic.animal("Boncuk", clinic.owner("Deniz Ak"), {
      species: "cat",
      microchip: "9000001",
    });
    const service = clinic.add("services.service", {
      name: "Kısırlaştırma",
      sale_price: 10_000_000,
      vat_rate: 1000,
      consent_risks: "Anestezi riski",
    });
    const asked = { service: service.id };
    expect(refused(clinic, "procedure-consent", animal.id, asked)).toBe(
      "INVALID"
    );
    const paper = print(clinic, "procedure-consent", animal.id, {
      ...asked,
      estimate: "5.000,00 TL",
    });
    expect(paper).toContain(
      "Boncuk (Kedi, mikroçip 9000001) için Kısırlaştırma"
    );
    expect(paper).toContain("Deniz Ak");
    expect(paper.match(/Anestezi riski/g)).toHaveLength(1);
  });
});

const FIELDS = [
  { kind: "text", code: "sikayet", label: "Şikâyet", section: "Öykü" },
  { kind: "yes_no", code: "agri", label: "Ağrı" },
  {
    kind: "table",
    code: "ilac",
    label: "İlaçlar",
    columns: [{ kind: "text", code: "ad", label: "İlaç adı" }],
  },
];

describe("a form and the whole file", () => {
  it("prints a form empty and filled, and everything of a person", () => {
    const clinic = openPractice();
    setUp(clinic);
    const { id: form } = clinic.call<{ id: string }>(
      "forms.template.fields.save",
      { code: "oyku", name: "Öykü formu", kind: "history", fields: FIELDS }
    );
    expect(refused(clinic, "form", form)).toBe("NOT_FOUND");
    clinic.call(
      "forms.template.publish",
      versionOf(clinic.get("forms.template", form))
    );
    const empty = print(clinic, "form", form);
    expect(empty).toContain("ÖYKÜ");
    expect(empty).toContain("İlaçlar");

    const client = clinic.client("Zeynep Karadağ", {
      opening_balance: tl(400),
      birth_date: "1990-05-01",
    });
    const target = { type: "practice.client", id: client.id };
    const response = clinic.call<string>("forms.response.start", {
      template: form,
      owner: target,
      target,
    });
    clinic.call("forms.response.answer", {
      id: response,
      version: 1,
      values: { sikayet: "Baş ağrısı", agri: true, ilac: [{ ad: "Vitamin" }] },
    });
    const filled = print(clinic, "form", response);
    for (const word of ["Zeynep Karadağ", "Baş ağrısı", "İLAÇLAR", "Vitamin"])
      expect(filled).toContain(word);
    expect(refused(clinic, "form", client.id)).toBe("NOT_FOUND");

    const weight = clinic.add("forms.measure-type", {
      name: "Kilo",
      code: "kilo",
      unit: "kg",
    });
    clinic.call("forms.measure.save", {
      client: client.id,
      on: DAY,
      items: [{ type: weight.id, value: 612_500 }],
    });
    attach(clinic, client.id, "Grafi", { category: "Röntgen" });
    const institution = clinic.institution("Güven Sigorta");
    clinic.add("party.coverage", {
      client: client.id,
      institution: institution["account_id"],
      policy_no: "POL-1",
    });
    const card = print(clinic, "client-card", client.id);
    for (const word of [
      "01.05.1990",
      "61,25",
      "Baş ağrısı",
      "Grafi",
      "Güven Sigorta",
      "POL-1",
      "400,00",
    ])
      expect(card).toContain(word);
    // What is not written has no line, and the debt says who owes.
    for (const word of ["Vergi dairesi", "Borçlu", "Vadesi geçmiş", "tipleri"])
      expect(card).not.toContain(word);
    clinic
      .engine()
      .hooks.dossier.push(() => [
        { name: "Eklenti", columns: [{ header: "Ne" }], rows: [["Bir satır"]] },
      ]);
    const sheet = clinic.call<{
      fileName: unknown;
      tables: { name: string }[];
    }>("outputs.excel", { output: "client-card", record: client.id });
    expect(sheet.fileName).toMatchObject({ document: "Dosya dökümü" });
    expect(sheet.tables.at(-1)?.name).toBe("Eklenti");
    const animal = clinic.animal("Boncuk", clinic.owner("Deniz Ak"));
    expect(print(clinic, "client-card", animal.id)).toContain("Boncuk");
  });
});

describe("the minutes", () => {
  it("of a handover name each file and who took it", () => {
    const clinic = openPractice();
    setUp(clinic);
    const [going, target] = [
      clinic.employee("Dr. Ece"),
      clinic.employee("Dr. Ali"),
    ];
    clinic.client("Zeynep Karadağ", { primary_staff: going.id });
    clinic.call("staff.handover.run", {
      staff: going.id,
      leftOn: DAY,
      targets: [target.id],
    });
    const paper = print(clinic, "handover", going.id, { leftOn: DAY });
    for (const word of ["Zeynep Karadağ", "Dr. Ece", "Dr. Ali", "22.12.2026"])
      expect(paper).toContain(word);
    expect(refused(clinic, "handover", going.id)).toBe("INVALID");
  });

  it("of a destruction name nobody and never change", async () => {
    const clinic = openPractice();
    setUp(clinic);
    const client = clinic.client("Zeynep Karadağ");
    const item = {
      subject: "party.contact",
      id: client["contact_id"] as string,
      method: "delete" as const,
    };
    const { disposal } = clinic.engine().privacy;
    const run = disposal.start({ reason: "request", items: [item] });
    expect(print(clinic, "disposal-report", run)).toContain("Bekliyor");
    await disposal.resume(run);
    const paper = print(clinic, "disposal-report", run);
    expect(paper).toContain(item.id.slice(-12));
    expect(paper).not.toContain("Karadağ");
    // Handed out, it stays as it was given, whatever is chosen later.
    handOut(clinic, "disposal-report", run);
    choose(clinic, "Sonradan yazılan not");
    expect(print(clinic, "disposal-report", run)).toBe(paper);
    expect(refused(clinic, "disposal-report", client.id)).toBe("NOT_FOUND");
  });
});

describe("the reports", () => {
  const page = (clinic: Practice, report: string, filters: Values = {}) =>
    clinic
      .call<{ rows: { values: Values }[] }>("dashboard.report.page", {
        id: report,
        request: { filters },
      })
      .rows.map(({ values }) => values);

  it("R04, R12 and R17 read the files", () => {
    const clinic = openPractice();
    const told = clinic.client("Zeynep", { source_channel: "Tavsiye" });
    clinic.client("Ali", { client_status: "prospect" });
    expect(page(clinic, "new-clients")).toHaveLength(2);

    const notice = topic(clinic, "kvkk", "notice", "Metin");
    const photo = topic(clinic, "foto", "consent", "Metin");
    for (const { id } of [notice, photo])
      clinic.add("consent.record", {
        client: told.id,
        notice: id,
        given_channel: "signature",
        decision: "given",
      });
    clinic.call("consent.withdraw", {
      client: told.id,
      notice: photo.id,
      channel: "verbal",
    });
    const states = (state: string) =>
      page(clinic, "consents", { state }).map((row) => row["name"]);
    expect(states("missing")).toEqual(["Ali"]);
    expect(states("withdrawn")).toEqual(["Zeynep"]);
    clinic.change("consent.notice", notice, { text: "Yeni metin" });
    expect(states("older")).toEqual(["Zeynep"]);

    const weight = clinic.add("forms.measure-type", {
      name: "Kilo",
      code: "kilo",
      ref_high: 700_000,
    });
    clinic.call("forms.measure.save", {
      client: told.id,
      on: DAY,
      items: [
        { type: weight.id, value: 600_000 },
        { type: weight.id, value: 800_000 },
      ],
    });
    expect(page(clinic, "measurements").map((row) => row["ref_high"])).toEqual([
      700_000, 700_000,
    ]);
  });
});
