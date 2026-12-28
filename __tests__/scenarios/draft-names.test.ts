// A draft invoice says of its card what the card says now: nobody may be given an invoice made out
// to a card that is gone. What was issued keeps what it was issued with.
import { describe, expect, it } from "vitest";

import { DAY, openPractice } from "../support/practice";
import type { Row, Values } from "../support/practice";

const PAPER = [
  "party_name",
  "party_tax_number",
  "party_address",
  "party_city",
  "party_email",
  "party_phone",
] as const;

const openOffice = () => {
  const practice = openPractice();
  const { add, call, client, file, get, institution, read } = practice;
  const visit = add("services.service", {
    name: "Muayene",
    sale_price: 10_000_000,
    duration: 30,
  });
  const charge = (of: Row): string =>
    call<{ id: string }>("billing.charge.add", {
      client: of.id,
      product: visit.id,
    }).id;
  const draft = (account: string, ...charges: string[]): string =>
    call<{ id: string }>("billing.invoice.draft", { account, charges }).id;
  const issue = (invoice: string): void => {
    call("billing.invoice.issue", {
      invoice,
      version: get("billing.invoice", invoice).version,
    });
  };
  const ece = client("Ece Kaya", {
    phone: "0532 222 22 22",
    email: "ece@ornek.com",
    address: "Gül Sokak 5",
    tax_number: "10000000146",
  });
  const own = file(ece.id).accountId;
  return {
    ...practice,
    charge,
    draft,
    ece,
    issue,
    own,
    visit,
    /** What an invoice is made out to, and what its lines say. */
    paper: (id: string) =>
      read<Values>(
        `SELECT ${PAPER.join(", ")} FROM commercialdocument_document WHERE id = '${id}'`
      )[0] as Values,
    lines: (id: string) =>
      read<{ description: string }>(
        `SELECT description FROM commercialdocument_line
         WHERE document_id = '${id}' ORDER BY position`
      ).map(({ description }) => description),
    /** An institution that pays all of it, and its draft with a line of each. */
    insured: (...files: readonly Row[]) => {
      const axa = institution("Örnek Sigorta");
      const account = axa["account_id"] as string;
      for (const { id } of files)
        add("party.coverage", { client: id, institution: axa.id });
      add("services.coverage-rule", {
        institution: account,
        share_kind: "percent",
        rate: 10_000,
      });
      return { axa, id: draft(account, ...files.map(charge)) };
    },
    merge: (keep: Row, gone: Row) =>
      call("party.duplicates.merge", {
        keep: keep.id,
        merge: gone.id,
        version: file(gone.id).client.version,
      }),
    unmerge: (keep: Row, gone: Row) =>
      call("party.duplicates.unmerge", { keep: keep.id, merge: gone.id }),
    /** Every row that names a card, with the words it is found by; not what each write moves. */
    rows: () =>
      Object.fromEntries(
        [
          "commercialdocument_document",
          "commercialdocument_line",
          "party_account",
          "party_contact",
          "practice_client",
        ].map((table) => [
          table,
          read<Values>(
            `SELECT * FROM ${table} WHERE deleted_at IS NULL ORDER BY id`
          ).map((row) => ({
            ...row,
            lines_version: null,
            updated_at: null,
            version: null,
          })),
        ])
      ),
    found: (search: string) =>
      practice.list("billing.invoice", { search }).rows.map(({ id }) => id),
  };
};

const ECE = {
  party_name: "Ece Kaya",
  party_tax_number: "10000000146",
  party_address: "Gül Sokak 5",
  party_city: null,
  party_email: "ece@ornek.com",
  party_phone: "+905322222222",
};

describe("two files made one", () => {
  it("gives the draft, the charge and the appointment the card that stays, until taken back", () => {
    const office = openOffice();
    const { call, charge, client, draft, ece, found, issue, lines, paper } =
      office;
    const ayse = client("Ayşe Demir", {
      phone: "0532 111 11 11",
      address: "Lale Caddesi 9",
      city: "Van",
      tax_number: "10000000078",
    });
    const issued = draft(office.own, charge(ece));
    issue(issued);
    const waiting = draft(office.own, charge(ece));
    const { id: institutions } = office.insured(ece);
    const open = charge(ece);
    const appointment = call<{ id: string }>("calendar.book", {
      client: ece.id,
      service: office.visit.id,
      staff: office.employee("Dr. Elif Kaya").id,
      startsAt: `${DAY}T14:00`,
    }).id;
    const who = () => [
      call<{ who: string }>("calendar.open", { appointment }).who,
      office.get("billing.charge", open)["client_name"],
    ];

    const before = office.rows();
    office.merge(ayse, ece);
    const kept = {
      party_name: "Ayşe Demir",
      party_tax_number: "10000000078",
      party_address: "Lale Caddesi 9",
      party_city: "Van",
      party_phone: "+905321111111",
    };
    expect(paper(waiting)).toMatchObject(kept);
    expect(paper(issued)).toEqual(ECE);
    expect(lines(institutions)).toEqual(["Muayene · Ayşe Demir"]);
    expect(who()).toEqual(["Ayşe Demir", "Ayşe Demir"]);
    expect(found("Ayşe")).toEqual([waiting]);

    // The card that stays renamed meanwhile holds nothing.
    office.change("party.client", office.get("party.client", ayse.id), {
      name: "Zeynep Kurt",
    });
    expect(paper(waiting)["party_name"]).toBe("Zeynep Kurt");
    office.change("party.client", office.get("party.client", ayse.id), {
      name: "Ayşe Demir",
    });
    office.unmerge(ayse, ece);
    expect(office.rows()).toEqual(before);
    expect([paper(waiting), paper(issued)]).toEqual([ECE, ECE]);
    expect(lines(institutions)).toEqual(["Muayene · Ece Kaya"]);
    expect(who()).toEqual(["Ece Kaya", "Ece Kaya"]);
    expect(found("Ece").toSorted()).toEqual([waiting, issued].toSorted());
    issue(waiting);
    expect(paper(waiting)).toEqual(ECE);
  });

  it("does so for two files of one animal", () => {
    const office = openOffice();
    const owner = office.owner("Can Demir");
    const [kept, gone] = [
      office.animal("Pamuk", owner),
      office.animal("Boncuk", owner),
    ];
    const { id } = office.insured(gone);
    office.merge(kept, gone);
    expect(office.lines(id)).toEqual(["Muayene · Pamuk"]);
    office.unmerge(kept, gone);
    expect(office.lines(id)).toEqual(["Muayene · Boncuk"]);
  });
});

describe("a card that is changed", () => {
  it("is changed on its draft, back again too, and never on what was issued", () => {
    const office = openOffice();
    const { charge, draft, ece, get, issue, paper } = office;
    const issued = draft(office.own, charge(ece));
    issue(issued);
    const waiting = draft(office.own, charge(ece));
    const { axa, id: institutions } = office.insured(ece);
    const totals = get("billing.invoice", waiting)["payable"];
    office.change("party.client", get("party.client", ece.id), {
      name: "Ece Aslan",
      address: "Papatya Sokak 1",
    });
    expect(paper(waiting)).toEqual({
      ...ECE,
      party_name: "Ece Aslan",
      party_address: "Papatya Sokak 1",
    });
    expect(get("billing.invoice", waiting)["payable"]).toBe(totals);
    expect(paper(issued)).toEqual(ECE);
    expect(office.lines(institutions)).toEqual(["Muayene · Ece Aslan"]);
    office.engine().undo.undo();
    expect(paper(waiting)).toEqual(ECE);
    expect(office.lines(institutions)).toEqual(["Muayene · Ece Kaya"]);

    office.change("party.institution", get("party.institution", axa.id), {
      name: "Yeni Sigorta",
    });
    expect(paper(institutions)["party_name"]).toBe("Yeni Sigorta");
    expect(paper(waiting)).toEqual(ECE);
  });

  it("is put right on the drafts of an earlier version as the day begins", () => {
    const office = openOffice();
    const { charge, draft, ece, paper, read } = office;
    const waiting = draft(office.own, charge(ece));
    office
      .engine()
      .data.db.prepare(
        "UPDATE commercialdocument_document SET party_name = 'Eski Ad' WHERE id = ?"
      )
      .run(waiting);
    office.call("shell.day.start");
    expect(paper(waiting)).toEqual(ECE);
    const versions = () =>
      read("SELECT id, version FROM commercialdocument_document");
    const before = versions();
    office.later(1);
    office.call("shell.day.start");
    expect(versions()).toEqual(before);
  });
});
