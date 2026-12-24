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
    ).toBe("Bu ücretin faturası kesildi; önce faturayı iptal edin.");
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
    // 300,00 with its tax of 10 %: the line's price and its amount are both without it.
    const [row] =
      html.match(/<tr[^>]*>(?:(?!<\/tr>)[^])*Rapor[^]*?<\/tr>/u) ?? [];
    expect(row?.match(/\d+,\d{2,}/gu)).toEqual(["272,73", "272,73"]);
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

  it("names on each line the number that was in force on its day", () => {
    const office = openOffice();
    const numbered = (policy_no: string, valid_from: string) =>
      office.add("party.coverage", {
        client: office.ayse.id,
        institution: office.axa.id,
        policy_no,
        valid_from,
      });
    // The one that began last, whichever was written last; not one that is still to begin.
    numbered("P-90", "2026-12-01");
    numbered("P-80", "2026-06-01");
    numbered("P-99", "2027-06-01");
    office.owe(office.exam);
    const { rows } = office.call<{ rows: Values[] }>(
      "billing.institution.statement",
      { account: office.axaAccount, from: DAY, to: DAY }
    );
    expect(rows).toMatchObject([{ policyNo: "P-90" }]);
    const paper = {
      output: "institution-statement",
      record: office.axaAccount,
      params: { from: DAY, to: DAY },
    };
    expect(
      office.call<{ html: string }>("outputs.render", paper).html
    ).toContain("<th>Poliçe no</th>");
    expect(JSON.stringify(office.call("outputs.excel", paper))).toContain(
      '"Poliçe no"'
    );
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

  it("cut by mistake is cancelled: it stays in the list, the debt and the money stay", () => {
    const office = openOffice();
    const charges = [office.owe(office.exam), office.owe(office.extra)];
    office.call("billing.collect", {
      account: office.account,
      amount: tl(200),
      method: "cash",
    });
    const wrong = office.issue(office.account, charges);
    const cancel = (invoice: string) => ({ invoice, reason: "Yanlış satır" });
    const balance = office.balance(office.account);
    office.call("billing.invoice.cancel", cancel(wrong.id));
    expect(office.balance(office.account)).toBe(balance);
    expect(office.open(wrong.id)).toMatchObject({ open: 0 });
    const invoices = (filters: Values = {}) =>
      office.list("billing.invoice", { filters }).rows.map(({ id }) => id);
    expect(invoices()).toContain(wrong.id);
    expect(invoices({ "no-e-document": true })).not.toContain(wrong.id);
    expect(office.refusal("billing.invoice.cancel", cancel(wrong.id))).toBe(
      "Bu fatura zaten iptal edilmiş."
    );
    expect(office.refusal("billing.invoice.return", cancel(wrong.id))).not.toBe(
      ""
    );
    // The same work is invoiced again, with a number of its own.
    const right = office.issue(office.account, [charges[0] as string]);
    expect(right.number).not.toBe(wrong.number);
    const { id: back } = office.call<Issued>("billing.invoice.return", {
      invoice: right.id,
      reason: "Yapılmadı",
    });
    expect(office.refusal("billing.invoice.cancel", cancel(right.id))).toBe(
      "Bu faturanın iade faturası var; artık iptal edilmez."
    );
    expect(office.refusal("billing.invoice.cancel", cancel(back))).toBe(
      "Yalnız kesilmiş satış faturası iptal edilir."
    );
  });

  it("is cancelled though it was cut while the computer's clock was ahead", () => {
    const office = openOffice();
    office.later(3);
    const { id } = office.issue(office.account, [office.owe(office.exam)]);
    office.later(-3);
    office.call("billing.invoice.cancel", { invoice: id });
    expect(office.open(id)).toMatchObject({
      document: { status: "cancelled" },
    });
  });

  it("is made out to a firm or a relative; the debt, the money and the totals stay", () => {
    const office = openOffice();
    const charges = [office.owe(office.exam), office.owe(office.extra)];
    const firm = office.institution("Yıldız Tekstil", { kind: "company" });
    office.add("party.relation", {
      client: office.ayse.id,
      name: "Mehmet Demir",
      relation_kind: "spouse",
    });
    const cardOf = (search: string): string =>
      office.call<{ rows: { id: string }[] }>("billing.invoice.recipients", {
        search,
      }).rows[0]?.id as string;
    const issue = (recipient: string | null, account = office.account) => {
      const { id, version } = office.call<Draft>("billing.invoice.draft", {
        account,
        charges: account === office.account ? charges : [charges[0]],
        recipient,
      });
      return office.call<Issued>("billing.invoice.issue", {
        invoice: id,
        version,
      });
    };
    const paper = (id: string) =>
      office.call<{ html: string }>("outputs.render", {
        output: "invoice",
        record: id,
      }).html;
    const read = (id: string) =>
      office.call<{
        document: { party: { name: string }; totals: { payable: number } };
        payer: { account: string; name: string } | null;
        open: number;
      }>("billing.invoice.open", { invoice: id });
    const waiting = (account: string) =>
      office.call<Row[]>("billing.invoice.waiting", { account }).length;
    const balances = () =>
      [office.account, office.axaAccount, firm["account_id"] as string].map(
        office.balance
      );
    const before = balances();

    const own = issue(null);
    const first = paper(own.id);
    expect(read(own.id)).toMatchObject({ payer: null, open: tl(600) });
    office.call("billing.invoice.cancel", { invoice: own.id });
    const toFirm = issue(cardOf("Yıldız"));
    expect(read(toFirm.id)).toMatchObject({
      document: {
        party: { name: "Yıldız Tekstil" },
        totals: { payable: tl(600) },
      },
      payer: { account: office.account, name: "Ayşe Demir" },
      open: tl(600),
    });
    expect(balances()).toEqual(before);
    // The one that was cancelled is printed as it was.
    expect(paper(own.id)).toContain("Ayşe Demir");
    expect(first).toContain("Ayşe Demir");
    expect(paper(toFirm.id)).toContain("Yıldız Tekstil");
    expect(paper(toFirm.id)).not.toContain("Ayşe Demir");
    // The part is invoiced, whoever the paper names; the institution's is still to be.
    expect([waiting(office.account), waiting(office.axaAccount)]).toEqual([
      0, 1,
    ]);
    expect(
      office.refusal("billing.invoice.draft", {
        account: office.account,
        charges,
      })
    ).toContain("faturası zaten var");
    office.call("billing.collect", {
      account: office.account,
      amount: tl(200),
      method: "cash",
    });
    expect(read(toFirm.id).open).toBe(tl(400));

    office.call("billing.invoice.cancel", { invoice: toFirm.id });
    const toSpouse = issue(cardOf("Mehmet"));
    expect(read(toSpouse.id)).toMatchObject({
      document: { party: { name: "Mehmet Demir" } },
      payer: { name: "Ayşe Demir" },
    });
    // The card of a relative opens the file of whose relative they are.
    const { account: relative } = office
      .list("billing.invoice", {
        filters: {},
      })
      .rows.find(({ id }) => id === toSpouse.id) as Row;
    expect(
      office.call("party.account.holder", { account: relative })
    ).toMatchObject({ page: { view: "client", id: office.ayse.id } });
    const institution = issue(cardOf("Yıldız"), office.axaAccount);
    expect(read(institution.id).payer).toMatchObject({
      account: office.axaAccount,
    });
    expect(
      office.call<{ rows: Values[] }>("billing.institution.statement", {
        account: office.axaAccount,
        from: DAY,
        to: DAY,
      }).rows
    ).toMatchObject([{ isInvoiced: true }]);

    const back = office.call<Issued>("billing.invoice.return", {
      invoice: toSpouse.id,
      reason: "Yapılmadı",
    });
    expect(read(back.id).payer).toMatchObject({ name: "Ayşe Demir" });
    expect(
      office.refusal("billing.invoice.draft", {
        account: office.account,
        charges: [office.owe(office.extra)],
        recipient: "yok",
      })
    ).toBe("Alıcı bulunamadı.");
    // Before anything is searched, every card is there to choose from.
    expect(
      office.call<{ rows: Values[] }>("billing.invoice.recipients", {}).rows
    ).toEqual(
      expect.arrayContaining(
        ["Ayşe Demir", "Mehmet Demir", "Yıldız Tekstil"].map((name) =>
          expect.objectContaining({ name })
        )
      )
    );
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
    ).toContain("başkasının");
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

  it("prints what the practice chose, an issued one as it was, an invoice with its VAT", () => {
    const office = openOffice();
    const { plan } = planned(office);
    const page = (output: string, record: string): string =>
      office.call<{ html: string }>("outputs.render", { output, record }).html;
    const issued = quote(office, plan);
    const before = page("quote", issued.id);
    office.call("core.document.choices.save", {
      phone: false,
      signs: false,
      vat: false,
      note: "Teklif süresi içinde aynı fiyat geçerlidir.",
    });
    expect(page("quote", issued.id)).toBe(before);
    expect(before).not.toContain("hd-without-vat");
    const next = page("quote", quote(office, planned(office).plan).id);
    expect(next).toContain("hd-without-vat");
    expect(next).toContain("Teklif süresi içinde aynı fiyat geçerlidir.");
    const invoice = page(
      "invoice",
      office.issue(office.account, [office.owe(office.extra)]).id
    );
    expect(invoice).not.toContain("hd-without-vat");
    expect(invoice).toContain("Teklif süresi içinde aynı fiyat geçerlidir.");
  });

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
    // A plan's page lists its own quotes alone.
    const other = planned(office).plan;
    quote(office, other);
    expect(
      office
        .list("quotes.quote", { filters: { plan: [plan.id] } })
        .rows.map(({ id }) => id)
    ).toEqual(expect.arrayContaining([first.id, second.id]));
    expect(
      office.list("quotes.quote", { filters: { plan: [plan.id] } }).total
    ).toBe(2);
    const { html } = office.call<{ html: string }>("outputs.render", {
      output: "quote",
      record: second.id,
    });
    expect(html).toContain("Üç taksit yapılabilir.");
    expect(html).toContain("almakla yükümlü kılmaz");
    // The lines are without VAT, the total with it: the sentence says which.
    expect(html).toContain("Genel toplama KDV dahildir.");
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

describe("what an account's invoice may still be written of", () => {
  it("lists its own part of the charges no paper names yet", () => {
    const { account, axaAccount, call, exam, extra, issue, owe } = openOffice();
    const first = owe(exam);
    const second = owe(extra);
    const waiting = (of: string) =>
      call<{ charge: string; amount: number }[]>("billing.invoice.waiting", {
        account: of,
      }).map(({ charge, amount }) => [charge, amount]);
    expect(waiting(axaAccount)).toEqual([[first, tl(700)]]);
    expect(waiting(account)).toHaveLength(2);
    expect(waiting(account)).toContainEqual([first, tl(300)]);
    expect(waiting(account)).toContainEqual([second, tl(300)]);
    issue(account, [first]);
    expect(waiting(account)).toEqual([[second, tl(300)]]);
    // The institution's own part waits for the institution's invoice.
    expect(waiting(axaAccount)).toHaveLength(1);
    call("billing.externalDoc.set", {
      charges: [second],
      kind: "paper",
      no: "A-12",
      date: DAY,
    });
    expect(waiting(account)).toEqual([]);
  });
});

describe("what the invoice's and the institution's screens stand on", () => {
  it("gives the lines that can still be given back, by their charges", () => {
    const { account, call, exam, extra, issue, open, owe } = openOffice();
    const charges = [owe(exam), owe(extra)];
    const { id } = issue(account, charges);
    const returnable = (invoice: string) =>
      (
        open(invoice) as unknown as {
          returnable: { charge: string; what: string; amount: number }[];
        }
      ).returnable;
    expect(returnable(id)).toHaveLength(2);
    expect(returnable(id)).toContainEqual({
      charge: charges[0],
      what: expect.stringContaining("Muayene") as string,
      amount: tl(300),
    });
    const { id: back } = call<Issued>("billing.invoice.return", {
      invoice: id,
      charges: [charges[0]],
      reason: "Yanlış hizmet",
    });
    expect(returnable(id).map(({ charge }) => charge)).toEqual([charges[1]]);
    // The return invoice itself gives nothing back.
    expect(returnable(back)).toEqual([]);
  });

  it("says whose account it is and which card it opens", () => {
    const { account, axaAccount, ayse, call, refusal } = openOffice();
    const holder = (of: string) =>
      call("party.account.holder", { account: of });
    expect(holder(account)).toEqual({
      name: "Ayşe Demir",
      isInstitution: false,
      files: [{ id: ayse.id, name: "Ayşe Demir" }],
      page: { view: "client", id: ayse.id },
    });
    expect(holder(axaAccount)).toMatchObject({
      name: "AXA Sigorta A.Ş.",
      isInstitution: true,
      files: [],
      page: { view: "institution", id: axaAccount },
    });
    expect(refusal("party.account.holder", { account: ayse.id })).toBe(
      "Kayıt bulunamadı."
    );
  });

  it("opens an animal's debts at its owner, and names all the owner's animals", () => {
    const clinic = openPractice();
    const ece = clinic.owner("Ece Can");
    const dogs = ["Boncuk", "Zeytin"].map((name) => clinic.animal(name, ece));
    const account = clinic.file(dogs[0]?.id ?? "").accountId;
    expect(clinic.call("party.account.holder", { account })).toEqual({
      name: "Ece Can",
      isInstitution: false,
      files: dogs.map(({ id, name }) => ({ id, name })),
      page: { view: "owner", id: ece.id },
    });
  });

  it("names a collection in the statement by the payment it opens", () => {
    const { account, call, extra, owe } = openOffice();
    owe(extra);
    const { id } = call<{ id: string }>("billing.collect", {
      account,
      amount: tl(100),
      method: "cash",
    });
    const { rows } = call<{ rows: Values[] }>("party.account.statement", {
      account,
      from: DAY,
      to: DAY,
    });
    expect(rows).toContainEqual(
      expect.objectContaining({ document: "collection", documentId: id })
    );
  });
});
