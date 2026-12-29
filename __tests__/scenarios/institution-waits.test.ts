// What waits at an institution is no debt of the person's: not in a list, not at the desk, not on paper.
import { describe, expect, it } from "vitest";

import { insuredVisit } from "../support/insured";
import { tl } from "../support/practice";

const row = (clinic: ReturnType<typeof insuredVisit>) =>
  [
    clinic.list("encounters.encounter").rows[0],
    clinic.list("billing.charge").rows[0],
  ] as const;

describe("work an institution pays a part of", () => {
  it("says the person's part and the institution's apart", () => {
    const clinic = insuredVisit();
    for (const each of row(clinic))
      expect(each).toMatchObject({
        total: tl(1000),
        open: tl(400),
        institution_open: tl(600),
      });
    clinic.collect(clinic.account, 400);
    for (const each of row(clinic))
      expect(each).toMatchObject({ open: 0, institution_open: tl(600) });
    // It still waits to be paid, though not by them.
    const unpaid = () =>
      clinic.list("billing.charge", { filters: { status: ["open"] } }).total;
    expect(unpaid()).toBe(1);
    clinic.collect(clinic.payer, 600);
    for (const each of row(clinic))
      expect(each).toMatchObject({ open: 0, institution_open: 0 });
    expect(unpaid()).toBe(0);
  });

  it("is asked of the person at the desk for their own part only", () => {
    const { account, call, collect, encounter } = insuredVisit();
    const owed = () => call("billing.encounter.debt", { encounter });
    expect(owed()).toMatchObject({ account, open: tl(400) });
    collect(account, 400);
    expect(owed()).toBeNull();
  });

  it("is on none of the person's papers as theirs", () => {
    const clinic = insuredVisit();
    const { account, call, ayse } = clinic;
    const { id: paid } = clinic.collect(account, 400);
    const paper = (output: string, record: string): string =>
      call<{ html: string }>("outputs.render", { output, record }).html;
    const receipt = paper("receipt", paid);
    expect(receipt).toContain("400,00");
    expect(receipt).not.toMatch(/600,00|1\.000,00/u);
    expect(paper("account-statement", account)).not.toMatch(
      /600,00|1\.000,00/u
    );
    const sheet = call<{ tables: { name: string; rows: unknown[][] }[] }>(
      "outputs.excel",
      { output: "client-card", record: ayse.id }
    ).tables.find(({ name }) => name === "Hesap");
    expect(sheet?.rows.map((cells) => cells.slice(2))).toEqual([
      [400, 0, 400],
      [0, 400, 0],
    ]);
  });
});
