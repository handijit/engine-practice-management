import { describe, expect, it } from "vitest";

import { DAY, openPractice, tl, versionOf } from "../support/practice";
import type { Practice, Row, Values } from "../support/practice";

const price4 = (lira: number): number => lira * 10_000;

type Debt = {
  readonly account: string;
  readonly isInstitution: boolean;
  readonly amount: number;
  readonly open: number;
  readonly dueOn: string | null;
};
type Charge = Values & { readonly id: string; readonly debts: Debt[] };

/** A clinic with an examination of 1.000 TL, a file, and an institution that pays 60 % of it. */
const openClinic = () => {
  const practice = openPractice();
  const { add, answer, call, client, employee, institution, list } = practice;
  const doctor = employee("Dr. Elif Kaya");
  const service = (name: string, lira: number): Row =>
    add("services.service", {
      name,
      sale_price: price4(lira),
      vat_rate: 1000,
      duration: 30,
    });
  const exam = service("Muayene", 1000);
  const ayse = client("Ayşe Demir");
  const axa = institution("AXA Sigorta");
  const charges = (of: Row = ayse): Row[] =>
    list("billing.charge", { filters: { client: [of.id] } }).rows;
  const balance = (of: Row = ayse): number =>
    (practice.file(of.id).account as { balance: number }).balance;
  return {
    ...practice,
    axa,
    ayse,
    balance,
    charges,
    doctor,
    exam,
    service,
    insure: (kind: string, value: number | null, more: Values = {}) => {
      add("party.coverage", { client: ayse.id, institution: axa.id });
      return add("services.coverage-rule", {
        institution: axa["account_id"],
        share_kind: kind,
        ...(kind === "percent" ? { rate: value } : {}),
        ...(kind === "fixed" ? { amount: value } : {}),
        ...more,
      });
    },
    open: (charge: string): Charge =>
      call<Charge>("billing.charge.open", { charge }),
    owedBy: (account: string): number =>
      call<{ balance: number }>("party.account.state", { account }).balance,
    /** An encounter of the file, closed with what was done. */
    see: (services: readonly Values[], of: Row = ayse): string => {
      const [encounter] = call<{ ids: string[] }>("encounters.open", {
        client: of.id,
        staff: doctor.id,
        kind: "Muayene",
      }).ids as [string];
      call("encounters.close", { encounter, services });
      return encounter;
    },
    book: (more: Values = {}): string =>
      call<{ id: string }>("calendar.book", {
        client: ayse.id,
        service: exam.id,
        staff: doctor.id,
        startsAt: `${DAY}T14:00`,
        ...more,
      }).id,
    refusal: (channel: string, input: unknown): string => {
      const given = answer<{
        ok: boolean;
        message: string;
        fields: { message: string }[];
      }>(channel, input);
      expect(given.ok).toBe(false);
      return given.fields[0]?.message ?? given.message;
    },
    undo: () => practice.engine().undo.undo(),
  };
};
type Clinic = ReturnType<typeof openClinic>;

const only = (clinic: Clinic): Charge => {
  const rows = clinic.charges();
  expect(rows).toHaveLength(1);
  return clinic.open((rows[0] as Row).id);
};

describe("a session an institution's report gave", () => {
  it("is the institution's to pay, whole; the one after them is the client's (S06)", () => {
    const clinic = openClinic();
    const { ayse, axa, balance, call, charges, exam, owedBy, see } = clinic;
    const right = (service: Row, amount: number): void => {
      call("plans.entitlement.grant", {
        client: ayse.id,
        service: service.id,
        source: "report",
        amount,
        from: DAY,
        to: "2027-01-31",
        monthly: true,
      });
    };
    const account = axa["account_id"] as string;
    right(exam, 1);
    // Nobody to pay it: the right is spent and nothing is written.
    see([{ service: exam.id }]);
    expect(charges()).toEqual([]);
    clinic.add("party.coverage", { client: ayse.id, institution: axa.id });
    const group = clinic.service("Grup seansı", 400);
    right(group, 2);
    const session = see([{ service: group.id, quantity: 3 }]);
    expect(owedBy(account)).toBe(tl(800));
    expect(balance()).toBe(tl(400));
    const given = charges().find(
      (row) => row["institution_share"] === tl(800)
    ) as Row;
    // Its price corrected, it is still the institution's alone.
    call("billing.charge.change", { charge: given.id, price: tl(500) });
    expect(owedBy(account)).toBe(tl(1000));
    call("billing.charge.change", { charge: given.id, price: tl(400) });
    call("encounters.reopen", { encounter: session, reason: "Yanlış" });
    expect([owedBy(account), balance()]).toEqual([0, 0]);
  });
});

describe("what an encounter charges", () => {
  it("is owed by the file and by its institution, each its part (S03)", () => {
    const clinic = openClinic();
    clinic.insure("percent", 6000);
    const encounter = clinic.see([{ service: clinic.exam.id, quantity: 1 }]);
    const charge = only(clinic);
    expect(charge).toMatchObject({
      what: "Muayene",
      on: DAY,
      total: tl(1000),
      institutionName: "AXA Sigorta",
      institutionShare: tl(600),
      clientShare: tl(400),
      source: { type: "practice.encounter", id: encounter },
      isCancelled: false,
    });
    expect(
      charge.debts
        .map(({ isInstitution, amount, open }) => [isInstitution, amount, open])
        .sort()
    ).toEqual([
      [false, tl(400), tl(400)],
      [true, tl(600), tl(600)],
    ]);
    expect(clinic.balance()).toBe(tl(400));
    expect(clinic.charges()[0]).toMatchObject({
      open: tl(400),
      institution_open: tl(600),
      charge_status: "open",
    });
    expect(
      clinic.list("billing.charge", {
        filters: { status: ["paid"], date: { from: DAY, to: DAY } },
      }).total
    ).toBe(0);
  });

  describe("whose two payers turn out to be one", () => {
    const joined = () => {
      const clinic = openClinic();
      clinic.insure("percent", 6000);
      clinic.see([{ service: clinic.exam.id, quantity: 1 }]);
      const before = only(clinic);
      const { contacts } = clinic.engine().services.party;
      const contactOf = (account: unknown): string =>
        (
          clinic.read<{ id: string }>(
            "SELECT contact_id AS id FROM party_account WHERE id = ?",
            account as string
          )[0] as { id: string }
        ).id;
      const [keepId, mergeId] = [
        contactOf(clinic.file(clinic.ayse.id).accountId),
        contactOf(clinic.axa["account_id"]),
      ];
      contacts.merge({
        keepId,
        mergeId,
        mergeVersion: contacts.get(mergeId as never)?.version,
      } as never);
      const parts = () =>
        clinic
          .engine()
          .services.party.ledger.sourceDebts({
            sourceType: "practice.charge",
            sourceId: before.id,
          })
          .map(({ movement }) => movement.amount)
          .sort();
      return {
        ...clinic,
        account: clinic.file(clinic.ayse.id).accountId as string,
        before,
        parts,
        unmerge: () => contacts.unmerge({ mergeId } as never),
      };
    };

    it("is owed whole, corrected and cancelled whole", () => {
      const clinic = joined();
      const { account, before, call, parts } = clinic;
      expect(parts()).toEqual([tl(400), tl(600)]);
      expect(clinic.balance()).toBe(tl(1000));
      expect(only(clinic).debts).toMatchObject([
        { account, isInstitution: false, amount: tl(1000), open: tl(1000) },
      ]);
      // A payment closes the parts one after the other, no kuruş of it twice.
      for (const [lira, left] of [
        [200, 800],
        [500, 300],
      ] as const) {
        call("billing.collect", {
          account,
          amount: tl(lira),
          method: "cash",
          charges: [{ charge: before.id, amount: tl(lira) }],
        });
        expect(only(clinic).debts).toMatchObject([{ open: tl(left) }]);
      }

      call("billing.charge.change", { charge: before.id, price: tl(800) });
      expect(parts()).toEqual([tl(800)]);
      expect(clinic.balance()).toBe(tl(100));
      call("billing.charge.cancel", {
        charge: before.id,
        reason: "Yanlış hizmet",
        money: "keep",
      });
      expect(parts()).toEqual([]);
      expect(clinic.balance()).toBe(-tl(700));
    });

    it("is each one's part again once they are two", () => {
      const clinic = joined();
      clinic.unmerge();
      expect(only(clinic)).toEqual({
        ...clinic.before,
        version: expect.any(Number),
      });
      expect(clinic.balance()).toBe(tl(400));
      expect(clinic.owedBy(clinic.axa["account_id"] as string)).toBe(tl(600));
    });
  });

  it("leaves with the encounter that is opened again", () => {
    const clinic = openClinic();
    const encounter = clinic.see([{ service: clinic.exam.id, quantity: 2 }]);
    expect(clinic.balance()).toBe(tl(2000));
    clinic.call("encounters.reopen", { encounter, reason: "Yanlış hizmet" });
    expect(clinic.balance()).toBe(0);
    expect(clinic.charges()[0]).toMatchObject({ charge_status: "cancelled" });
    clinic.call("encounters.close", {
      encounter,
      services: [{ service: clinic.exam.id, quantity: 1 }],
    });
    expect(clinic.balance()).toBe(tl(1000));
  });

  it("leaves nothing to an institution that does not pay the service", () => {
    const clinic = openClinic();
    clinic.insure("excluded", null);
    clinic.see([{ service: clinic.exam.id, quantity: 1 }]);
    expect(only(clinic)).toMatchObject({
      institution: null,
      clientShare: tl(1000),
    });
  });

  it("shows on the file's history by its name and its amount", () => {
    const clinic = openClinic();
    clinic.see([{ service: clinic.exam.id, quantity: 1 }]);
    const { rows: entries } = clinic.call<{ rows: Values[] }>(
      "party.timeline",
      {
        client: clinic.ayse.id,
      }
    );
    expect(entries.find(({ kind }) => kind === "charge")).toMatchObject({
      title: "Muayene",
      detail: "1.000,00 TL",
    });
    expect(
      clinic.call<{ rows: Values[] }>("party.account.statement", {
        account: clinic.file(clinic.ayse.id).accountId,
      }).rows[0]
    ).toMatchObject({ document: "charge", label: "Muayene" });
  });
});

describe("a package", () => {
  const sold = (clinic: Clinic) => {
    const card = clinic.add("services.package", {
      name: "10 seans",
      sale_price: price4(9000),
      vat_rate: 1000,
      service: clinic.exam.id,
      sessions: 10,
    });
    return clinic.call<{ id: string }>("plans.package.sell", {
      client: clinic.ayse.id,
      package: card.id,
      dueOn: "2027-01-10",
    }).id;
  };

  it("is owed when it is sold; its sessions are not", () => {
    const clinic = openClinic();
    sold(clinic);
    expect(only(clinic).debts).toMatchObject([
      { amount: tl(9000), dueOn: "2027-01-10" },
    ]);
    clinic.see([{ service: clinic.exam.id, quantity: 1 }]);
    expect(clinic.balance()).toBe(tl(9000));
  });

  it("taken back leaves what was used of it", () => {
    const clinic = openClinic();
    const whole = sold(clinic);
    clinic.call("plans.package.cancel", { sale: whole, reason: "Vazgeçti" });
    expect(clinic.balance()).toBe(0);
    const part = clinic.call<{ id: string }>("plans.package.sell", {
      client: clinic.ayse.id,
      package: clinic.list("services.package").rows[0]?.id,
    }).id;
    clinic.see([{ service: clinic.exam.id, quantity: 1 }]);
    clinic.call("plans.package.cancel", { sale: part, reason: "Taşındı" });
    expect(clinic.balance()).toBe(tl(900));
  });
});

describe("an hour given up", () => {
  const rules = (clinic: Clinic, values: Values): void => {
    for (const [key, value] of Object.entries(values))
      clinic.call("core.settings.save", { key, value });
  };

  it("costs nothing until the practice says how much", () => {
    const clinic = openClinic();
    clinic.call("calendar.cancel", {
      appointment: clinic.book(),
      reason: "Gelemiyor",
      by: "client",
    });
    expect(clinic.charges()).toEqual([]);
  });

  it("is charged when it is given up too late (S07)", () => {
    const clinic = openClinic();
    rules(clinic, { "calendar.lateCancelFee": tl(250) });
    clinic.call("calendar.cancel", {
      appointment: clinic.book({ startsAt: "2026-12-28T10:00" }),
      reason: "Gelemiyor",
      by: "client",
    });
    expect(clinic.balance()).toBe(0);
    clinic.call("calendar.cancel", {
      appointment: clinic.book(),
      reason: "Gelemiyor",
      by: "client",
    });
    expect(clinic.balance()).toBe(tl(250));
  });

  it("is charged to whoever did not come, and taken back with the mark", () => {
    const clinic = openClinic();
    rules(clinic, { "calendar.noShowFee": tl(300) });
    const single = clinic.book({ startsAt: `${DAY}T10:00` });
    clinic.call("calendar.noShow", { appointment: single });
    expect(clinic.balance()).toBe(tl(300));
    clinic.call("calendar.reopen", { appointment: single });
    expect(clinic.balance()).toBe(0);

    const veli = clinic.client("Veli Can");
    const group = clinic.add("party.group", {
      name: "Öfke grubu",
      members: [clinic.ayse.id, veli.id],
    });
    const session = clinic.book({
      client: null,
      group: group.id,
      startsAt: `${DAY}T11:00`,
    });
    for (const client of [clinic.ayse.id, veli.id, veli.id])
      clinic.call("calendar.noShow", { appointment: session, client });
    expect([clinic.balance(), clinic.balance(veli)]).toEqual([
      tl(300),
      tl(300),
    ]);
    clinic.call("calendar.arrive", { appointment: session, client: veli.id });
    expect([clinic.balance(), clinic.balance(veli)]).toEqual([tl(300), 0]);
  });
});

describe("a charge written by hand", () => {
  it("is changed, given a payment day, a paper's number, and taken back", () => {
    const clinic = openClinic();
    const { id } = clinic.call<{ id: string }>("billing.charge.add", {
      client: clinic.ayse.id,
      product: clinic.exam.id,
      quantity: 2,
      discount: tl(100),
    });
    expect(clinic.open(id)).toMatchObject({ total: tl(1900), quantity: 2 });
    clinic.call("billing.charge.change", { charge: id, price: tl(800) });
    expect(clinic.balance()).toBe(tl(1500));
    clinic.insure("fixed", tl(200));
    clinic.call("billing.charge.change", {
      charge: id,
      institution: clinic.axa.id,
    });
    expect(clinic.open(id)).toMatchObject({
      institutionShare: tl(400),
      clientShare: tl(1100),
    });
    clinic.call("billing.charge.setDue", { charge: id, dueOn: "2027-01-05" });
    const due = () =>
      clinic.open(id).debts.find(({ isInstitution }) => !isInstitution)?.dueOn;
    expect(due()).toBe("2027-01-05");
    clinic.undo();
    expect(due()).not.toBe("2027-01-05");
    clinic.call("billing.externalDoc.set", {
      charges: [id],
      kind: "esmm",
      no: "ABC2026000000017",
      date: DAY,
    });
    expect(clinic.charges()[0]).toMatchObject({
      external_no: "ABC2026000000017",
    });
    clinic.call("billing.charge.cancel", { charge: id, reason: "Yanlış kişi" });
    expect(clinic.balance()).toBe(0);
    expect(clinic.open(id)).toMatchObject({ isCancelled: true, debts: [] });
  });

  it("says why it is refused", () => {
    const clinic = openClinic();
    const what = { client: clinic.ayse.id, product: clinic.exam.id };
    expect(
      clinic.refusal("billing.charge.add", { ...what, on: "2026-12-23" })
    ).toBe("Ücret ileri bir güne yazılmaz.");
    expect(
      clinic.refusal("billing.charge.add", { ...what, discount: tl(1001) })
    ).toBe("İskonto tutardan büyük olamaz.");
    expect(
      clinic.refusal("billing.charge.add", {
        ...what,
        product: clinic.ayse.id,
      })
    ).toBe("Hizmet ya da ürün bulunamadı.");
    expect(
      clinic.refusal("billing.charge.open", { charge: clinic.ayse.id })
    ).toBe("Ücret satırı bulunamadı.");
    const { id } = clinic.call<{ id: string }>("billing.charge.add", {
      ...what,
      price: 0,
    });
    expect(clinic.charges()[0]).toMatchObject({ charge_status: "paid" });
    expect(
      clinic.refusal("billing.charge.setDue", { charge: id, dueOn: DAY })
    ).toBe("Bu ücretin borcu yok.");
    clinic.call("billing.charge.cancel", { charge: id, reason: "Yanlış" });
    expect(
      clinic.refusal("billing.charge.cancel", { charge: id, reason: "Yine" })
    ).toBe("Bu ücret iptal edilmiş.");
    expect(
      clinic.refusal("billing.externalDoc.set", {
        charges: [id],
        kind: "paper",
        no: "12",
        date: DAY,
      })
    ).toBe("İptal edilmiş ücrete belge no yazılmaz.");
    const row = clinic.charges()[0] as Row;
    for (const [channel, input] of [
      ["billing.charge:save", { ...versionOf(row), external_no: "1" }],
      ["billing.charge:remove", versionOf(row)],
    ] as const)
      expect(clinic.refusal(channel, input)).toBe(
        "Ücret, yapılan işle birlikte yazılır; kendi sayfasından değiştirin."
      );
  });
});

describe("a plan's item", () => {
  it("is charged once, when its last stage is done", () => {
    const clinic = openClinic();
    const plan = clinic.add("plans.plan", {
      client: clinic.ayse.id,
      title: "Tedavi",
      plan_kind: "treatment",
    });
    const item = clinic.add("plans.item", {
      plan: plan.id,
      service: clinic.exam.id,
      quantity: 1,
    });
    clinic.call("plans.decide", {
      plan: plan.id,
      items: [{ item: item.id, decision: "accepted" }],
    });
    const encounter = clinic.see([
      { service: clinic.exam.id, quantity: 1, planItem: item.id },
    ]);
    expect(only(clinic)).toMatchObject({
      total: tl(1000),
      source: { type: "practice.plan_item", id: item.id },
    });
    clinic.call("encounters.reopen", { encounter, reason: "Yanlış" });
    expect(clinic.balance()).toBe(0);
    clinic.call("plans.item.advance", { item: item.id });
    expect(clinic.balance()).toBe(tl(1000));
    clinic.call("plans.item.retreat", { item: item.id });
    expect(clinic.balance()).toBe(0);
  });
});

export type { Practice };
