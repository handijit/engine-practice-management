// What a client owes from before is read on the account's statement, and on no other paper.
import {
  commercialDocumentPrintData,
  commercialDocumentTemplates,
} from "@handijitcom/domain-commercial-document";
import type { CommercialDocument } from "@handijitcom/domain-commercial-document";
import {
  createDocTemplateStore,
  createOutputs,
} from "@handijitcom/doc-template/sqlite";
import { describe, expect, it } from "vitest";

import { DAY, openPractice, tl } from "../support/practice";

/** The line a paper ended with until this version. */
const OLD_LINE = `{{#if account}}<table class="hd-totals hd-account">
<tr><td>Önceki borcunuz</td><td class="num">{{account.previous}}</td></tr>
<tr><td>Toplam borcunuz</td><td class="num">{{account.total}}</td></tr></table>{{/if}}`;
const OLD_DEBT = 777_777;

const openIndebted = () => {
  const clinic = openPractice();
  const { add, call } = clinic;
  const doctor = clinic.employee("Dr. Elif Kaya");
  const exam = add("services.service", {
    name: "Muayene",
    sale_price: 3_000_000,
    vat_rate: 1000,
    duration: 30,
  });
  const ayse = clinic.client("Ayşe Demir", { opening_balance: OLD_DEBT });
  const { accountId: account } = clinic.file(ayse.id);
  const invoice = (): string => {
    const { id: charge } = call<{ id: string }>("billing.charge.add", {
      client: ayse.id,
      product: exam.id,
    });
    const { id, version } = call<{ id: string; version: number }>(
      "billing.invoice.draft",
      { account, charges: [charge] }
    );
    return call<{ id: string }>("billing.invoice.issue", {
      invoice: id,
      version,
    }).id;
  };
  const print = (output: string, record: string): string =>
    call<{ html: string }>("outputs.render", { output, record }).html;
  return { ...clinic, account, ayse, doctor, exam, invoice, print };
};

describe("an older debt", () => {
  it("is on no paper of a piece of work", () => {
    const clinic = openIndebted();
    const { account, add, ayse, call, doctor, exam, invoice, print } = clinic;
    const papers: (readonly [string, string])[] = [["invoice", invoice()]];
    const { id: paid } = call<{ id: string }>("billing.collect", {
      account,
      amount: tl(100),
      method: "cash",
    });
    papers.push(["receipt", paid]);
    const { id: visit } = call<{ id: string }>("calendar.book", {
      client: ayse.id,
      service: exam.id,
      staff: doctor.id,
      startsAt: `${DAY}T16:00`,
    });
    papers.push(["appointment-card", visit]);
    const encounter = call<{ ids: string[] }>("encounters.open", {
      client: ayse.id,
      staff: doctor.id,
      kind: "Görüşme",
    }).ids[0] as string;
    papers.push(["info-note", encounter], ["session-sheet", encounter]);
    const plan = add("plans.plan", {
      client: ayse.id,
      title: "Tedavi planı",
      plan_kind: "treatment",
    });
    add("plans.item", { plan: plan.id, service: exam.id, quantity: 1 });
    papers.push(["plan", plan.id]);
    const { id: quote } = call<{ id: string }>("quotes.fromPlan", {
      plan: plan.id,
      validUntil: DAY,
    });
    papers.push(["quote", quote]);
    for (const [output, record] of papers) {
      const html = print(output, record);
      expect([output, /7\.\d{3},77|borcunuz/iu.exec(html)?.[0]]).toEqual([
        output,
        undefined,
      ]);
    }
    expect(print("account-statement", account)).toContain("7.777,77");
  });

  it("stays on the paper that was handed out with it, and only there", () => {
    const clinic = openIndebted();
    const { invoice, print } = clinic;
    const { data, outputs, services } = clinic.engine();
    const before = createOutputs({
      data,
      store: createDocTemplateStore(data),
      company: () => ({ name: "Örnek Klinik" }),
      stylesheet: "",
    });
    before.register({
      code: "invoice",
      layouts: {
        A4: commercialDocumentTemplates(undefined, { beforeFooter: OLD_LINE })
          .invoice,
      },
      data: (id, company) => ({
        ...commercialDocumentPrintData(
          services.documents.get(id) as CommercialDocument,
          { company }
        ),
        account: {
          previous: "7.777,77 TL borçlu",
          total: "8.077,77 TL borçlu",
        },
      }),
      frozen: () => true,
    });
    const old = invoice();
    // Its page as this version keeps it gives way to the one the old version kept.
    data.db
      .prepare("DELETE FROM doctemplate_print WHERE record_id = ?")
      .run(old);
    const kept = data.transaction(() => {
      before.install();
      return before.render({ output: "invoice", record: old, layout: "A4" })
        .html;
    });
    expect(kept).toContain("8.077,77 TL borçlu");
    // The program is updated: its own papers are installed over them.
    data.transaction(() => {
      outputs.install();
    });
    expect(print("invoice", old)).toContain("8.077,77 TL borçlu");
    expect(print("invoice", invoice())).not.toMatch(/borcunuz|borçlu/u);
  });
});
