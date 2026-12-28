// What is given up: the money taken for it is asked about once, and it can be put back.
import { describe, expect, it } from "vitest";

import { openPractice, tl } from "../support/practice";
import type { Row, Values } from "../support/practice";

type Asked = {
  readonly ok: false;
  readonly details: { readonly ask?: string; readonly amount?: number };
};

const openClinic = () => {
  const clinic = openPractice();
  const { add, answer, call } = clinic;
  const doctor = clinic.employee("Dr. Elif Kaya");
  const exam = add("services.service", {
    name: "Muayene",
    sale_price: 10_000_000,
    vat_rate: 1000,
    duration: 30,
  });
  const ayse = clinic.client("Ayşe Demir");
  const account = clinic.file(ayse.id).accountId;
  return {
    ...clinic,
    account,
    ayse,
    exam,
    balance: () =>
      call<{ balance: number }>("party.account.state", { account }).balance,
    till: () =>
      call<{ kind: string; balance: number }[]>("treasury.accounts").find(
        ({ kind }) => kind === "cash"
      )?.balance,
    collect: (lira: number) =>
      call<{ id: string }>("billing.collect", {
        account,
        amount: tl(lira),
        method: "cash",
      }),
    book: (time: string): string =>
      call<{ id: string }>("calendar.book", {
        client: ayse.id,
        service: exam.id,
        staff: doctor.id,
        startsAt: `2026-12-23T${time}`,
      }).id,
    visit: (): string => {
      const id = call<{ ids: string[] }>("encounters.open", {
        client: ayse.id,
        staff: doctor.id,
        kind: "Görüşme",
      }).ids[0] as string;
      call("encounters.close", {
        encounter: id,
        services: [{ service: exam.id, quantity: 1 }],
      });
      return id;
    },
    /** What it is asked about the money, in kuruş. */
    asks: (channel: string, input: Values): number => {
      const { details, ok } = answer(channel, input) as unknown as Asked;
      expect([ok, details.ask]).toEqual([false, "money"]);
      return details.amount ?? 0;
    },
  };
};

describe("an appointment given up", () => {
  const deposit = (clinic: ReturnType<typeof openClinic>): void => {
    clinic.call("billing.deposit.take", {
      client: clinic.ayse.id,
      amount: tl(300),
      method: "cash",
    });
  };
  const status = (clinic: ReturnType<typeof openClinic>, id: string) =>
    clinic.call<{ status: string }>("calendar.open", { appointment: id })
      .status;

  it("asks what becomes of its deposit, and gives it back or leaves it", () => {
    const clinic = openClinic();
    const id = clinic.book("10:00");
    deposit(clinic);
    const cancel = { appointment: id, by: "practice" };
    expect(clinic.asks("calendar.cancel", cancel)).toBe(tl(300));
    expect(status(clinic, id)).toBe("planned");
    clinic.call("calendar.cancel", { ...cancel, money: "give_back" });
    expect([status(clinic, id), clinic.balance(), clinic.till()]).toEqual([
      "cancelled",
      0,
      0,
    ]);

    const other = clinic.book("11:00");
    deposit(clinic);
    clinic.call("calendar.cancel", {
      appointment: other,
      by: "practice",
      money: "keep",
    });
    expect([clinic.balance(), clinic.till()]).toEqual([-tl(300), tl(300)]);
  });

  it("asks nothing while the money waits for another hour", () => {
    const clinic = openClinic();
    const first = clinic.book("10:00");
    clinic.book("11:00");
    deposit(clinic);
    clinic.call("calendar.cancel", { appointment: first, by: "practice" });
    expect(status(clinic, first)).toBe("cancelled");
  });

  it("stands again at its hour, without the fee of a late cancelling", () => {
    const clinic = openClinic();
    clinic.call("core.settings.save", {
      key: "calendar.lateCancelFee",
      value: tl(200),
    });
    clinic.call("core.settings.save", {
      key: "calendar.cancelHours",
      value: 48,
    });
    const id = clinic.book("10:00");
    clinic.call("calendar.cancel", { appointment: id, by: "client" });
    expect(clinic.balance()).toBe(tl(200));
    clinic.call("calendar.restore", { appointment: id });
    expect([status(clinic, id), clinic.balance()]).toEqual(["planned", 0]);
    expect(
      clinic.refusal("calendar.restore", { appointment: id })
    ).toBeTruthy();
    clinic.call("calendar.cancel", { appointment: id, by: "practice" });
    clinic.book("10:00");
    expect(clinic.refusal("calendar.restore", { appointment: id })).toBe(
      "CONFLICT"
    );
  });
});

describe("an encounter given up", () => {
  it("is cancelled when it is finished too, and comes back open", () => {
    const clinic = openClinic();
    const encounter = clinic.visit();
    clinic.collect(1000);
    expect(clinic.asks("encounters.cancel", { encounter })).toBe(tl(1000));
    expect(clinic.balance()).toBe(0);
    clinic.call("encounters.cancel", { encounter, money: "give_back" });
    expect([clinic.balance(), clinic.till()]).toEqual([0, 0]);
    const state = () =>
      clinic.call<{ status: string }>("encounters.get", { encounter }).status;
    expect(state()).toBe("cancelled");
    clinic.call("encounters.restore", { encounter });
    expect(state()).toBe("open");
    // Ended again it is owed again, as it was.
    const { services } = clinic.call<{ services: Row[] }>(
      "encounters.closing",
      { encounter }
    );
    expect(services).toMatchObject([{ service: clinic.exam.id, quantity: 1 }]);
  });
});

describe("a sold package given up", () => {
  const sell = (clinic: ReturnType<typeof openClinic>): string => {
    const { id } = clinic.add("services.package", {
      name: "Üçlü paket",
      service: clinic.exam.id,
      sessions: 3,
      sale_price: 10_000_000,
      vat_rate: 1000,
    });
    return clinic.call<{ id: string }>("plans.package.sell", {
      client: clinic.ayse.id,
      package: id,
    }).id;
  };
  const rights = (clinic: ReturnType<typeof openClinic>) =>
    clinic.call<{
      rights: { id: string; canRestore: boolean; remaining: number }[];
    }>("plans.entitlement.balance", { client: clinic.ayse.id }).rights;

  it("goes with its instalments, and asks about what was paid", () => {
    const clinic = openClinic();
    const sale = sell(clinic);
    const [charge] = clinic.list("billing.charge", {
      filters: { client: [clinic.ayse.id] },
    }).rows as [Row];
    clinic.call("billing.plan.create", {
      client: clinic.ayse.id,
      charges: [charge.id],
      downPayment: tl(400),
      method: "cash",
      count: 2,
      firstDue: "2027-02-01",
    });
    expect(clinic.asks("plans.package.cancel", { sale })).toBe(tl(400));
    clinic.call("plans.package.cancel", { sale, money: "give_back" });
    expect([clinic.balance(), clinic.till()]).toEqual([0, 0]);
  });

  it("comes back at its whole price after some of it was used (P16)", () => {
    const clinic = openClinic();
    const sale = sell(clinic);
    clinic.visit();
    expect(clinic.balance()).toBe(tl(1000));
    clinic.call("plans.package.cancel", { sale });
    expect(clinic.balance()).toBe(33_333);
    const [right] = rights(clinic);
    expect(right).toMatchObject({ canRestore: true });
    clinic.call("plans.entitlement.restore", { right: right?.id });
    expect(clinic.balance()).toBe(tl(1000));
    expect(rights(clinic)).toMatchObject([{ canRestore: false, remaining: 2 }]);
  });
});

it("a charge given up asks about the money it had", () => {
  const clinic = openClinic();
  const { id: charge } = clinic.call<{ id: string }>("billing.charge.add", {
    client: clinic.ayse.id,
    product: clinic.exam.id,
  });
  clinic.collect(1000);
  expect(clinic.asks("billing.charge.cancel", { charge })).toBe(tl(1000));
  clinic.call("billing.charge.cancel", { charge, money: "keep" });
  expect(clinic.balance()).toBe(-tl(1000));
});
