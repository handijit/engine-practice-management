// An import taken back after its records were used: what a file, a visit or a paper names stays,
// with the reason of its "Sil", and the unused ones go. Every record that is read from a file.
import {
  ALL_RECORDS,
  definePracticeProgram,
} from "@handijitcom/engine-practice-management";
import { StatementSync } from "node:sqlite";

import { describe, expect, it, vi } from "vitest";

import { openPractice } from "../support/practice";
import type { Row, Values } from "../support/practice";

const DAY = "2026-12-22";

const openWith = (clients: "animals" | "people") => {
  const practice = openPractice({
    program: definePracticeProgram({
      id: "import-undo",
      name: "Import Undo",
      glyph: "program-frame",
      clients,
      hasGroups: true,
    }),
  });
  const { add, call } = practice;
  const doctor = practice.employee("Dr. Elif Kaya");
  const exam = add("services.service", {
    name: "Muayene",
    sale_price: 100_000,
  });
  const owner = practice.owner("Sahip Er");
  const file =
    clients === "animals"
      ? practice.animal("Boncuk", owner)
      : practice.client("Deniz Er");
  const [group] = practice.list("catalog.group").rows as [Row];
  return {
    ...practice,
    doctor,
    exam,
    file,
    group,
    see: (more: Values = {}): string =>
      call<{ ids: string[] }>("encounters.open", {
        client: file.id,
        staff: doctor.id,
        kind: "Muayene",
        ...more,
      }).ids[0] as string,
    book: (more: Values = {}): string =>
      call<{ id: string }>("calendar.book", {
        client: file.id,
        service: exam.id,
        staff: doctor.id,
        startsAt: `${DAY}T14:00`,
        ...more,
      }).id,
    charge: (more: Values = {}): string =>
      call<{ id: string }>("billing.charge.add", {
        client: file.id,
        product: exam.id,
        price: 100_000,
        ...more,
      }).id,
    plan: (service: string, more: Values = {}): Row =>
      add("plans.item", {
        plan: add("plans.plan", {
          client: file.id,
          title: "Plan",
          plan_kind: "treatment",
          ...more,
        }).id,
        service,
        quantity: 1,
      }),
  };
};
type Opened = ReturnType<typeof openWith>;
type Use = (at: Opened, id: string) => unknown;
type Imported = {
  readonly clients?: "animals";
  readonly columns: readonly string[];
  readonly rows: (
    at: Opened
  ) => readonly [readonly string[], readonly string[]];
  readonly uses: Readonly<Record<string, Use>>;
  /** The uses that do not stop its "Sil", and so not its "Geri al" either. */
  readonly goes?: readonly string[];
  /** The uses that are removed again on the screen, by the records they are made of. */
  readonly dropped?: Readonly<Record<string, readonly string[]>>;
};

const seenAs: Record<string, Use> = {
  encounter: (at, client) => at.see({ client }),
  appointment: (at, client) => at.book({ client }),
  charge: (at, client) => at.charge({ client }),
  plan: (at, client) => at.plan(at.exam.id, { client }),
};

const IMPORTED: Readonly<Record<string, Imported>> = {
  "party.client": {
    columns: ["name", "phone", "opening_balance"],
    rows: () => [
      ["Ayşe Demir", "0532 111 22 33", "100"],
      ["Burak Can", "0532 111 22 34", "200"],
    ],
    uses: {
      ...seenAs,
      relation: (at, client) =>
        at.add("party.relation", {
          client,
          name: "Fatma Demir",
          phone: "0532 111 22 39",
          relation_kind: "parent",
        }),
      group: (at, client) =>
        at.add("party.group", {
          name: "Çift",
          group_kind: "couple",
          members: [client, at.file.id],
        }),
    },
    goes: ["relation"],
    dropped: {
      plan: ["plans.item", "plans.plan"],
      group: ["party.group"],
    },
  },
  "party.animal": {
    clients: "animals",
    columns: ["name", "owner"],
    rows: () => [
      ["Pamuk", "Sahip Er"],
      ["Duman", "Sahip Er"],
    ],
    uses: seenAs,
    dropped: { plan: ["plans.item", "plans.plan"] },
  },
  "party.owner": {
    clients: "animals",
    columns: ["name", "phone", "opening_balance"],
    rows: () => [
      ["Ayşe Demir", "0532 111 22 33", "100"],
      ["Burak Can", "0532 111 22 34", "200"],
    ],
    uses: { animal: (at, owner) => at.animal("Pamuk", { id: owner } as Row) },
    dropped: { animal: ["party.animal"] },
  },
  "party.institution": {
    columns: ["name", "kind"],
    rows: () => [
      ["Anka", "Laboratuvar"],
      ["Ege", "Laboratuvar"],
    ],
    uses: {
      labwork: (at, laboratory) =>
        at.call("labwork.send", {
          client: at.file.id,
          laboratory,
          workType: "Kron",
          expectedOn: DAY,
        }),
      coverage: (at, institution) =>
        at.add("party.coverage", {
          client: at.file.id,
          institution,
        }),
      receipt: (at, supplier) =>
        at.call("stock.receive", {
          supplier,
          lines: [
            {
              product: at.add("catalog.product", {
                name: "Eldiven",
                group: at.group.id,
              }).id,
              quantity: 10_000,
              unitCost: 0,
            },
          ],
        }),
      price: (at, institution) =>
        at.add("services.price-list", {
          name: "Liste",
          institution,
          lines: [{ service: at.exam.id, price: 100 }],
        }),
      rule: (at, institution) =>
        at.add("services.coverage-rule", {
          institution,
          share_kind: "percent",
          rate: 5000,
        }),
    },
    goes: ["receipt"],
    dropped: {
      coverage: ["party.coverage"],
      price: ["services.price-list"],
      rule: ["services.coverage-rule"],
    },
  },
  "staff.employee": {
    columns: ["name", "title"],
    rows: () => [
      ["Ceren Demir", "Hekim"],
      ["Kaya Ak", "Hekim"],
    ],
    uses: {
      encounter: (at, staff) => at.see({ staff }),
      charge: (at, staff) => at.charge({ staff }),
      appointment: (at, staff) => at.book({ staff }),
      file: (at, primary_staff) =>
        at.add("party.client", { name: "Can Er", primary_staff }),
      plan: (at, staff) => at.plan(at.exam.id, { staff }),
      absence: (at, staff) =>
        at.call("staff.absence.add", { staff, from: DAY, to: DAY, note: "" }),
    },
    goes: ["absence"],
    dropped: {
      file: ["party.client"],
      plan: ["plans.item", "plans.plan"],
    },
  },
  "services.service": {
    columns: ["name", "sale_price"],
    rows: () => [
      ["Dolgu", "750"],
      ["Kanal", "1500"],
    ],
    uses: {
      charge: (at, product) => at.charge({ product }),
      appointment: (at, service) => at.book({ service }),
      plan: (at, service) => at.plan(service),
      encounter: (at, service) =>
        at.call("encounters.close", {
          encounter: at.see(),
          services: [{ service, quantity: 1 }],
        }),
      package: (at, service) =>
        at.add("services.package", {
          name: "Paket",
          service,
          sessions: 5,
          valid_days: 90,
          sale_price: 100,
        }),
    },
    goes: ["charge", "encounter"],
    dropped: {
      plan: ["plans.item"],
      package: ["services.package"],
    },
  },
  "catalog.product": {
    columns: ["name", "group"],
    rows: (at) => [
      ["Eldiven", String(at.group["name"])],
      ["Gazlı bez", String(at.group["name"])],
    ],
    uses: {
      receipt: (at, product) =>
        at.call("stock.receive", {
          lines: [{ product, quantity: 10_000, unitCost: 0 }],
        }),
      usage: (at, product) =>
        at.call("stock.consume", {
          client: at.file.id,
          product,
          quantity: 10_000,
        }),
      charge: (at, product) => at.charge({ product }),
      recipe: (at, product) =>
        at.add("services.service", {
          name: "Pansuman",
          sale_price: 100,
          supplies: [{ product, quantity: 10_000 }],
        }),
    },
    goes: ["receipt", "usage", "charge", "recipe"],
  },
  "forms.measure-type": {
    columns: ["name", "code", "unit"],
    rows: () => [
      ["Ayak", "AYAK", "cm"],
      ["Bilek", "BILEK", "cm"],
    ],
    uses: {
      measurement: (at, type) =>
        at.call("forms.measure.save", {
          client: at.file.id,
          on: DAY,
          items: [{ type, value: 250_000 }],
        }),
      formula: (at) =>
        at.add("forms.measure-type", {
          name: "İki ayak",
          code: "IKI",
          measure_kind: "measure",
          formula: "AYAK * 2",
        }),
    },
    dropped: { formula: ["forms.measure-type"] },
  },
  "forms.code": {
    columns: ["code", "text"],
    rows: () => [
      ["J02", "Farenjit"],
      ["G43", "Migren"],
    ],
    uses: {},
  },
};

const brought = (
  channel: string,
  { clients, columns, rows }: Imported,
  /** What the import writes itself ("Önceki borcu") stops a "Sil", never its own way back. */
  { hasDebts = false } = {}
) => {
  const at = openWith(clients ?? "people");
  const { batchId, report } = at.answer<{
    batchId: number;
    report: { rows: { id: string }[] };
  }>(`${channel}:import-commit`, {
    fileName: "liste.xlsx",
    mapping: Object.fromEntries(
      columns.flatMap((name, index) =>
        name === "opening_balance" && !hasDebts ? [] : [[name, index]]
      )
    ),
    rows: rows(at),
  });
  const [used, free] = report.rows.map(({ id }) => id) as [string, string];
  return {
    at,
    used,
    free,
    takeBack: () =>
      at.answer<{ done: number; skipped: { id: string; reason: string }[] }>(
        `${channel}:import-undo`,
        batchId
      ),
    /** Why "Sil" refuses it; null when it lets it go. */
    remove: (id: string): string | null => {
      const { version } = at.get(channel, id);
      const given = at.answer<{ ok?: boolean; message?: string }>(
        `${channel}:remove`,
        { id, version }
      );
      return given.ok === false ? (given.message as string) : null;
    },
    names: () => at.list(channel).rows.map(({ id }) => id),
  };
};

it("every record read from a file is tried", () => {
  expect(Object.keys(IMPORTED).toSorted()).toEqual(
    ALL_RECORDS.filter((record) => record.import !== false)
      .map(({ channel }) => channel)
      .toSorted()
  );
});

describe.each(Object.entries(IMPORTED))("%s", (channel, imported) => {
  it("goes back whole while nothing uses it", () => {
    const list = brought(channel, imported, { hasDebts: true });
    expect(list.takeBack()).toMatchObject({ done: 2, skipped: [] });
    expect(list.names()).not.toContain(list.used);
    expect(list.names()).not.toContain(list.free);
  });

  it.each(Object.entries(imported.uses))(
    "%s: taken back only where it can be removed",
    (use, work) => {
      const byHand = brought(channel, imported);
      work(byHand.at, byHand.used);
      const reason = byHand.remove(byHand.used);
      expect(reason === null).toBe(imported.goes?.includes(use) ?? false);

      const list = brought(channel, imported);
      work(list.at, list.used);
      const { done, skipped } = list.takeBack();
      expect({ done, skipped }).toMatchObject(
        reason === null
          ? { done: 2, skipped: [] }
          : { done: 1, skipped: [{ reason }] }
      );
      expect(list.names().includes(list.used)).toBe(reason !== null);
      expect(list.names()).not.toContain(list.free);
    }
  );

  const dropped = Object.entries(imported.dropped ?? {});
  it.runIf(dropped.length > 0)(
    "what named it and was removed since does not hold it",
    () => {
      for (const [use, records] of dropped) {
        const { at, takeBack, used } = brought(channel, imported);
        const idsOf = (record: string): string[] =>
          at.list(record, { limit: 100 }).rows.map(({ id }) => id);
        const before = new Set(records.flatMap(idsOf));
        (imported.uses[use] as Use)(at, used);
        for (const record of records)
          for (const id of idsOf(record).filter((each) => !before.has(each)))
            at.call(`${record}:remove`, {
              id,
              version: at.get(record, id).version,
            });
        expect({ use, ...takeBack() }).toMatchObject({
          use,
          done: 2,
          skipped: [],
        });
      }
    }
  );
});

it("a line left in a plan that is gone does not hold its service", () => {
  const list = brought(
    "services.service",
    IMPORTED["services.service"] as Imported
  );
  list.at.plan(list.used);
  // A removal that leaves its lines behind, as a merge from another file could.
  list.at.engine().data.db.exec("UPDATE practice_plan SET deleted_at = 1");
  expect(list.takeBack()).toMatchObject({ done: 2, skipped: [] });
});

it("a removed group comes back only with everyone in it", () => {
  const { at, takeBack, used } = brought(
    "party.client",
    IMPORTED["party.client"] as Imported
  );
  const group = at.add("party.group", {
    name: "Çift",
    group_kind: "couple",
    members: [used, at.file.id],
  });
  const gone = { id: group.id, version: group.version + 1 };
  at.call("party.group:remove", { id: group.id, version: group.version });
  at.call("party.group:restore", gone);
  at.call("party.group:remove", { id: group.id, version: gone.version + 1 });
  takeBack();
  expect(
    at.answer("party.group:restore", {
      id: group.id,
      version: gone.version + 2,
    })
  ).toMatchObject({
    ok: false,
    message: "“Ayşe Demir” silinmiş; önce onun dosyasını geri getirin.",
  });
});

it("a file where they are gone already opens under their names", () => {
  const { at, used } = brought(
    "staff.employee",
    IMPORTED["staff.employee"] as Imported
  );
  const filling = at.add("services.service", {
    name: "Dolgu",
    sale_price: 75_000,
  });
  const encounter = at.see({ staff: used });
  const file = at.add("party.client", { name: "Can Er", primary_staff: used });
  const charge = at.charge({ staff: used, product: filling.id });
  at.plan(filling.id, { staff: used });
  const [plan] = at.list("plans.plan").rows as [Row];
  // As 1.2.10 left them.
  const { db } = at.engine().data;
  db.prepare("UPDATE employee_staff SET deleted_at = 1 WHERE id = ?").run(used);
  db.prepare("UPDATE product_product SET deleted_at = 1 WHERE id = ?").run(
    filling.id
  );
  expect(at.call("encounters.get", { encounter })).toMatchObject({
    staffName: "Ceren Demir",
  });
  expect(at.list("encounters.encounter").rows).toMatchObject([
    { staff_name: "Ceren Demir" },
  ]);
  expect(at.get("party.client", file.id)).toMatchObject({
    primary_staff: used,
  });
  expect(at.list("plans.plan").rows).toMatchObject([
    { staff_name: "Ceren Demir" },
  ]);
  expect(at.list("plans.item").rows).toMatchObject([{ service_name: "Dolgu" }]);
  const gone = "“Dolgu” silinmiş; önce Silinenler'den geri getirin.";
  // Work is not written from a card that is gone: it says which one to bring back.
  expect(
    at.answer("billing.charge.add", {
      client: at.file.id,
      product: filling.id,
      price: 100,
    })
  ).toMatchObject({ ok: false, message: gone });
  expect(
    at.answer("quotes.fromPlan", { plan: plan.id, validUntil: DAY })
  ).toMatchObject({
    ok: false,
    message: gone,
  });
  expect(
    at.answer("billing.invoice.draft", {
      account: at.call<{ accountId: string }>("party.open", {
        client: at.file.id,
      }).accountId,
      charges: [charge],
    })
  ).toMatchObject({ ok: false, message: gone });
});

/** Read whole at no cost: none grows with the files. */
const SMALL = [
  // Its last line alone.
  "data_journal",
  // The ties between people, of domain-party.
  "party_contact_link",
  "practice_coverage_rule",
  "practice_encounter_addendum",
  "practice_measure_type",
  "practice_waitlist",
  "scheduling_resource",
  "stock_warehouse",
  // A group's own ancestors.
  "up",
];
/** A search by these alone goes through every row of the kind, as a scan does. */
const isByKind = (by: string): boolean =>
  by
    .split(" AND ")
    .every((each) => /^(?:\w+_)?(?:kind|state|status|type)=\?$/u.test(each));

it("finds what names a record by an index, however many files there are", () => {
  const asked = new Set<string>();
  const scanned = new Set<string>();
  for (const [channel, imported] of Object.entries(IMPORTED)) {
    const list = brought(channel, imported, { hasDebts: true });
    const spies = (["all", "get"] as const).map((name) => {
      const real = StatementSync.prototype[name] as (
        ...params: unknown[]
      ) => never;
      return vi
        .spyOn(StatementSync.prototype, name)
        .mockImplementation(function (this: StatementSync, ...params) {
          asked.add(this.sourceSQL);
          return real.apply(this, params);
        });
    });
    // Nothing names them: every question is asked to its end.
    list.takeBack();
    for (const spy of spies) spy.mockRestore();
    const { db } = list.at.engine().data;
    for (const sql of asked) {
      const plan = db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as {
        detail: string;
      }[];
      // A plan says a table by the name the query gives it.
      const names = new Map(
        [
          ...sql.matchAll(/(?:FROM|JOIN)\s+(\w+)(?:\s+(?:AS\s+)?(\w+))?/gu),
        ].flatMap(([, table, alias]) => [
          [alias, table],
          [table, table],
        ])
      );
      for (const { detail } of plan) {
        const [, how, name, by = ""] =
          /^(SCAN|SEARCH) (\w+)(?!.*VIRTUAL TABLE)(?:.*\((.*)\))?/u.exec(
            detail
          ) ?? [];
        const table = names.get(name);
        if (table !== undefined && (how === "SCAN" || isByKind(by)))
          scanned.add(table);
      }
    }
  }
  expect(asked.size).toBeGreaterThan(50);
  expect([...scanned].toSorted()).toEqual(SMALL);
});
