import { describe, expect, it } from "vitest";

import { packJournal } from "@handijitcom/data/sqlite";
import { handedFiles } from "../../lib/sqlite/handover";
import { openPractice, versionOf } from "../support/practice";
import type { Row } from "../support/practice";

const HOURS = [
  { day: "1", start: "09:00", end: "12:00" },
  { day: "1", start: "13:00", end: "18:00" },
];

describe("a person of the staff", () => {
  it("has a column in the calendar with their hours, under their name now", () => {
    const clinic = openPractice();
    const { plan } = clinic.engine().services;
    const card = clinic.employee("Dr. Ece Er", { hours: HOURS });
    expect(card["hours"]).toEqual(HOURS);
    const renamed = clinic.change("staff.employee", card, {
      name: "Dr. Ece Can",
    });
    expect(renamed["hours"]).toEqual(HOURS);
    expect(plan.hours(card.id)).toHaveLength(2);
    expect(
      clinic.change("staff.employee", renamed, { title: "Uzman" })["title"]
    ).toBe("Uzman");
  });

  it("is found in the list by name, title and phone, however the number is written", () => {
    const clinic = openPractice();
    const ece = clinic.employee("Ece Er", {
      title: "Uzman",
      phone: "0532 555 12 34",
    });
    clinic.employee("Can Ak", { phone: "0533 111 22 33" });
    for (const search of [
      "ece",
      "uzman",
      "0532 555 12 34",
      "05325551234",
      "1234",
    ])
      expect(
        clinic.list("staff.employee", { search }).rows.map(({ id }) => id),
        search
      ).toEqual([ece.id]);
  });

  it("hours that end before they start, or meet, are refused", () => {
    const clinic = openPractice();
    for (const hours of [
      [{ day: "2", start: "12:00", end: "09:00" }],
      [
        { day: "2", start: "09:00", end: "12:00" },
        { day: "2", start: "11:00", end: "15:00" },
      ],
    ])
      expect(
        clinic.refusal("staff.employee:save", { name: "Ali", hours })
      ).toBe("INVALID");
  });

  it("is removed only while no file names them, and comes back", () => {
    const clinic = openPractice();
    const [used, free] = [
      clinic.employee("Dr. Ece"),
      clinic.employee("Dr. Ali"),
    ];
    clinic.client("Zeynep", { primary_staff: used.id });
    expect(clinic.refusal("staff.employee:remove", versionOf(used))).toBe(
      "BLOCKED"
    );
    clinic.call("staff.employee:remove", versionOf(free));
    expect(clinic.list("staff.employee").total).toBe(1);
    clinic.call("staff.employee:restore", {
      id: free.id,
      version: free.version + 1,
    });
    expect(clinic.list("staff.employee").total).toBe(2);
  });

  it("branches are the user's own list", () => {
    const clinic = openPractice();
    const branch = clinic.add("staff.skill", { name: "Ortodonti" });
    const card = clinic.employee("Dr. Ece", { skills: [branch.id] });
    expect(card["skills"]).toEqual([branch.id]);
    // One no longer used stays in the list, where it can be taken back into use.
    clinic.change("staff.skill", branch, { active: false });
    expect(clinic.list("staff.skill").rows).toMatchObject([
      { name: "Ortodonti", active: false },
    ]);
  });
});

describe("S12: a person who leaves", () => {
  it("their files are shared out evenly, the ones given by hand first", () => {
    const clinic = openPractice();
    const [leaving, ali, efe] = [
      clinic.employee("Dr. Ece"),
      clinic.employee("Dr. Ali"),
      clinic.employee("Dr. Efe"),
    ];
    const files = Array.from({ length: 5 }, (_, index) =>
      clinic.client(`Hasta ${index + 1}`, { primary_staff: leaving.id })
    );
    const [first, second] = files as [Row, Row];
    const leftOn = "2026-12-22";
    expect(
      clinic.call("staff.handover.preview", { staff: leaving.id, leftOn })
    ).toMatchObject({
      work: [
        { key: "clients", label: "Danışanlar", count: 5 },
        { key: "plans", count: 0 },
        { key: "appointments", label: "Gelecek randevular", count: 0 },
        { key: "followups", label: "Açık takip", count: 0 },
      ],
      clients: { length: 5 },
    });
    expect(
      clinic.call("staff.handover.run", {
        staff: leaving.id,
        leftOn,
        targets: [ali.id, efe.id],
        assignments: { [first.id]: efe.id, [second.id]: efe.id },
      })
    ).toEqual({
      shares: [
        { staff: ali.id, name: "Dr. Ali", clients: 3 },
        { staff: efe.id, name: "Dr. Efe", clients: 2 },
      ],
    });
    expect(clinic.get("party.client", first.id)["primary_staff"]).toBe(efe.id);
    expect(clinic.get("staff.employee", leaving.id)).toMatchObject({
      active: false,
      left_on: leftOn,
    });
    const handed = handedFiles(clinic.engine(), leaving.id, leftOn);
    expect(handed).toHaveLength(5);
    expect(handed[0]).toEqual({
      file_no: "00001",
      name: "Hasta 1",
      target: "Dr. Efe",
    });
    expect(
      clinic.refusal("staff.handover.run", {
        staff: leaving.id,
        leftOn,
        targets: [ali.id],
      })
    ).toBe("WRONG_STATUS");

    // The minutes print the same once the journal of those days is packed.
    const { data } = clinic.engine();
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
    expect(handedFiles(clinic.engine(), leaving.id, leftOn)).toEqual(handed);

    clinic.call("staff.return", { staff: leaving.id });
    expect(clinic.get("staff.employee", leaving.id)).toMatchObject({
      active: true,
      left_on: null,
    });
    expect(clinic.refusal("staff.return", { staff: leaving.id })).toBe(
      "WRONG_STATUS"
    );
  });

  it("says who takes over, and only someone who works here can", () => {
    const clinic = openPractice();
    const [leaving, ali, gone] = [
      clinic.employee("Dr. Ece"),
      clinic.employee("Dr. Ali"),
      clinic.employee("Dr. Eski"),
    ];
    const file = clinic.client("Zeynep", { primary_staff: leaving.id });
    const run = (more: Readonly<Record<string, unknown>>) =>
      clinic.refusal("staff.handover.run", {
        staff: leaving.id,
        leftOn: "2026-12-22",
        ...more,
      });
    clinic.call("staff.handover.run", {
      staff: gone.id,
      leftOn: "2026-12-22",
      targets: [],
    });
    expect(run({ targets: [] })).toBe("INVALID");
    expect(run({ targets: [leaving.id] })).toBe("INVALID");
    expect(run({ targets: [gone.id] })).toBe("INVALID");
    expect(
      run({ targets: [ali.id], assignments: { [file.id]: gone.id } })
    ).toBe("INVALID");
    expect(
      clinic.refusal("staff.handover.preview", {
        staff: file.id,
        leftOn: "2026-12-22",
      })
    ).toBe("NOT_FOUND");
  });

  it("a later module's work goes with its file", () => {
    const clinic = openPractice();
    const [leaving, ali] = [
      clinic.employee("Dr. Ece"),
      clinic.employee("Dr. Ali"),
    ];
    const file = clinic.client("Zeynep", { primary_staff: leaving.id });
    const seen: unknown[] = [];
    clinic.engine().hooks.staffWork.push({
      preview: () => [{ key: "plans", label: "Planlar", count: 2 }],
      handover: (staffId, targets, targetOf) => {
        seen.push([staffId, targets, [...targetOf]]);
      },
    });
    clinic.call("staff.handover.run", {
      staff: leaving.id,
      leftOn: "2026-12-22",
      targets: [ali.id],
    });
    expect(seen).toEqual([[leaving.id, [ali.id], [[file.id, ali.id]]]]);
  });
});
