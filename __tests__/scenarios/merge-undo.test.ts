import { mergeLeftovers } from "@handijitcom/engine-practice-management/testing";
import { definePracticeProgram } from "@handijitcom/engine-practice-management";
import { sampleOf } from "../../host/sample";
import { describe, expect, it } from "vitest";

import { attach } from "../support/documents";
import { DAY, openPractice } from "../support/practice";
import type { Practice } from "../support/practice";

const merge = (clinic: Practice, keep: string, gone: string) =>
  clinic.call("party.duplicates.merge", {
    keep,
    merge: gone,
    version: clinic.file(gone).client.version,
  });
const last = (clinic: Practice, client: string) =>
  clinic.call("party.duplicates.merged", { client });

const FILE = [
  "attachment_document",
  "dynamicform_response",
  "entitlement_package",
  "practice_appointment",
  "practice_charge",
  "practice_client",
  "practice_coverage",
  "practice_encounter",
  "practice_lab_order",
  "practice_measurement",
  "practice_plan",
  "practice_reception",
  "practice_usage",
  "practice_waitlist",
  "reminder_followup",
  "scheduling_appointment",
];
/** What a merge of two of the sample's files writes to: every one of them comes back. */
const MOVED = {
  animals: FILE,
  people: [
    ...FILE,
    "billingschedule_plan",
    "party_account",
    "party_contact_link",
    "party_item_due",
    "party_movement",
    "party_open_item",
    "practice_client_group_member",
    "practice_invoice_payer",
    "privacy_consent",
    "treasury_movement",
  ],
};

describe("a merge taken back", () => {
  it.each(["people", "animals"] as const)(
    "gives every row of the sample's %s back, whichever two were joined",
    (clients) => {
      const program = definePracticeProgram({
        id: "sample-test",
        name: "Sample Test",
        glyph: "program-frame",
        clients,
      });
      const clinic = openPractice({
        program,
        sector: { sample: sampleOf({ clients }) },
      });
      clinic.call("sample.load");
      const { data } = clinic.engine();
      const files = clinic.read<{ id: string; contact_id: string }>(
        "SELECT id, contact_id FROM practice_client WHERE deleted_at IS NULL"
      );
      // What the sample has none of: a document, an invoice made out to a firm, instalments.
      const services = clinic.list("services.service").rows;
      clinic.institution("Yıldız Tekstil", { kind: "company" });
      const [firm] = clinic.call<{ rows: { id: string }[] }>(
        "billing.invoice.recipients",
        { search: "Yıldız" }
      ).rows;
      for (const [index, { id }] of files.entries()) {
        attach(clinic, id, "Rapor", { category: "Rapor" }, "abcdef"[index]);
        const charge = (): string =>
          clinic.call<{ id: string }>("billing.charge.add", {
            client: id,
            product: services[0]?.id,
          }).id;
        const invoice = clinic.call<{ id: string; version: number }>(
          "billing.invoice.draft",
          {
            account:
              clinic.file(id).payer?.account ?? clinic.file(id).accountId,
            charges: [charge()],
            recipient: firm?.id,
          }
        );
        clinic.call("billing.invoice.issue", {
          invoice: invoice.id,
          version: invoice.version,
        });
        clinic.call("billing.plan.create", {
          client: id,
          charges: [charge()],
          count: 3,
          firstDue: DAY,
        });
      }
      const moved = new Set<string>();
      for (const keep of files)
        for (const gone of files) {
          if (keep === gone) continue;
          if (clients === "animals")
            data.db
              .prepare("UPDATE practice_client SET contact_id = ? WHERE id = ?")
              .run(keep.contact_id, gone.id);
          const found = mergeLeftovers(clinic, {
            keep: keep.id,
            merge: gone.id,
          });
          expect(found.left).toEqual([]);
          for (const table of found.moved) moved.add(table);
          if (clients === "animals")
            data.db
              .prepare("UPDATE practice_client SET contact_id = ? WHERE id = ?")
              .run(gone.contact_id, gone.id);
        }
      expect([...moved]).toEqual(expect.arrayContaining([...MOVED[clients]]));
    },
    60_000
  );

  it("gives an animal's file back, its chip and what finds it", () => {
    const clinic = openPractice({
      program: definePracticeProgram({
        id: "vet",
        name: "Vet",
        glyph: "program-frame",
      }),
    });
    const ece = clinic.owner("Ece Kaya");
    const kept = clinic.animal("Pamuk", ece, { alert_note: "Isırır" });
    const gone = clinic.animal("Pamuk", ece, {
      microchip: "900001",
      alert_note: "Alerjik",
    });
    const found = mergeLeftovers(clinic, {
      keep: kept.id,
      merge: gone.id,
    });
    expect(found.left).toEqual([]);
    expect(last(clinic, kept.id)).toBeNull();
    expect(
      clinic.list("party.animal", { search: "900001" }).rows
    ).toMatchObject([{ id: gone.id }]);

    // An earlier one can come back after a later one has, and not before it.
    const third = clinic.animal("Pamuk", ece);
    merge(clinic, kept.id, gone.id);
    merge(clinic, kept.id, third.id);
    expect(last(clinic, kept.id)).toEqual({ id: third.id, name: "Pamuk" });
    expect(
      clinic.refusal("party.duplicates.unmerge", {
        keep: kept.id,
        merge: gone.id,
      })
    ).toBe("CONFLICT");
    for (const { id } of [third, gone])
      clinic.call("party.duplicates.unmerge", { keep: kept.id, merge: id });
    expect(clinic.list("party.animal").total).toBe(3);
  });

  it("does not mind the calls a night opens, which go to their own files", () => {
    const clinic = openPractice();
    const [kept, gone] = [clinic.client("Ali Can"), clinic.client("Ali Can")];
    attach(clinic, gone.id, "Rapor", { expiresOn: "2027-01-25" });
    merge(clinic, kept.id, gone.id);
    clinic.later(20);
    clinic.call("shell.day.start");
    const open = () =>
      clinic.read(
        `SELECT subject_id FROM reminder_followup
         WHERE deleted_at IS NULL AND closed_at IS NULL`
      );
    expect(open()).toEqual([{ subject_id: kept.id }]);
    clinic.call("party.duplicates.unmerge", { keep: kept.id, merge: gone.id });
    expect(open()).toEqual([{ subject_id: gone.id }]);
  });

  it("is refused once anything was written for the one file", () => {
    const clinic = openPractice();
    const doctor = clinic.employee("Elif Demir");
    const ece = clinic.owner("Ece Kaya");
    for (const [kept, gone] of [
      [clinic.client("Ali Can"), clinic.client("Ali Can")],
      [clinic.animal("Pamuk", ece), clinic.animal("Pamuk", ece)],
    ] as const) {
      merge(clinic, kept.id, gone.id);
      clinic.call("encounters.open", {
        client: kept.id,
        staff: doctor.id,
        kind: "Muayene",
      });
      const taken = { keep: kept.id, merge: gone.id };
      expect(clinic.refusal("party.duplicates.unmerge", taken)).toBe("BLOCKED");
      expect(clinic.refusal("party.client:get", gone.id)).toBe("NOT_FOUND");
    }
  });

  it("is not offered for one an earlier version made", () => {
    const clinic = openPractice();
    const ece = clinic.owner("Ece Kaya");
    const { data, services } = clinic.engine();
    const [kept, gone] = [
      clinic.animal("Boncuk", ece),
      clinic.animal("Boncuk", ece),
    ];
    data.transaction(() => services.mergeFiles(gone.id, kept.id));
    expect(last(clinic, kept.id)).toBeNull();
    const [one, two] = [clinic.client("Ali Can"), clinic.client("Ali Can")];
    merge(clinic, one.id, two.id);
    expect(last(clinic, one.id)).toEqual({ id: two.id, name: "Ali Can" });
    data.db
      .prepare(
        "DELETE FROM data_journal WHERE json_extract(changes, '$.event') = 'party.contact.merged'"
      )
      .run();
    expect(last(clinic, one.id)).toBeNull();
  });
});
