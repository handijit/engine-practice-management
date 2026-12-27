// What a day at a practice rarely meets, and still must not go wrong.
import { fillMarks } from "@handijitcom/engine-practice-management";
import { describe, expect, it, vi } from "vitest";

import { DAY, openPractice, tl, versionOf } from "../support/practice";
import type { Practice, Row, Values } from "../support/practice";

const words = (clinic: Practice, output: string, record: string, params = {}) =>
  clinic
    .call<{ html: string }>("outputs.render", { output, record, params })
    .html.replace(/<[^>]+>/g, " ");
const run = (clinic: Practice, sql: string, ...values: string[]): void => {
  clinic
    .engine()
    .data.db.prepare(sql)
    .run(...values);
};

describe("a text's blanks", () => {
  it("are filled where there is a value; the rest stand as written", () => {
    expect(fillMarks("{kurum}, {yer}, {gün}", { kurum: "Nar", yer: "" })).toBe(
      "Nar, {yer}, {gün}"
    );
  });
});

describe("a record that is not there", () => {
  it("is said so, whichever list it is asked of", () => {
    const clinic = openPractice();
    const { id } = clinic.client("Zeynep");
    for (const channel of [
      "consent.record",
      "party.coverage",
      "party.animal",
      "retention.rule",
    ])
      expect(clinic.refusal(`${channel}:get`, id), channel).toBe("NOT_FOUND");
  });
});

describe("a file", () => {
  it("without a phone opens, and one whose specialist's card is gone says who it was", () => {
    const clinic = openPractice();
    const doctor = clinic.employee("Dr. Ayşe Tan");
    const client = clinic.client("Zeynep", {
      phone: null,
      primary_staff: doctor.id,
    });
    expect(clinic.file(client.id)).toMatchObject({
      contact: { phone: null },
      primaryStaff: "Dr. Ayşe Tan",
    });
    run(clinic, "DELETE FROM practice_client_group");
    run(
      clinic,
      "UPDATE employee_staff SET deleted_at = '2026-12-22T00:00:00.000Z' WHERE id = ?",
      doctor.id
    );
    expect(clinic.file(client.id)).toMatchObject({
      primaryStaff: "Dr. Ayşe Tan",
    });
    expect(words(clinic, "client-card", client.id)).toContain("Zeynep");
  });

  it("is looked for among the cards with a file; an owner has none", () => {
    const clinic = openPractice();
    clinic.owner("Deniz Ak", { phone: "0532 100 90 90" });
    expect(
      clinic.call("party.duplicates.find", { phone: "0532 100 90 90" })
    ).toEqual([]);
  });

  it("prints what a later module keeps of it, its hours as the wall clock says", () => {
    const clinic = openPractice({
      sector: {
        operations: ({ hooks }) => {
          hooks.dossier.push(() => [
            {
              name: "Randevular",
              columns: [{ header: "Zaman", kind: "datetime" }],
              rows: [[new Date("2026-12-22T09:05:00Z")]],
            },
          ]);
          return {};
        },
      },
    });
    expect(words(clinic, "client-card", clinic.client("Zeynep").id)).toContain(
      "22.12.2026 09:05"
    );
  });

  it("merged with another keeps its own sex and source where it has them", () => {
    const clinic = openPractice();
    const [keep, merge] = [
      clinic.client("Ali Can", { sex: "male", source_channel: "Komşusu" }),
      clinic.client("Ali Can", { sex: "female", source_channel: "Afiş" }),
    ];
    clinic.call("party.duplicates.merge", {
      keep: keep.id,
      merge: merge.id,
      version: merge.version,
    });
    expect(clinic.get("party.client", keep.id)).toMatchObject({
      sex: "male",
      source_channel: "Komşusu",
    });
  });

  it("of a relative who is a patient too stays as it is when only the phone changes", () => {
    const clinic = openPractice();
    const mother = clinic.client("Ece Can");
    const relation = clinic.add("party.relation", {
      client: clinic.client("Ali Can").id,
      name: "Ece Can",
      phone: mother["phone"],
      relation_kind: "parent",
    });
    clinic.change("party.relation", relation, { phone: "0532 100 77 77" });
    expect(clinic.get("party.client", mother.id)).toMatchObject({
      name: "Ece Can",
      phone: "+905321007777",
      version: mother.version + 1,
    });
  });
});

describe("a measurement", () => {
  const kilo = 700_000;
  const set = (clinic: Practice) => {
    const client = clinic.client("Zeynep");
    const type = clinic.add("forms.measure-type", {
      name: "Kilo",
      code: "kilo",
    });
    const twice = clinic.add("forms.measure-type", {
      name: "İki kat",
      code: "kat",
      formula: "kilo * 2",
    });
    const save = (on: string, more: Values = {}): void => {
      clinic.call("forms.measure.save", {
        client: client.id,
        on,
        items: [{ type: type.id, value: kilo, ...more }],
      });
    };
    const rows = (typeId = type.id) =>
      clinic.read<{ id: string; version: number; measured_on: string }>(
        `SELECT id, version, measured_on FROM practice_measurement
         WHERE measure_type_id = ? AND deleted_at IS NULL ORDER BY measured_on`,
        typeId
      );
    return { client, type, twice, save, rows };
  };

  it("moved to a later day takes what was worked out from it along", () => {
    const clinic = openPractice();
    const { twice, save, rows } = set(clinic);
    save("2026-12-01");
    const [row] = rows();
    save("2026-12-10", { id: row?.id, version: row?.version });
    expect(rows(twice.id).map((each) => each.measured_on)).toEqual([
      "2026-12-10",
    ]);
    const [before] = rows(twice.id);
    const [now] = rows();
    save("2026-12-10", { id: now?.id, version: now?.version });
    expect(rows(twice.id)).toEqual([before]);
  });

  it("is kept when the set of formulas no longer reads, and removed when its type is gone", () => {
    const clinic = openPractice();
    const { type, twice, save, rows } = set(clinic);
    run(
      clinic,
      "UPDATE practice_measure_type SET formula = 'yok +' WHERE id = ?",
      twice.id
    );
    save(DAY);
    expect(rows()).toHaveLength(1);
    run(
      clinic,
      "UPDATE practice_measure_type SET deleted_at = '2026-12-22T00:00:00.000Z' WHERE id = ?",
      type.id
    );
    const [row] = rows();
    clinic.call("forms.measure.remove", { id: row?.id, version: row?.version });
    expect(rows()).toHaveLength(0);
  });
});

describe("an institution and its prices", () => {
  it("with a price list is not removed; a list may begin empty", () => {
    const clinic = openPractice();
    const axa = clinic.institution("Anadolu Sigorta");
    clinic.add("services.price-list", {
      name: "2027",
      institution: axa.id,
    });
    expect(clinic.refusal("party.institution:remove", versionOf(axa))).toBe(
      "BLOCKED"
    );
  });
});

describe("a consent's paper", () => {
  it("is printed without an address too", () => {
    const clinic = openPractice();
    const client = clinic.client("Zeynep");
    const topic = clinic.add("consent.notice", {
      code: "foto",
      title: "Fotoğraf",
      notice_kind: "consent",
      text: "Fotoğrafım çekilebilir.",
    });
    const consent = clinic.add("consent.record", {
      client: client.id,
      notice: topic.id,
      decision: "given",
      given_channel: "verbal",
    });
    expect(
      words(clinic, "consent", client.id, { record: consent.id })
    ).toContain("Fotoğrafım çekilebilir.");
  });
});

describe("a form's template and a field of one's own", () => {
  it("are refused with the words of what is wrong", () => {
    const clinic = openPractice();
    const branch = clinic.add("staff.skill", { name: "Psikoloji" });
    // A template is opened before its questions, and is published with at least one.
    const template = clinic.add("forms.template", {
      code: "yeni",
      name: "Yeni",
      kind: "scale",
      discipline: branch.id,
    });
    const { version } = clinic.call<{ version: number }>(
      "forms.template.fields.get",
      { id: template.id }
    );
    expect(
      clinic.refusal("forms.template.publish", { id: template.id, version })
    ).toBe("INVALID");
    const { field } = clinic.call<{ field: Row }>("forms.custom-field.save", {
      entity: "client",
      field: { key: "is", label: "İş", type: "text" },
    });
    expect(
      clinic.refusal("forms.custom-field.save", {
        entity: "client",
        id: field.id,
        version: field.version + 5,
        field: { label: "Meslek" },
      })
    ).toMatch(/CONFLICT/);
  });
});

describe("destroying", () => {
  it("says whether the practice wrote a period, and one that fails stays unfinished", async () => {
    const clinic = openPractice();
    const rule = clinic.add("retention.rule", {
      subject: "party.contact",
      period: 1,
      unit: "year",
      legal_basis: "Kurumun saklama politikası",
    });
    expect(rule).toBeDefined();
    expect(clinic.call("retention.status")).toMatchObject({ hasRule: true });
    const client = clinic.client("Zeynep");
    const { disposal } = clinic.engine().privacy;
    const resume = vi
      .spyOn(disposal, "resume")
      .mockRejectedValueOnce(new Error("disk full"));
    clinic.call("retention.dispose", {
      reason: "request",
      items: [
        {
          subject: "party.contact",
          id: client["contact_id"],
          method: "delete",
        },
      ],
    });
    await vi.waitFor(() => expect(resume).toHaveBeenCalled());
    expect(clinic.call("retention.status")).toMatchObject({ unfinished: 1 });
  });

  it("made anonymous, an account shared with someone keeps the bond", async () => {
    const clinic = openPractice();
    const [client, other] = [clinic.client("Zeynep"), clinic.client("Ali")];
    const { services } = clinic.engine();
    services.party.members.save({
      accountId: clinic.file(client.id).accountId,
      contactId: other["contact_id"],
      role: "family",
    } as never);
    const { run: id } = clinic.call<{ run: string }>("retention.dispose", {
      reason: "request",
      items: [
        {
          subject: "party.contact",
          id: client["contact_id"],
          method: "anonymize",
        },
      ],
    });
    await vi.waitFor(() =>
      expect(
        clinic.call<{ finishedAt: string | null }>("retention.run.get", { id })
          .finishedAt
      ).not.toBeNull()
    );
    expect(clinic.get("party.client", client.id)["name"]).toBe("Anonim kişi");
  });
});

describe("a person who leaves", () => {
  it("their files go first to whoever has fewer", () => {
    const clinic = openPractice();
    const [leaving, ali, efe] = [
      clinic.employee("Dr. Ece"),
      clinic.employee("Dr. Ali"),
      clinic.employee("Dr. Efe"),
    ];
    const files = [1, 2].map((at) =>
      clinic.client(`Hasta ${String(at)}`, { primary_staff: leaving.id })
    );
    expect(
      clinic.call("staff.handover.run", {
        staff: leaving.id,
        leftOn: DAY,
        targets: [ali.id, efe.id],
        assignments: { [(files[0] as Row).id]: ali.id },
      })
    ).toMatchObject({ shares: [{ clients: 1 }, { clients: 1 }] });
  });
});

describe("money the later modules take", () => {
  it("goes to the till and off the account", () => {
    const clinic = openPractice();
    const client = clinic.client("Zeynep", { opening_balance: tl(400) });
    const { treasury } = clinic.engine().services;
    const till = treasury.createAccount({
      kind: "cash",
      name: "Kasa",
    } as never);
    treasury.recordReceipt({
      accountId: till.id,
      partyAccountId: clinic.file(client.id).accountId,
      amount: tl(150),
      date: DAY,
      method: "cash",
    } as never);
    expect(clinic.file(client.id).account).toMatchObject({ balance: tl(250) });
  });
});

describe("a list of services brought in", () => {
  it("is taken back whole", () => {
    const clinic = openPractice();
    const { batchId } = clinic.answer<{ batchId: number }>(
      "services.service:import-commit",
      {
        fileName: "hizmetler.csv",
        mapping: { name: 0, sale_price: 1, vat_rate: 2 },
        rows: [
          ["Kontrol", "750", "10"],
          ["Muayene", "1500", "10"],
        ],
      }
    );
    expect(clinic.list("services.service").total).toBe(2);
    clinic.answer("services.service:import-undo", batchId);
    expect(clinic.list("services.service").total).toBe(0);
  });
});
