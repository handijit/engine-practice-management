import type { DataTable } from "@handijitcom/data";
import { describe, expect, it } from "vitest";

import { DAY, openPractice, tl } from "../support/practice";
import type { Practice, Row, Values } from "../support/practice";

const examination = (practice: Practice): Row =>
  practice.add("services.service", {
    name: "Muayene",
    sale_price: 10_000_000,
    vat_rate: 1000,
    duration: 30,
  });

describe("a private note (S09)", () => {
  it("is on its encounter's page only: no search, paper, report or export has it", () => {
    const clinic = openPractice();
    const { call, client, employee, list } = clinic;
    const ayse = client("Ayşe Demir");
    const [encounter = ""] = call<{ ids: string[] }>("encounters.open", {
      client: ayse.id,
      staff: employee("Dr. Elif Kaya").id,
      kind: "Muayene",
    }).ids;
    call("encounters.save", {
      encounter,
      version: 1,
      privateNote: "Zürafa düşü",
      summary: "Uyku düzeni konuşuldu.",
    });
    call("encounters.close", { encounter, services: [] });

    expect(call("encounters.get", { encounter })).toMatchObject({
      privateNote: "Zürafa düşü",
    });
    expect(
      JSON.stringify(call("shell.search", { text: "zürafa" }))
    ).not.toContain(encounter);
    expect(list("encounters.encounter", { search: "zürafa" }).total).toBe(0);
    const paper = call<{ html: string }>("outputs.render", {
      output: "info-note",
      record: encounter,
    }).html;
    expect(paper).toContain("Uyku düzeni konuşuldu.");
    const tables = call<DataTable[]>("transfer.export.tables", {});
    expect(JSON.stringify(tables)).toContain("Ayşe Demir");
    for (const shown of [paper, tables])
      expect(JSON.stringify(shown)).not.toContain("Zürafa");
  });
});

describe("a client's account (S21)", () => {
  it("pays what was owed before the program first, and is late from the eleventh day", () => {
    const clinic = openPractice();
    const { call, client, file, later } = clinic;
    const veli = client("Veli Can", { opening_balance: tl(400) });
    const { accountId: account } = file(veli.id);
    const { id: charge } = call<{ id: string }>("billing.charge.add", {
      client: veli.id,
      product: examination(clinic).id,
      dueOn: "2027-01-01",
    });
    call("billing.collect", { account, amount: tl(600), method: "cash" });
    const state = (): Values => call("party.account.state", { account });
    expect(state()).toMatchObject({ balance: tl(800), overdueAmount: 0 });
    expect(call("billing.charge.open", { charge })).toMatchObject({
      debts: [{ amount: tl(1000), open: tl(800) }],
    });
    later(10);
    expect(state()).toMatchObject({ overdueAmount: 0 });
    later(1);
    expect(state()).toMatchObject({
      overdueAmount: tl(800),
      overdueDays: 1,
    });
    const statement = call<{ html: string }>("outputs.render", {
      output: "account-statement",
      record: account,
      params: { from: DAY, to: "2027-01-02" },
    }).html;
    expect(statement).toContain("Devir");
    expect(statement).toContain("800,00");
  });
});
