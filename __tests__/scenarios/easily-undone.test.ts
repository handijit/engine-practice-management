// What somebody new to the program does wrong, or finds missing, on an ordinary day.
import type { SectorEngine } from "@handijitcom/engine-practice-management/sqlite";
import { describe, expect, it } from "vitest";

import { openPractice, tl } from "../support/practice";
import type { Practice, Values } from "../support/practice";

type Asked = {
  readonly message: string;
  readonly details: { readonly accept?: string; readonly ask?: string };
};
type Line = {
  readonly label: string;
  readonly document: string;
  readonly documentId: string;
};

/** What a refused write says. */
const sentence = (
  { answer }: Pick<Practice, "answer">,
  channel: string,
  input: Values
): string => (answer(channel, input) as unknown as { message: string }).message;

const openClinic = () => {
  const engines: SectorEngine[] = [];
  const clinic = openPractice({
    sector: {
      operations: (_, engine) => {
        engines.push(engine);
        return {};
      },
    },
  });
  const { add, call } = clinic;
  const doctor = clinic.employee("Dr. Elif Kaya");
  const exam = add("services.service", {
    name: "Muayene",
    sale_price: 10_000_000,
    duration: 30,
  });
  return {
    ...clinic,
    sector: () => engines.at(-1) as SectorEngine,
    doctor,
    exam,
    book: (client: string, startsAt: string): string =>
      call<{ id: string }>("calendar.book", {
        client,
        service: exam.id,
        staff: doctor.id,
        startsAt,
      }).id,
    visit: (client: string): string => {
      const id = call<{ ids: string[] }>("encounters.open", {
        client,
        staff: doctor.id,
        kind: "Görüşme",
      }).ids[0] as string;
      call("encounters.close", {
        encounter: id,
        services: [{ service: exam.id, quantity: 1 }],
      });
      return id;
    },
    balance: (account: string): number =>
      call<{ balance: number }>("party.account.state", { account }).balance,
    lines: (account: string): readonly Line[] =>
      call<{ rows: Line[] }>("party.account.statement", { account }).rows,
  };
};

describe("a sale", () => {
  it("cancelled from the account puts what was sold back on the shelf, when it came back", () => {
    const clinic = openClinic();
    const { add, call, get } = clinic;
    const food = add("catalog.product", {
      name: "Mama",
      group: add("catalog.group", { name: "Mamalar" }).id,
      sale_price: 4_500_000,
    });
    call("stock.item.enter", { product: food.id, quantity: 100_000 });
    const ayse = clinic.client("Ayşe Demir");
    const { accountId: account } = clinic.file(ayse.id);
    const sell = (): string => {
      call("stock.sell", {
        client: ayse.id,
        lines: [{ product: food.id, quantity: 20_000, price: tl(450) }],
      });
      return clinic
        .list("billing.charge", { filters: { client: [ayse.id] } })
        .rows.find((row) => row["charge_status"] === "open")?.id as string;
    };
    const held = () => get("catalog.product", food.id)["on_hand"];

    const returned = sell();
    expect(held()).toBe(80_000);
    expect(
      call<{ sold: string }>("billing.charge.open", { charge: returned }).sold
    ).toMatch(/^2 /);
    call("billing.charge.cancel", { charge: returned, isReturned: true });
    expect(held()).toBe(100_000);
    expect(clinic.balance(account)).toBe(0);
    expect(
      call<{ sold: string | null }>("billing.charge.open", { charge: returned })
        .sold
    ).toBeNull();

    call("billing.charge.cancel", { charge: sell() });
    expect(held()).toBe(80_000);
    expect(clinic.balance(account)).toBe(0);
  });

  it("put back in Stok asks about the money taken for it", () => {
    const clinic = openClinic();
    const { add, answer, call } = clinic;
    const food = add("catalog.product", {
      name: "Mama",
      group: add("catalog.group", { name: "Mamalar" }).id,
    });
    call("stock.item.enter", { product: food.id, quantity: 100_000 });
    const ayse = clinic.client("Ayşe Demir");
    const { accountId: account } = clinic.file(ayse.id);
    const [usage] = call<{ usages: string[] }>("stock.sell", {
      client: ayse.id,
      lines: [{ product: food.id, quantity: 10_000, price: tl(450) }],
    }).usages;
    call("billing.collect", { account, amount: tl(450), method: "cash" });
    expect(answer("stock.consume.reverse", { usage })).toMatchObject({
      ok: false,
      details: { ask: "money" },
    });
    call("stock.consume.reverse", { usage, money: "give_back" });
    expect(clinic.balance(account)).toBe(0);
    expect(sentence(clinic, "stock.consume.reverse", { usage: "yok" })).toBe(
      "Kullanım bulunamadı."
    );
  });
});

describe("a file written deceased", () => {
  it("gives its hours and its calls up, and takes them back when that was a mistake", () => {
    const clinic = openClinic();
    const { call, change, get } = clinic;
    const ayse = clinic.client("Ayşe Demir");
    const other = clinic.client("Mert Can");
    const kept = clinic.book(ayse.id, "2026-12-24T10:00");
    const lost = clinic.book(ayse.id, "2026-12-25T10:00");
    const cancelled = clinic.book(ayse.id, "2026-12-28T10:00");
    call("calendar.cancel", { appointment: cancelled, by: "client" });
    call("followups.add", {
      client: ayse.id,
      dueOn: "2027-01-10",
      detail: "Tahlil sonucu",
    });
    const calls = () =>
      call<{ total: number }>("followups.list", {
        client: ayse.id,
        view: "later",
      }).total;
    const status = (appointment: string) =>
      get("calendar.appointment", appointment)["appointment_status"];
    expect(calls()).toBe(1);

    const gone = change("party.client", get("party.client", ayse.id), {
      client_status: "deceased",
    });
    expect([kept, lost, cancelled].map(status)).toEqual([
      "cancelled",
      "cancelled",
      "cancelled",
    ]);
    expect(calls()).toBe(0);
    clinic.book(other.id, "2026-12-25T10:00");

    change("party.client", gone, { client_status: "active" });
    // One hour is free still, one was given to somebody else, one was given up by hand.
    expect([kept, lost, cancelled].map(status)).toEqual([
      "planned",
      "cancelled",
      "cancelled",
    ]);
    expect(calls()).toBe(1);
  });

  it("by an earlier version is not called any more from the next day on", () => {
    const clinic = openClinic();
    const { call } = clinic;
    const ayse = clinic.client("Ayşe Demir");
    call("followups.add", {
      client: ayse.id,
      dueOn: "2027-01-10",
      detail: "Tahlil sonucu",
    });
    clinic
      .engine()
      .data.db.prepare(
        "UPDATE practice_client SET status = 'deceased' WHERE id = ?"
      )
      .run(ayse.id);
    clinic.engine().services.lookAgain();
    expect(
      call<{ total: number }>("followups.list", {
        client: ayse.id,
        view: "later",
      }).total
    ).toBe(0);
  });
});

describe("the statement", () => {
  it("calls money by its name, and says whose work it is on an account of several", () => {
    const clinic = openClinic();
    const { call } = clinic;
    const owner = clinic.owner("Ayşe Kaya");
    const cat = clinic.animal("Boncuk", owner, { species: "cat" });
    const { accountId: account } = clinic.file(cat.id);
    clinic.visit(cat.id);
    const { id: payment } = call<{ id: string }>("billing.collect", {
      account,
      amount: tl(1_000),
      method: "cash",
    });
    const named = () => clinic.lines(account).map(({ label }) => label);
    expect(named()).toEqual([
      expect.stringMatching(/^Muayene/),
      expect.stringMatching(/^Tahsilat/),
    ]);
    expect(clinic.lines(account)[1]).toMatchObject({ documentId: payment });
    clinic.animal("Karabaş", owner, { species: "dog" });
    expect(named()[0]).toMatch(/^Boncuk · Muayene/);
  });
});

describe("the day's end", () => {
  it("made too early is taken back the same day, and not after", () => {
    const clinic = openClinic();
    const { call } = clinic;
    const ayse = clinic.client("Ayşe Demir");
    const { accountId: account } = clinic.file(ayse.id);
    clinic.visit(ayse.id);
    call("billing.collect", { account, amount: tl(400), method: "cash" });
    const days = () =>
      call<{ rows: { id: string; canReopen: boolean }[] }>(
        "treasury.session.list",
        { isClosed: true }
      ).rows;
    const open = () =>
      call<{ rows: { id: string }[] }>("treasury.session.list", {}).rows[0]
        ?.id as string;
    const close = () =>
      call("treasury.session.close", {
        counts: [{ sessionId: open(), counted: tl(400) }],
      });
    close();
    expect(days()).toMatchObject([{ canReopen: true }]);
    const { id: session } = days()[0] as { id: string };
    call("treasury.session.reopen", { session });
    expect(days()).toEqual([]);
    call("billing.collect", { account, amount: tl(600), method: "cash" });
    call("treasury.session.close", {
      counts: [{ sessionId: open(), counted: tl(1_000) }],
    });
    clinic.later(1);
    expect(days()[0]).toMatchObject({ canReopen: false });
    expect(sentence(clinic, "treasury.session.reopen", { session })).toBe(
      "Yalnız bugün yapılan gün sonu geri alınır."
    );
  });

  it("has the usual kinds of expense from the first day", () => {
    const { list } = openClinic();
    expect(list("billing.expense-kind").rows.map(({ name }) => name)).toEqual(
      expect.arrayContaining(["Kira", "Fatura", "Malzeme", "Diğer"])
    );
  });
});

describe("an invoice given back", () => {
  it("asks about the money taken for it", () => {
    const clinic = openClinic();
    const { answer, call, list } = clinic;
    const ayse = clinic.client("Ayşe Demir");
    const { accountId: account } = clinic.file(ayse.id);
    clinic.visit(ayse.id);
    call("billing.collect", { account, amount: tl(1_000), method: "cash" });
    const charges = list("billing.charge").rows.map(({ id }) => id);
    const { id: draft, version } = call<{ id: string; version: number }>(
      "billing.invoice.draft",
      {
        account,
        charges,
      }
    );
    call("billing.invoice.issue", {
      invoice: draft,
      version,
      exemption: "350",
    });
    const asked = answer("billing.invoice.return", {
      invoice: draft,
    }) as unknown as Asked;
    expect(asked.details.ask).toBe("money");
    call("billing.invoice.return", { invoice: draft, money: "keep" });
    expect(clinic.balance(account)).toBe(-tl(1_000));
  });
});

describe("a new file", () => {
  it("with a name and phone already here is asked about", () => {
    const { answer, call } = openClinic();
    const client = { name: "Ayşe Demir", phone: "0532 111 22 33" };
    call("party.enroll", { client });
    const again = answer("party.enroll", { client }) as unknown as Asked;
    expect(again.details.accept).toBe("same_phone");
    expect(again.message).toContain("Ayşe Demir");
    // A child shares the phone of the parent.
    call("party.enroll", { client: { ...client, name: "Mert Demir" } });
    call("party.enroll", { client, accept: ["same_phone"] });
  });

  it("of an animal finds its owner by the phone", () => {
    const { answer, call } = openClinic();
    const owner = { name: "Ayşe Kaya", phone: "0532 111 22 33" };
    call("party.enroll", {
      client: { name: "Boncuk", species: "cat" },
      owner,
    });
    const second = {
      client: { name: "Karabaş", species: "dog" },
      owner: { ...owner, name: "AYŞE KAYA" },
    };
    expect(answer("party.enroll", second)).toMatchObject({
      details: { accept: "same_phone" },
    });
    const [found] = call<{ id: string; name: string }[]>("party.owner.find", {
      phone: "0532 111 22 33",
    });
    expect(found?.name).toBe("Ayşe Kaya");
    expect(call("party.owner.find", { phone: "0532 999 99 99" })).toEqual([]);
    call("party.enroll", { ...second, owner: found?.id });
  });

  it("is not born tomorrow", () => {
    const clinic = openClinic();
    expect(
      sentence(clinic, "party.client:save", {
        name: "Ayşe Demir",
        birth_date: "2027-01-01",
      })
    ).toMatch(/ileri olamaz/);
  });
});

describe("a session a later right pays", () => {
  it("is taken off the client and written to who gave the right", () => {
    const clinic = openClinic();
    const { add, sector } = clinic;
    const ayse = clinic.client("Ayşe Demir");
    const { accountId: account } = clinic.file(ayse.id);
    const sgk = clinic.institution("SGK");
    add("party.coverage", {
      client: ayse.id,
      institution: sgk.id,
      valid_from: "2026-12-01",
    });
    const encounter = clinic.visit(ayse.id);
    const service = clinic.exam.id;
    const of = {
      client: ayse.id,
      services: [service],
      from: "2026-12-01",
      to: "2026-12-31",
    };
    const { sessions, rights } = sector();
    expect(sessions.charged(of)).toMatchObject([
      { encounter, service, on: "2026-12-22" },
    ]);
    const cover = () =>
      clinic
        .engine()
        .data.transaction(() => sessions.cover(encounter, service, "Rapor"));
    expect(cover()).toBe(0);
    clinic.engine().data.transaction(() => {
      rights.give({
        client: ayse.id,
        service,
        source: "report",
        amount: 2,
        from: "2026-12-01",
        to: "2026-12-31",
        id: "r1",
        note: "",
      });
    });
    expect(cover()).toBe(1);
    expect(sessions.charged(of)).toEqual([]);
    expect(clinic.balance(account)).toBe(0);
    expect(cover()).toBe(0);
  });
});

describe("a sector's own work", () => {
  it("is charged, and taken back with the question about its money", () => {
    const clinic = openClinic();
    const { call, sector } = clinic;
    const ayse = clinic.client("Ayşe Demir");
    const { accountId: account } = clinic.file(ayse.id);
    const { cancelWork, charges } = sector();
    charges.post("asi-1", {
      client: ayse.id,
      product: clinic.exam.id,
      on: "2026-12-22",
      price: tl(300),
    });
    expect(clinic.balance(account)).toBe(tl(300));
    call("billing.collect", { account, amount: tl(300), method: "cash" });
    const back = () => {
      charges.cancel("asi-1", "Yanlış");
    };
    expect(() =>
      clinic.engine().data.transaction(() => {
        cancelWork(ayse.id, { reason: "", accept: [] }, back);
      })
    ).toThrow(/ne olsun/);
    clinic.engine().data.transaction(() => {
      cancelWork(ayse.id, { reason: "", accept: [], money: "give_back" }, back);
    });
    expect(clinic.balance(account)).toBe(0);
  });
});
