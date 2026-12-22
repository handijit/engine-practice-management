import {
  auditPartyMerge,
  findPartyReferences,
} from "@handijitcom/domain-party/testing";
import { describe, expect, it } from "vitest";

import { openPractice } from "../support/practice";

const SOURCE = "names the document a row came from, not a person";

/** The columns that never name a card, though their name could. */
const EXEMPT = {
  "access_scope_assignment.value_id": "the program has no users",
  "billingschedule_accrual.source_id": SOURCE,
  "billingschedule_charge.base_id": SOURCE,
  "billingschedule_due_override.source_id": SOURCE,
  "billingschedule_plan.source_id": SOURCE,
  "billingschedule_schedule.source_id": SOURCE,
  "commercialdocument_document.origin_id": SOURCE,
  "commercialdocument_line.origin_id": SOURCE,
  "practice_charge.source_id": SOURCE,
  "print_job.source_id": SOURCE,
  "privacy_destruction_item.subject_id":
    "the destruction record keeps the id that was destroyed",
  "scheduling_allocation.owner_id": "names a booking",
  "stock_reservation.source_id": SOURCE,
  "treasury_account.owner_id": "a till belongs to a person of the staff",
  "treasury_deposit.source_id": SOURCE,
  "treasury_expected_receipt.source_id": SOURCE,
  "treasury_movement.source_id": SOURCE,
};

describe("ORTAK section 17: a merge moves every bond", () => {
  it("of every table of the file", () => {
    const clinic = openPractice();
    const { data, services } = clinic.engine();
    const audit = auditPartyMerge({
      data,
      party: services.party,
      newCard: () => {
        const client = clinic.client("Zeynep Karadağ");
        return {
          "party.contact": client["contact_id"] as string,
          "party.account": client["account_id"] as string,
          "practice.client": client.id,
        };
      },
      exempt: EXEMPT,
    });
    expect(audit.problems).toEqual([]);
    expect(audit.checked.length).toBeGreaterThan(40);
  });

  it("and leaves no id of the one that went in any live row", () => {
    const clinic = openPractice();
    const { data } = clinic.engine();
    const [kept, going] = [clinic.client("Ali Can"), clinic.client("Ali Can")];
    clinic.add("party.relation", {
      client: going.id,
      name: "Ece Can",
      is_payer: true,
    });
    clinic.call("party.duplicates.merge", {
      keep: kept.id,
      merge: going.id,
      version: clinic.get("party.client", going.id).version,
    });
    for (const field of ["id", "contact_id", "account_id"])
      expect(findPartyReferences(data.db, going[field] as string)).toEqual([]);
    expect(clinic.file(kept.id).payer).toMatchObject({ name: "Ece Can" });
  });
});

describe("two files with a payer each", () => {
  it("keep the one the kept file names, and one to call first", () => {
    const clinic = openPractice();
    const [kept, going] = [clinic.client("Ali Can"), clinic.client("Ali Can")];
    for (const [file, name] of [
      [kept, "Ece Can"],
      [going, "Efe Can"],
    ] as const)
      clinic.add("party.relation", {
        client: file.id,
        name,
        is_payer: true,
        is_primary: true,
      });
    clinic.call("party.duplicates.merge", {
      keep: kept.id,
      merge: going.id,
      version: clinic.get("party.client", going.id).version,
    });
    const file = clinic.file(kept.id);
    expect(file.payer).toMatchObject({ name: "Ece Can" });
    const relations = [...file.relations].sort((a, b) =>
      String(a["name"]).localeCompare(String(b["name"]), "tr")
    );
    expect(relations).toMatchObject([
      { name: "Ece Can", is_payer: true, is_primary: true },
      { name: "Efe Can", is_payer: false, is_primary: false },
    ]);
  });
});
