import { mergeLeftovers } from "@handijitcom/engine-practice-management/testing";
import { definePracticeProgram } from "@handijitcom/engine-practice-management";
import { sampleOf } from "../../host/sample";
import { describe, expect, it } from "vitest";

import { attach } from "../support/documents";
import { DAY, openPractice, tl } from "../support/practice";
import type { Practice, Row, Values } from "../support/practice";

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

  describe.each(["person", "animal"] as const)("of a %s", (kind) => {
    /** Two files, a paper of the second about to run out, and a night after they became one. */
    const nightAfter = () => {
      const clinic = openPractice();
      const ece = clinic.owner("Ece Kaya");
      const file = () =>
        kind === "person"
          ? clinic.client("Ali Can")
          : clinic.animal("Pamuk", ece);
      const [kept, gone] = [file(), file()];
      attach(clinic, gone.id, "Rapor", { expiresOn: "2027-01-25" });
      merge(clinic, kept.id, gone.id);
      const night = (): void => {
        clinic.later(20);
        clinic.call("shell.day.start");
      };
      const open = () =>
        clinic.read<{ id: string; subject_id: string; version: number }>(
          `SELECT id, subject_id, version FROM reminder_followup
           WHERE deleted_at IS NULL AND closed_at IS NULL`
        );
      night();
      expect(open()).toMatchObject([{ subject_id: kept.id }]);
      return { clinic, file, gone, kept, night, open };
    };

    it("does not mind the calls a night opens, which go to their own file", () => {
      const { clinic, file, gone, kept, night, open } = nightAfter();
      const third = file();
      merge(clinic, kept.id, third.id);
      night();
      for (const { id } of [third, gone])
        clinic.call("party.duplicates.unmerge", { keep: kept.id, merge: id });
      expect(open()).toMatchObject([{ subject_id: gone.id }]);
      expect(
        clinic.read(
          "SELECT id FROM reminder_followup WHERE deleted_at IS NULL AND subject_id = ?",
          kept.id
        )
      ).toEqual([]);
    });

    it("is refused once somebody made one of those calls", () => {
      const { clinic, gone, kept, open } = nightAfter();
      const [call] = open();
      clinic.call("followups.result", {
        id: call?.id,
        version: call?.version,
        outcome: "unreachable",
      });
      expect(
        clinic.refusal("party.duplicates.unmerge", {
          keep: kept.id,
          merge: gone.id,
        })
      ).toBe("BLOCKED");
    });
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

  it("is refused once what the merge wrote was written over", () => {
    const clinic = openPractice();
    const ece = clinic.owner("Ece Kaya");
    const kept = clinic.animal("Pamuk", ece, { alert_note: "Isırır" });
    const gone = clinic.animal("Pamuk", ece, { alert_note: "Alerjik" });
    merge(clinic, kept.id, gone.id);
    clinic.change("party.animal", clinic.get("party.animal", kept.id), {
      alert_note: "Sakin",
    });
    expect(
      clinic.refusal("party.duplicates.unmerge", {
        keep: kept.id,
        merge: gone.id,
      })
    ).toBe("BLOCKED");
    expect(clinic.get("party.animal", kept.id)["alert_note"]).toBe("Sakin");
  });

  it("is refused while another file has the number of the one that comes back", () => {
    const clinic = openPractice();
    const ece = clinic.owner("Ece Kaya");
    const kept = clinic.animal("Pamuk", ece, { microchip: "900001" });
    const gone = clinic.animal("Pamuk", ece, { microchip: "900002" });
    merge(clinic, kept.id, gone.id);
    const other = clinic.animal("Duman", ece, { microchip: "900002" });
    const taken = { keep: kept.id, merge: gone.id };
    expect(clinic.refusal("party.duplicates.unmerge", taken)).toBe("BLOCKED");
    clinic.change("party.animal", other, { microchip: "900003" });
    clinic.call("party.duplicates.unmerge", taken);
    expect(clinic.get("party.animal", gone.id)["microchip"]).toBe("900002");
  });

  it("is found however much was written for other files since", () => {
    const clinic = openPractice();
    const ece = clinic.owner("Ece Kaya");
    const [kept, gone] = [
      clinic.animal("Pamuk", ece),
      clinic.animal("Pamuk", ece),
    ];
    const { journal } = clinic.engine().data;
    merge(clinic, kept.id, gone.id);
    const after = journal.lastSeq();
    while (journal.lastSeq() < after + 1000) clinic.owner("Can Ak");
    clinic.call("party.duplicates.unmerge", { keep: kept.id, merge: gone.id });
    expect(clinic.list("party.animal").total).toBe(2);
  });

  it("leaves a call made since with the file it was for", () => {
    const clinic = openPractice();
    const [kept, gone] = [clinic.client("Ali Can"), clinic.client("Ali Can")];
    const { id } = clinic.call<{ id: string }>("followups.add", {
      client: gone.id,
      dueOn: DAY,
      detail: "Kontrol",
    });
    merge(clinic, kept.id, gone.id);
    const call = () =>
      clinic.read<{ status: string; subject_id: string; version: number }>(
        "SELECT status, subject_id, version FROM reminder_followup WHERE id = ?",
        id
      )[0];
    clinic.call("followups.result", {
      id,
      version: call()?.version,
      outcome: "declined",
    });
    const { status } = call() ?? {};
    clinic.call("party.duplicates.unmerge", { keep: kept.id, merge: gone.id });
    expect(call()).toMatchObject({ status, subject_id: gone.id });
  });

  it("gives back the calls that came with a file and a night closed", () => {
    const clinic = openPractice();
    const [kept, ...gone] = [1, 2, 3].map(() => clinic.client("Ali Can"));
    const keep = kept?.id as string;
    for (const { id } of gone)
      attach(clinic, id, "Rapor", { expiresOn: "2027-01-02" });
    clinic.call("followups.scan");
    const calls = () =>
      clinic.read(
        `SELECT id, subject_id, status FROM reminder_followup
         WHERE deleted_at IS NULL ORDER BY id`
      );
    const before = calls();
    expect(before).toHaveLength(2);
    for (const { id } of gone) merge(clinic, keep, id);
    // Nobody is called for a paper that ran out three months ago.
    clinic.later(120);
    clinic.call("shell.day.start");
    expect(calls()).toMatchObject([
      { subject_id: keep, status: "closed" },
      { subject_id: keep, status: "closed" },
    ]);
    for (const { id } of gone.toReversed())
      clinic.call("party.duplicates.unmerge", { keep, merge: id });
    expect(calls()).toEqual(
      before.map((row) => ({ ...(row as Values), status: "closed" }))
    );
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

describe("the accounts of a merge taken back", () => {
  it.each([true, false])(
    "are called and found as their cards are (the one that went was renamed: %s)",
    (isRenamed) => {
      const clinic = openPractice();
      const kept = clinic.client("Ayşe Demir", { opening_balance: tl(10) });
      const gone = clinic.client("Ece Kaya", { opening_balance: tl(20) });
      const rename = ({ id }: Row, name: string): Row =>
        clinic.change("party.client", clinic.get("party.client", id), { name });
      if (isRenamed) rename(gone, "Fatma Aslan");
      const name = isRenamed ? "Fatma Aslan" : "Ece Kaya";
      merge(clinic, kept.id, gone.id);
      rename(kept, "Zeynep Kurt");
      clinic.call("party.duplicates.unmerge", {
        keep: kept.id,
        merge: gone.id,
      });
      expect(clinic.get("party.client", gone.id)["name"]).toBe(name);
      const accounts = clinic.read<{ name: string; search: string }>(
        "SELECT name, search FROM party_account WHERE deleted_at IS NULL ORDER BY code"
      );
      expect(accounts.map((account) => account.name)).toEqual([
        "Zeynep Kurt",
        name,
      ]);
      const found = ["zeynep kurt", name.toLowerCase(), "ayse demir"].map(
        (words) =>
          accounts.filter(({ search }) => search.includes(words)).length
      );
      expect(found).toEqual([1, 1, 0]);
    }
  );
});
