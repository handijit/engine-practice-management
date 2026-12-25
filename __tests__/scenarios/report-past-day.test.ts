import { addDays } from "@handijitcom/date";
import { practiceReports } from "@handijitcom/engine-practice-management";
import type { ReportDefinition } from "@handijitcom/report";
import { describe, expect, it } from "vitest";

import { DAY, openPractice, tl } from "../support/practice";
import type { Practice, Values } from "../support/practice";

/** The filter of the one day a report is as of. */
const dayOf = ({ filters = [] }: ReportDefinition): string | undefined =>
  filters.find(({ type }) => type === "date")?.key;

/** A report's rows as of a day, whatever their state. */
const asOf = (clinic: Practice, id: string, day: string): Values[] => {
  const report = practiceReports(String).find(
    (each) => each.id === id
  ) as ReportDefinition;
  return clinic
    .call<{ rows: { values: Values }[] }>("dashboard.report.page", {
      id,
      request: { filters: { [dayOf(report) as string]: day } },
    })
    .rows.map(({ values }) => values)
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
};

/** What happens to the rights of a clinic, each on a day of its own. */
const openRights = () => {
  const clinic = openPractice();
  const { add, call } = clinic;
  const doctor = clinic.employee("Dr. Elif Kaya");
  const exam = add("services.service", {
    name: "Muayene",
    sale_price: 10_000_000,
    vat_rate: 1000,
    duration: 60,
  });
  const pack = add("services.package", {
    name: "Muayene paketi",
    service: exam.id,
    sessions: 3,
    sale_price: 20_000_000,
    vat_rate: 1000,
    valid_days: 60,
  });
  const [ayse, bora, twin] = ["Ayşe Demir", "Bora Can", "Bora Can"].map(
    (name) => clinic.client(name).id
  ) as [string, string, string];
  const sell = (client: string, on?: string): string =>
    call<{ id: string }>("plans.package.sell", { client, package: pack.id, on })
      .id;
  const grant = (client: string, from: string, to: string | null = null) =>
    call("plans.entitlement.grant", {
      client,
      service: exam.id,
      source: "report",
      amount: 5,
      from,
      to,
    });
  const see = (client: string): string => {
    const [encounter = ""] = call<{ ids: string[] }>("encounters.open", {
      client,
      staff: doctor.id,
      kind: "Muayene",
    }).ids;
    call("encounters.close", { encounter, services: [{ service: exam.id }] });
    return encounter;
  };
  const { entitlement } = clinic.engine().services;
  const rightOf = (sale: string) => {
    const right = entitlement.packages
      .list()
      .find(({ sourceId }) => sourceId === sale);
    return right as NonNullable<typeof right>;
  };
  return { ...clinic, ayse, bora, twin, sell, grant, see, rightOf };
};

describe("a report as of a day gone by", () => {
  it("is known here with whether it says that day's state", () => {
    expect(
      practiceReports(String)
        .filter((report) => dayOf(report) !== undefined)
        .map(({ id }) => id)
        .sort()
    ).toEqual(["entitlements"]);
  });

  it("gives the rights as they were, not what was used or sold since (R11)", () => {
    const clinic = openRights();
    clinic.sell(clinic.ayse);
    clinic.later(3);
    clinic.see(clinic.ayse);
    clinic.sell(clinic.bora);

    expect(asOf(clinic, "entitlements", DAY)).toMatchObject([
      { client_name: "Ayşe Demir", granted: 3, used: 0, remaining: 3 },
    ]);
    // One written for an earlier day counts from that day.
    clinic.sell(clinic.twin, addDays(DAY, 1));
    expect(asOf(clinic, "entitlements", DAY)).toHaveLength(1);
    expect(asOf(clinic, "entitlements", addDays(DAY, 1))).toHaveLength(2);
  });

  it("keeps a right that was deleted and put back as one, never away", () => {
    const clinic = openRights();
    clinic.grant(clinic.ayse, DAY);
    clinic.later(2);
    const [right] = clinic
      .engine()
      .services.entitlement.packages.list()
      .map(({ id }) => id);
    clinic.call("plans.entitlement.remove", { right });
    expect(asOf(clinic, "entitlements", DAY)).toHaveLength(1);
    expect(asOf(clinic, "entitlements", addDays(DAY, 2))).toEqual([]);
    clinic.call("plans.entitlement.restore", { right });
    for (const day of [DAY, addDays(DAY, 1), addDays(DAY, 2)])
      expect(asOf(clinic, "entitlements", day)).toMatchObject([
        { granted: 5, used: 0, remaining: 5 },
      ]);
  });

  it("does not know a package that was taken back on the day it was sold", () => {
    const clinic = openRights();
    const sale = clinic.sell(clinic.ayse);
    expect(asOf(clinic, "entitlements", DAY)).toHaveLength(1);
    clinic.call("plans.package.cancel", { sale, reason: "Yanlış paket" });
    expect(asOf(clinic, "entitlements", DAY)).toEqual([]);
    clinic.later(1);
    expect(asOf(clinic, "entitlements", DAY)).toEqual([]);
  });

  it("is what the file itself said on that day, whatever was written after it", () => {
    const clinic = openRights();
    const { ayse, bora, call, grant, rightOf, see, sell, twin } = clinic;
    const { entitlement } = clinic.engine().services;
    let [used, unused, visit] = ["", "", ""];
    const days: readonly (() => void)[] = [
      () => {
        used = sell(ayse);
        grant(bora, DAY, addDays(DAY, 6));
      },
      () => {
        visit = see(ayse);
        see(bora);
      },
      // Within the day an encounter may be opened again.
      () => {
        clinic.clock.now -= 3_600_000;
        call("encounters.reopen", { encounter: visit, reason: "Yanlış" });
      },
      // A package still to begin, and one nobody will use.
      () => {
        grant(twin, addDays(DAY, 9));
        unused = sell(twin);
      },
      () => call("plans.package.cancel", { sale: unused, reason: "Vazgeçti" }),
      () => see(ayse),
      // A sector may lengthen a right, and give back a part of what was used.
      () => {
        entitlement.packages.extend(rightOf(used).id, {
          days: 5,
          reason: "Tatil",
        } as never);
        const [taken] = entitlement.ledger
          .list({
            packageId: rightOf(used).id,
            kinds: ["consume"],
          })
          .filter(
            ({ reversedBy, reversesId }) =>
              reversedBy === null && reversesId === null
          );
        entitlement.ledger.refund({
          consumptionId: taken?.id,
          sourceType: "test.refund",
          sourceId: "1",
        } as never);
      },
      () => see(ayse),
      () => call("plans.package.cancel", { sale: used, reason: "Taşındı" }),
      () =>
        call("party.duplicates.merge", {
          keep: bora,
          merge: twin,
          version: clinic.file(twin).client.version,
        }),
      () => call("party.duplicates.unmerge", { keep: bora, merge: twin }),
    ];
    const said = days.map((happens) => {
      happens();
      const today = new Date(clinic.clock.now).toISOString().slice(0, 10);
      const rows = asOf(clinic, "entitlements", today);
      clinic.later(1);
      return { today, rows };
    });

    // Every one of them changed what the report says.
    const states = said.map(({ rows }) => JSON.stringify(rows));
    expect(new Set(states).size).toBeGreaterThan(8);
    expect(
      said.map(({ today }) => ({
        today,
        rows: asOf(clinic, "entitlements", today),
      }))
    ).toEqual(said);
  });

  it("is what the statements close with on that day, whatever was owed, paid or taken back after it", () => {
    const clinic = openPractice();
    const { add, call } = clinic;
    const exam = add("services.service", {
      name: "Muayene",
      sale_price: 10_000_000,
      vat_rate: 1000,
      duration: 30,
    });
    const [ayse, bora] = ["Ayşe Demir", "Bora Can"].map(
      (name) => clinic.client(name).id
    ) as [string, string];
    const owe = (client: string, lira: number): string =>
      call<{ id: string }>("billing.charge.add", {
        client,
        product: exam.id,
        price: tl(lira),
      }).id;
    const collect = (client: string, lira: number): string =>
      call<{ id: string }>("billing.collect", {
        account: clinic.file(client).accountId,
        amount: tl(lira),
        method: "cash",
      }).id;
    let [second, paid, wrong] = ["", "", ""];
    const days: readonly (() => void)[] = [
      () => owe(ayse, 300),
      () => {
        second = owe(bora, 200);
      },
      () => {
        paid = collect(ayse, 100);
      },
      () => owe(ayse, 500),
      () =>
        call("billing.collect.reverse", {
          payment: paid,
          reason: "Yanlış kişi",
        }),
      () => {
        wrong = collect(bora, 200);
      },
      () =>
        call("billing.collect.reverse", { payment: wrong, reason: "Yanlış" }),
      () => collect(ayse, 800),
      () => call("billing.charge.change", { charge: second, price: tl(350) }),
      () => call("billing.charge.cancel", { charge: second, reason: "Yanlış" }),
    ];
    const closings = (to: string) =>
      [ayse, bora].map((client) => {
        const { closing, rows } = call<{ closing: number; rows: unknown[] }>(
          "party.account.statement",
          { account: clinic.file(client).accountId, to }
        );
        return { closing, count: rows.length };
      });
    const said = days.map((happens) => {
      happens();
      const today = new Date(clinic.clock.now).toISOString().slice(0, 10);
      const debtors = call<{ rows: unknown[] }>("dashboard.report.page", {
        id: "debtors",
        request: {},
      }).rows.length;
      const accounts = closings(today);
      clinic.later(1);
      return { today, debtors, accounts };
    });

    // The report is of the day it is read on.
    expect(said.map(({ debtors }) => debtors)).toEqual([
      1, 2, 2, 2, 2, 1, 2, 1, 1, 0,
    ]);
    expect(said.map(({ today }) => closings(today))).toEqual(
      said.map(({ accounts }) => accounts)
    );
  });
});
