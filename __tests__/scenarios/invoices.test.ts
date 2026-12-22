import { describe, expect, it } from "vitest";

import { DAY, openPractice, tl, versionOf } from "../support/practice";
import type { Row, Values } from "../support/practice";

type Draft = { readonly id: string; readonly version: number };
type Issued = { readonly id: string; readonly number: string };

/** A clinic whose institution pays 70 % of an examination, and none of the second service. */
const openOffice = () => {
  const practice = openPractice();
  const { add, answer, call, client, institution } = practice;
  const service = (name: string, lira: number, more: Values = {}): Row =>
    add("services.service", {
      name,
      sale_price: lira * 10_000,
      vat_rate: 1000,
      duration: 30,
      ...more,
    });
  const exam = service("Muayene", 1000);
  const extra = service("Rapor", 300);
  const axa = institution("AXA Sigorta A.Ş.", {
    tax_number: "0920011837",
    e_invoice: true,
    city: "İstanbul",
  });
  const axaAccount = axa["account_id"] as string;
  const ayse = client("Ayşe Demir");
  add("party.coverage", {
    client: ayse.id,
    institution: axa.id,
    policy_no: "P-77",
  });
  add("services.coverage-rule", { institution: axaAccount, rate: 7000 });
  add("services.coverage-rule", {
    institution: axaAccount,
    service: extra.id,
    share_kind: "excluded",
  });
  const account = practice.file(ayse.id).accountId;
  const owe = (product: Row): string =>
    call<{ id: string }>("billing.charge.add", {
      client: ayse.id,
      product: product.id,
    }).id;
  const issue = (of: string, charges: readonly string[]): Issued => {
    const { id, version } = call<Draft>("billing.invoice.draft", {
      account: of,
      charges,
    });
    return call<Issued>("billing.invoice.issue", { invoice: id, version });
  };
  return {
    ...practice,
    account,
    axa,
    axaAccount,
    ayse,
    exam,
    extra,
    issue,
    owe,
    service,
    balance: (of: string): number =>
      call<{ balance: number }>("party.account.state", { account: of }).balance,
    open: (invoice: string) =>
      call<{
        document: {
          lines: { description: string }[];
          totals: { payable: number };
        };
        open: number;
        returned: string;
        related: Issued[];
      }>("billing.invoice.open", { invoice }),
    refusal: (channel: string, input: unknown): string => {
      const given = answer<{
        ok: boolean;
        message: string;
        fields: { message: string }[];
      }>(channel, input);
      expect(given.ok).toBe(false);
      return given.fields[0]?.message ?? given.message;
    },
  };
};

describe("an invoice", () => {
  it("writes each payer's part and no debt (S03, S20)", () => {
    const office = openOffice();
    const charges = [office.owe(office.exam), office.owe(office.extra)];
    expect([
      office.balance(office.axaAccount),
      office.balance(office.account),
    ]).toEqual([tl(700), tl(600)]);
    const statement = office.call<{ rows: Values[]; share: number }>(
      "billing.institution.statement",
      { account: office.axaAccount, from: DAY, to: DAY }
    );
    expect(statement).toMatchObject({
      share: tl(700),
      rows: [
        {
          name: "Ayşe Demir",
          policyNo: "P-77",
          what: "Muayene",
          isInvoiced: false,
          open: tl(700),
        },
      ],
    });
    const institution = office.issue(office.axaAccount, [charges[0] as string]);
    const own = office.issue(office.account, charges);
    expect(institution.number).toMatch(/^EFT/);
    expect(own.number).toMatch(/^SFT/);
    expect(office.open(institution.id)).toMatchObject({
      open: tl(700),
      returned: "none",
      document: {
        totals: { payable: tl(700) },
        lines: [{ description: "Muayene · Ayşe Demir" }],
      },
    });
    expect(office.open(own.id).document.totals.payable).toBe(tl(600));
    expect([
      office.balance(office.axaAccount),
      office.balance(office.account),
    ]).toEqual([tl(700), tl(600)]);
    expect(
      office.call<{ rows: Values[] }>("billing.institution.statement", {
        account: office.axaAccount,
        from: DAY,
        to: DAY,
      }).rows
    ).toMatchObject([{ isInvoiced: true }]);
    expect(
      office.refusal("billing.invoice.draft", {
        account: office.account,
        charges: [charges[0]],
      })
    ).toContain("faturası zaten var");
    expect(
      office.refusal("billing.charge.cancel", {
        charge: charges[1],
        reason: "Vazgeçti",
      })
    ).toBe("Bu ücretin faturası kesildi; önce faturayı iade edin.");
  });

  it("prints what was owed before it, and what is owed with it", () => {
    const office = openOffice();
    office.owe(office.extra);
    const { id } = office.issue(office.account, [office.owe(office.extra)]);
    const { html, title } = office.call<{ html: string; title: string }>(
      "outputs.render",
      { output: "invoice", record: id }
    );
    expect(title).toMatch(/^Fatura SFT/);
    expect(html).toContain("600,00");
  });

  it("says an institution its period, with names or without (S03)", () => {
    const office = openOffice();
    office.owe(office.exam);
    const ask = (output: string, params: Record<string, unknown>) =>
      office.call<{ html: string }>(output, {
        output: "institution-statement",
        record: office.axaAccount,
        params,
      });
    const period = { from: "2026-12-01", to: "2026-12-31" };
    const { html } = ask("outputs.render", period);
    expect(html).toContain("AXA Sigorta");
    expect(html).toContain("Ayşe Demir");
    const blind = { ...period, anonymous: true };
    expect(ask("outputs.render", blind).html).not.toContain("Ayşe");
    expect(JSON.stringify(ask("outputs.excel", period))).toContain("Ayşe");
    expect(JSON.stringify(ask("outputs.excel", blind))).not.toContain("Ayşe");
    const refused = (record: string, params: Record<string, unknown>) =>
      office.refusal("outputs.render", {
        output: "institution-statement",
        record,
        params,
      });
    expect(refused(office.axaAccount, { from: "2026-12-01" })).toBe(
      "Dönemi seçin."
    );
    expect(refused(office.ayse.id, period)).toBe("Kurum bulunamadı.");
  });

  it("given back takes the debt with it, once no invoice of the charge is left (S20)", () => {
    const office = openOffice();
    const [exam, extra] = [office.owe(office.exam), office.owe(office.extra)];
    const institution = office.issue(office.axaAccount, [exam]);
    const own = office.issue(office.account, [exam, extra]);
    const back = (invoice: string, charges: readonly string[] | null = null) =>
      office.call<Issued & { cancelled: number }>("billing.invoice.return", {
        invoice,
        charges,
        reason: "Yapılmadı",
      });
    expect(back(own.id, [extra])).toMatchObject({ cancelled: 1 });
    expect(office.balance(office.account)).toBe(tl(300));
    expect(office.open(own.id)).toMatchObject({ returned: "partial" });
    expect(back(own.id)).toMatchObject({ cancelled: 0 });
    expect(office.balance(office.account)).toBe(tl(300));
    const last = back(institution.id);
    expect(last).toMatchObject({ cancelled: 1 });
    expect([
      office.balance(office.axaAccount),
      office.balance(office.account),
    ]).toEqual([0, 0]);
    expect(office.open(institution.id)).toMatchObject({
      returned: "full",
      related: [{ id: last.id }],
      open: 0,
    });
    expect(
      office.call<{ title: string }>("outputs.render", {
        output: "invoice",
        record: last.id,
      }).title
    ).toMatch(/^İade faturası/);
    expect(
      office.refusal("billing.invoice.return", {
        invoice: own.id,
        reason: "Yine",
      })
    ).toBe("Bu faturada iade edilecek satır yok.");
    expect(
      office.refusal("billing.invoice.return", {
        invoice: last.id,
        reason: "İadenin iadesi",
      })
    ).toBe("Yalnız kesilmiş fatura iade edilir.");
  });

  it("knows what its file misses, and keeps the e-document's number", () => {
    const office = openOffice();
    const exam = office.owe(office.exam);
    const institution = office.issue(office.axaAccount, [exam]);
    const own = office.issue(office.account, [exam]);
    const check = office.call<{ kind: string; issues: { message: string }[] }>(
      "billing.invoice.eInvoice.check",
      { invoice: institution.id }
    );
    expect(check.kind).toBe("efatura");
    expect(JSON.stringify(check.issues)).toContain("ilçesini");
    expect(
      office.refusal("billing.invoice.eInvoice", { invoice: institution.id })
    ).not.toBe("");
    expect(
      office.call("billing.invoice.eArchive.portal", { invoice: own.id })
    ).toBeTruthy();
    const waiting = () =>
      office.list("billing.invoice", { filters: { "no-e-document": true } })
        .total;
    expect(waiting()).toBe(2);
    const uuid = "7f0c2f1e-5a3b-4d52-9d3a-0d6a4b1c2e3f";
    office.call("billing.invoice.eDocument", {
      invoice: own.id,
      number: "ABC2026000000001",
      uuid,
    });
    expect(waiting()).toBe(1);
    office.call("billing.invoice.eDocument", {
      invoice: own.id,
      number: "",
      uuid: "",
    });
    expect(waiting()).toBe(2);
  });

  it("is refused for a charge that is not the account's, and as a draft holds its charge", () => {
    const office = openOffice();
    const extra = office.owe(office.extra);
    expect(
      office.refusal("billing.invoice.draft", {
        account: office.axaAccount,
        charges: [extra],
      })
    ).toContain("bu hesabın değil");
    const draft = office.call<Draft>("billing.invoice.draft", {
      account: office.account,
      charges: [extra],
    });
    expect(
      office.refusal("billing.charge.change", { charge: extra, price: tl(1) })
    ).toBe("Bu ücretin fatura taslağı var; önce taslağı silin.");
    office.call("billing.invoice:remove", draft);
    office.call("billing.charge.change", { charge: extra, price: tl(1) });
    expect(
      office.refusal("billing.invoice.open", { invoice: office.ayse.id })
    ).toBe("Fatura bulunamadı.");
    expect(
      office.refusal("billing.institution.statement", {
        account: office.axaAccount,
        from: DAY,
        to: "2026-12-01",
      })
    ).toBe("Bitiş başlangıçtan önce olamaz.");
  });

  it("follows a payment plan's instalments", () => {
    const office = openOffice();
    const extra = office.owe(office.extra);
    const { id } = office.issue(office.account, [extra]);
    office.call("billing.plan.create", {
      client: office.ayse.id,
      charges: [extra],
      count: 3,
      firstDue: "2027-01-10",
    });
    expect(office.open(id).open).toBe(tl(300));
    office.call("billing.collect", {
      account: office.account,
      amount: tl(100),
      method: "cash",
    });
    expect(office.open(id).open).toBe(tl(200));
  });
});

describe("a quote", () => {
  const planned = (office: ReturnType<typeof openOffice>, count = 2) => {
    const plan = office.add("plans.plan", {
      client: office.ayse.id,
      title: "Tedavi",
      plan_kind: "treatment",
    });
    const items = Array.from({ length: count }, () =>
      office.add("plans.item", {
        plan: plan.id,
        service: office.exam.id,
        quantity: 1,
      })
    );
    return { plan, items };
  };
  const quote = (office: ReturnType<typeof openOffice>, plan: Row): Issued =>
    office.call<Issued>("quotes.fromPlan", {
      plan: plan.id,
      validUntil: "2027-01-05",
      note: "Üç taksit yapılabilir.",
    });
  const statusOf = (office: ReturnType<typeof openOffice>, id: string) =>
    office.get("quotes.quote", id)["decision"];

  it("says the plan's price, and its acceptance accepts the plan", () => {
    const office = openOffice();
    const { plan } = planned(office);
    const first = quote(office, plan);
    expect(office.get("plans.plan", plan.id)["plan_status"]).toBe("presented");
    const second = quote(office, plan);
    expect(statusOf(office, first.id)).toBe("replaced");
    expect(office.get("quotes.quote", second.id)).toMatchObject({
      client: office.ayse.id,
      plan: plan.id,
      revision: 1,
      payable: tl(2000),
    });
    const { html } = office.call<{ html: string }>("outputs.render", {
      output: "quote",
      record: second.id,
    });
    expect(html).toContain("Üç taksit yapılabilir.");
    expect(html).toContain("almakla yükümlü kılmaz");
    office.call("quotes.accept", { quote: second.id });
    expect(statusOf(office, second.id)).toBe("accepted");
    expect(office.get("plans.plan", plan.id)["plan_status"]).toBe("accepted");
    expect(office.balance(office.account)).toBe(0);
    expect(office.refusal("quotes.accept", { quote: second.id })).toContain(
      "kararı verilmiş"
    );
    expect(
      office.refusal("quotes.fromPlan", {
        plan: plan.id,
        validUntil: "2027-01-05",
      })
    ).toBe("Planda karar bekleyen kalem yok.");
  });

  it("is answered by the plan's own decision", () => {
    const office = openOffice();
    const { plan, items } = planned(office, 1);
    const { id } = quote(office, plan);
    office.call("plans.decide", {
      plan: plan.id,
      items: [
        {
          item: items[0]?.id,
          decision: "declined",
          reason: "Fiyat",
          remindOn: "2027-02-01",
        },
      ],
    });
    expect(statusOf(office, id)).toBe("rejected");
  });

  it("does not change once it is given", () => {
    const office = openOffice();
    const { plan } = planned(office);
    expect(
      office.refusal("quotes.fromPlan", {
        plan: plan.id,
        validUntil: "2026-12-01",
      })
    ).toBe("Geçerlilik bugünden önce olamaz.");
    const { id } = quote(office, plan);
    expect(
      office.refusal(
        "quotes.quote:remove",
        versionOf(office.get("quotes.quote", id))
      )
    ).toContain("Verilmiş teklif değişmez");
    expect(office.refusal("quotes.accept", { quote: plan.id })).toBe(
      "Teklif bulunamadı."
    );
    const waiting = () =>
      office.list("quotes.quote", { filters: { decision: ["waiting"] } }).total;
    expect(waiting()).toBe(1);
    office.later(20);
    expect([waiting(), statusOf(office, id)]).toEqual([0, "expired"]);
    expect(office.refusal("quotes.accept", { quote: id })).toContain(
      "süresi geçmiş"
    );
  });
});
