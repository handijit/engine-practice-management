// Borç yaz: a debt written by hand. It is a debt like the others, and nothing else.
import { describe, expect, it } from "vitest";

import { DAY, openPractice, tl } from "../support/practice";
import type { Row, Values } from "../support/practice";

type Line = {
  document: string;
  label: string;
  debit: number;
  credit: number;
  balance: number;
};
const open = () => {
  const clinic = openPractice();
  const { answer, call } = clinic;
  const ayse = clinic.client("Ayşe Demir");
  const account = clinic.file(ayse.id).accountId;
  return {
    ...clinic,
    account,
    write: (more: Values = {}): string =>
      call<{ id: string }>("party.charge", {
        account,
        amount: tl(500),
        description: "Eski defterden",
        ...more,
      }).id,
    owes: (): number =>
      call<{ balance: number }>("party.account.state", { account }).balance,
    lines: (range: Values = {}): Line[] =>
      call<{ rows: Line[] }>("party.account.statement", { account, ...range })
        .rows,
    collect: (lira: number): void => {
      call("billing.collect", { account, amount: tl(lira), method: "cash" });
    },
    refused: (channel: string, input: Values) => {
      const given = answer<{
        ok: boolean;
        message: string;
        details?: Values;
        fields: { message: string }[];
      }>(channel, input);
      expect(given.ok).toBe(false);
      return given;
    },
  };
};

describe("a debt written by hand", () => {
  it("is one row of the statement, among the debtors, and collected like any other", () => {
    const { account, call, collect, lines, owes, write } = open();
    write();
    expect(lines()).toMatchObject([
      {
        document: "debt",
        label: "Borç · Eski defterden",
        debit: tl(500),
        balance: tl(500),
      },
    ]);
    const { rows } = call<{ rows: Row[] }>("party.account.debtors", {});
    expect(JSON.stringify(rows)).toContain(account);
    collect(200);
    expect(owes()).toBe(tl(300));
  });

  it("is no work, no money and no turnover", () => {
    const { list, read, write } = open();
    write();
    expect(list("billing.charge").rows).toEqual([]);
    expect(read("SELECT id FROM treasury_movement")).toEqual([]);
    expect(read("SELECT id FROM practice_charge_day")).toEqual([]);
  });

  it("is corrected and deleted, and the deletion taken back", () => {
    const { call, lines, owes, refused, write } = open();
    const charge = write();
    call("party.charge.change", {
      charge,
      amount: tl(650),
      description: "Eski defter, sayfa 3",
    });
    expect(call("party.charge.open", { charge })).toMatchObject({
      amount: tl(650),
      open: tl(650),
      description: "Eski defter, sayfa 3",
      isCancelled: false,
    });
    expect(lines()).toHaveLength(1);
    const before = call<Values>("party.charge.reverse", { charge });
    // The screen shows it and what took it back, crossed out; nothing of it is owed.
    expect(owes()).toBe(0);
    expect(lines()).toMatchObject([
      { debit: tl(650), isCancelled: true },
      { credit: tl(650), isReversal: true },
    ]);
    expect(refused("party.charge.reverse", { charge }).message).toBe(
      "Bu borç silinmiş."
    );
    call("party.charge.change", before);
    expect(owes()).toBe(tl(650));
  });

  it("is not taken back over what was written since", () => {
    const { call, later, lines, owes, refused, write } = open();
    const charge = write();
    const first = { amount: tl(500), date: DAY, description: "Eski defterden" };
    const second = { ...first, amount: tl(650) };
    call("party.charge.change", { charge, ...second, left: first });
    // The message of the first writing is still on another screen.
    for (const [channel, more] of [
      ["party.charge.reverse", {}],
      ["party.charge.change", second],
    ] as const)
      for (const left of [first, null])
        expect(refused(channel, { charge, ...more, left }).message).toBe(
          "Bu borç sonradan değişti; geri alınmadı."
        );
    expect(owes()).toBe(tl(650));
    // Corrected on a later day: every row of it opens the debt that stands.
    later(2);
    call("party.charge.change", { charge, ...first, left: second });
    const rows = lines() as unknown as { documentId: string }[];
    expect(rows.length).toBeGreaterThan(1);
    expect(new Set(rows.map(({ documentId }) => documentId))).toEqual(
      new Set([charge])
    );
    expect(call("party.charge.open", { charge })).toMatchObject({
      amount: tl(500),
      isCancelled: false,
    });
    call("party.charge.reverse", { charge, left: first });
    expect(
      refused("party.charge.reverse", { charge, left: first }).message
    ).toBe("Bu borç sonradan değişti; geri alınmadı.");
    call("party.charge.change", { charge, ...first, left: null });
    expect(owes()).toBe(tl(500));
  });

  it("asks what becomes of the money when less is owed than was paid", () => {
    const { call, collect, owes, refused, write } = open();
    const charge = write();
    collect(500);
    expect(
      refused("party.charge.change", {
        charge,
        amount: tl(300),
        description: "",
      })
    ).toMatchObject({
      message:
        "Bu borcun 500,00 TL kadarı tahsil edilmiş. 200,00 TL hesabında alacak olarak kalsın mı?",
      details: { accept: "collected" },
    });
    expect(refused("party.charge.reverse", { charge }).details).toEqual({
      accept: "collected",
    });
    expect(owes()).toBe(0);
    call("party.charge.reverse", { charge, accept: ["collected"] });
    expect(owes()).toBe(tl(-500));
  });

  it("leaves the days before as they were, and is written on no day to come", () => {
    const { account, call, later, lines, refused, write } = open();
    const charge = write();
    later(3);
    call("party.charge.reverse", { charge });
    expect(lines({ to: DAY })).toMatchObject([{ balance: tl(500) }]);
    expect(lines().at(-1)).toMatchObject({ balance: 0 });
    expect(
      refused("party.charge", { account, amount: tl(1), date: "2099-01-01" })
        .fields[0]?.message
    ).toBe("Borç ileri bir güne yazılmaz.");
  });
});
