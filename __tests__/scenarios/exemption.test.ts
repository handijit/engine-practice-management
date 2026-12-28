// What is sold without VAT is invoiced once the practice says why (GİB's code): on the card, or once
// on the draft for every line that does not say it.
import { EXEMPTION_OPTIONS } from "@handijitcom/domain-commercial-document";
import { describe, expect, it } from "vitest";

import { openPractice } from "../support/practice";
import type { Row, Values } from "../support/practice";

type Draft = { readonly id: string; readonly version: number };
type Refused = {
  readonly ok: boolean;
  readonly fields: readonly { field: string; message: string }[];
};

const [FIRST, SECOND] = EXEMPTION_OPTIONS.map(({ value }) => value) as [
  string,
  string,
];

const openOffice = () => {
  const practice = openPractice();
  const { add, call, client, file, read } = practice;
  const ayse = client("Ayşe Demir");
  const account = file(ayse.id).accountId;
  const service = (name: string, more: Values = {}): Row =>
    add("services.service", {
      name,
      sale_price: 10_000_000,
      duration: 30,
      ...more,
    });
  const draft = (...cards: readonly Row[]): Draft =>
    call<Draft>("billing.invoice.draft", {
      account,
      charges: cards.map(
        ({ id }) =>
          call<{ id: string }>("billing.charge.add", {
            client: ayse.id,
            product: id,
          }).id
      ),
    });
  return {
    ...practice,
    draft,
    service,
    codes: ({ id }: { id: string }) =>
      read<{ code: string | null }>(
        `SELECT exemption_code AS code FROM commercialdocument_line
         WHERE document_id = '${id}' ORDER BY position`
      ).map(({ code }) => code),
    untaxed: ({ id }: { id: string }) =>
      practice.get("billing.invoice", id)["untaxed"],
    issue: ({ id, version }: Draft, exemption?: string) =>
      call<{ id: string; number: string }>("billing.invoice.issue", {
        invoice: id,
        version,
        ...(exemption === undefined ? {} : { exemption }),
      }),
  };
};

describe("a card without VAT", () => {
  it("keeps why, only while its own rate is nought", () => {
    const { change, get, service } = openOffice();
    const visit = service("Muayene", { vat_rate: 0, exemption: FIRST });
    expect(get("services.service", visit.id)["exemption"]).toBe(FIRST);
    const renamed = change("services.service", visit, { name: "Kontrol" });
    expect(renamed["exemption"]).toBe(FIRST);
    const taxed = change("services.service", renamed, { vat_rate: 1000 });
    expect(taxed["exemption"]).toBeNull();
  });

  it("is asked of the goods and of a package too", () => {
    const { add, list, service } = openOffice();
    const group = list("catalog.group").rows[0]?.id;
    const free = { vat_rate: 0, exemption: FIRST, sale_price: 10_000_000 };
    expect([
      add("catalog.product", { name: "Kitapçık", group, ...free })["exemption"],
      add("services.package", {
        name: "On seans",
        service: service("Seans").id,
        sessions: 10,
        ...free,
      })["exemption"],
    ]).toEqual([FIRST, FIRST]);
  });
});

describe("an invoice with lines without VAT", () => {
  it("takes the card's code by itself and is issued without a question", () => {
    const { codes, draft, issue, service, untaxed } = openOffice();
    const paper = draft(
      service("Muayene", { vat_rate: 0, exemption: FIRST }),
      service("Rapor", { vat_rate: 1000 })
    );
    expect(untaxed(paper)).toMatchObject({ count: 1, unsaid: 0, code: FIRST });
    issue(paper);
    expect(codes(paper)).toEqual([FIRST, null]);
  });

  it("says where to write the code, and once is enough for every line without one", () => {
    const { answer, codes, draft, issue, service, untaxed } = openOffice();
    const paper = draft(
      service("Muayene", { vat_rate: 0 }),
      service("Rapor", { vat_rate: 1000 }),
      service("Kontrol", { vat_rate: 0 }),
      service("Seans", { vat_rate: 0, exemption: SECOND })
    );
    expect(untaxed(paper)).toMatchObject({ count: 3, unsaid: 2, code: null });
    const refused = answer<Refused>("billing.invoice.issue", {
      invoice: paper.id,
      version: paper.version,
    });
    expect(refused.ok).toBe(false);
    expect(refused.fields).toEqual([
      {
        field: "exemption",
        message:
          "Bu belgede 2 satır KDV'siz ve nedeni yazılmamış: “KDV istisna kodu”nu seçin.",
      },
    ]);
    expect(issue(paper, FIRST).number).not.toBe("");
    expect(codes(paper)).toEqual([FIRST, null, FIRST, SECOND]);
  });

  it("is issued of a charge written while the company had no VAT", () => {
    const { call, codes, draft, issue, read, service } = openOffice();
    const setCompany = (value: number): void => {
      const [kept] = read<{ version: number }>(
        "SELECT version FROM practice_setting WHERE key = 'company.vat_rate'"
      );
      call("core.settings.save", { key: "company.vat_rate", value, ...kept });
    };
    setCompany(0);
    const paper = draft(service("Muayene"));
    // The charge keeps the rate of its day, whatever the company's is by then.
    setCompany(2000);
    issue(paper, FIRST);
    expect(codes(paper)).toEqual([FIRST]);
  });

  it("lets a code chosen wrong be chosen again on the draft", () => {
    const { answer, call, codes, draft, issue, service } = openOffice();
    const paper = draft(
      service("Muayene", { vat_rate: 0 }),
      service("Rapor", { vat_rate: 1000 })
    );
    const say = ({ id, version }: Draft, exemption: string): Draft =>
      call<Draft>("billing.invoice.exemption", {
        invoice: id,
        version,
        exemption,
      });
    const wrong = say(paper, FIRST);
    const right = say(wrong, SECOND);
    expect(
      answer<Refused>("billing.invoice.exemption", {
        invoice: paper.id,
        version: right.version,
        exemption: "999",
      }).fields[0]?.message
    ).toBe("KDV istisna kodunu listeden seçin.");
    issue(right);
    expect(codes(paper)).toEqual([SECOND, null]);
  });

  it("is given back with the codes it was issued with", () => {
    const { call, codes, draft, issue, service } = openOffice();
    const { id } = issue(draft(service("Muayene", { vat_rate: 0 })), FIRST);
    const back = call<{ id: string }>("billing.invoice.return", {
      invoice: id,
      reason: "Yapılmadı",
    });
    expect(codes(back)).toEqual([FIRST]);
  });
});
