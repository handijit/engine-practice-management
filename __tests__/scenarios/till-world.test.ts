// The money's, the stock's and the rights' promises (engine document section 3.4) after every step
// of random worlds: visits, the desk, plans, packages, goods, laboratory work, collections, papers
// and day ends, in any order.
import { checkWorlds, runWorld } from "@handijitcom/engine-kit/testing";
import type { Invariant, WorldStep } from "@handijitcom/engine-kit/testing";
import { createTestWorld } from "@handijitcom/engine-practice-management/testing";
import type { TestWorld } from "@handijitcom/engine-practice-management/testing";
import type { PracticeWorld } from "@handijitcom/engine-practice-management/sqlite";
import { expect, it } from "vitest";

/** How many worlds are run; `WORLDS=200` before a release. */
const WORLDS = Number(process.env["WORLDS"] ?? 12);

const DAY = 86_400_000;
const PIECE = 10_000;
type Given = { readonly id: string; readonly version: number };
type World = TestWorld & {
  readonly clients: readonly string[];
  readonly payers: readonly string[];
  readonly staff: readonly string[];
  readonly services: readonly string[];
  readonly products: readonly string[];
  readonly plain: string;
  readonly packageId: string;
  readonly policies: readonly string[];
  readonly insurance: string;
  readonly laboratory: string;
  readonly depot: string;
  readonly expense: string;
  readonly nextDay: () => void;
  readonly today: (after?: number) => string;
};

const setup = (): World => {
  let engine: PracticeWorld | undefined;
  let at = Date.parse("2026-12-01T09:00:00Z");
  const opened = createTestWorld({
    now: () => at,
    sector: {
      operations: (inside) => {
        engine = inside;
        return {};
      },
    },
  });
  const save = (channel: string, values: object): string =>
    opened.call<Given>(`${channel}:save`, values).id;
  const group = (name: string): string | undefined =>
    opened
      .call<{ rows: { id: string; name: string }[] }>("catalog.group:list", {})
      .rows.find((row) => row.name === name)?.id;
  const plain = save("catalog.product", {
    name: "Eldiven",
    group: group("Sarf malzemesi"),
    vat_rate: 2000,
    purchase_price: 24_000,
  });
  const vaccine = save("catalog.product", {
    name: "Aşı",
    group: group("Aşı"),
    track_lots: true,
    vat_rate: 1000,
    sale_price: 6_000_000,
    purchase_price: 2_400_000,
  });
  const service = (name: string, lira: number, more: object = {}): string =>
    save("services.service", {
      name,
      sale_price: Math.round(lira * 10_000),
      vat_rate: 1000,
      duration: 30,
      ...more,
    });
  const services = [
    service("Muayene", 1_234.56, {
      supplies: [{ product: plain, quantity: 2 * PIECE }],
    }),
    service("Kontrol", 333.33),
  ];
  const insurance = save("party.institution", {
    name: "Güven Sigorta",
    kind: "insurance",
  });
  save("services.coverage-rule", {
    institution: insurance,
    share_kind: "percent",
    rate: 6_667,
  });
  const staff = ["Dr. Ece", "Dr. Ali"].map((name) =>
    save("staff.employee", { name })
  );
  const clients = ["Ayşe Demir", "Bora Can"].map((name, index) =>
    save("party.client", { name, phone: `0532 100 00 0${String(index)}` })
  );
  return {
    ...opened,
    // The open file's own connection: a second one for every read would be most of the time.
    read: (sql, ...params) =>
      (engine as PracticeWorld).data.db.prepare(sql).all(...params) as never,
    clients,
    payers: clients.map(
      (client) =>
        opened.call<{ accountId: string }>("party.open", { client }).accountId
    ),
    staff,
    services,
    products: [plain, vaccine],
    plain,
    packageId: save("services.package", {
      name: "3 seans",
      service: services[1],
      sessions: 3,
      sale_price: 9_000_000,
      vat_rate: 1000,
    }),
    policies: clients.map((client) =>
      save("party.coverage", { client, institution: insurance })
    ),
    insurance,
    laboratory: save("party.institution", {
      name: "Ege Laboratuvar",
      kind: "laboratory",
    }),
    depot: save("party.institution", { name: "Ege Ecza", kind: "supplier" }),
    expense: save("billing.expense-kind", { name: "Kırtasiye" }),
    nextDay: () => {
      at += DAY;
    },
    today: (after = 0) => new Date(at + after * DAY).toISOString().slice(0, 10),
  };
};

/** What succeeded at least once: a world that only refuses proves nothing. */
const done = new Set<string>();

const exec = (world: World, { draws, op }: WorldStep): unknown => {
  let at = 0;
  const draw = (below: number): number =>
    Math.floor((draws[at++ % draws.length] as number) * below);
  const one = <T>(items: readonly T[]): T | undefined =>
    items[draw(Math.max(items.length, 1))];
  const row = (sql: string): Given | undefined => one(world.read<Given>(sql));
  const ask = <T = { id: string }>(
    channel: string,
    input: unknown
  ): T | null => {
    const answer = world.answer<{
      ok: boolean;
      row?: T;
      value?: T;
      code?: string;
      message?: string;
    }>(channel, input);
    if (answer.ok) {
      done.add(channel);
      return answer.value ?? answer.row ?? null;
    }
    return null;
  };
  const reason = "deneme";
  const who = draw(2);
  const client = world.clients[who];
  switch (op) {
    case "visit": {
      const opened = ask<{ ids: string[] }>("encounters.open", {
        client,
        staff: one(world.staff),
        kind: "Muayene",
      });
      return opened;
    }
    case "close": {
      const found = row(
        "SELECT id, version FROM practice_encounter WHERE status = 'open' AND deleted_at IS NULL ORDER BY id"
      );
      return (
        found &&
        ask("encounters.close", {
          encounter: found.id,
          services: world.services.flatMap((service) =>
            draw(3) === 0 ? [] : [{ service, quantity: 1 + draw(3) }]
          ),
        })
      );
    }
    case "reopen": {
      const found = row(
        "SELECT id, version FROM practice_encounter WHERE status = 'closed' AND deleted_at IS NULL ORDER BY id"
      );
      return found && ask("encounters.reopen", { encounter: found.id, reason });
    }
    case "admit":
      return ask("reception.admit", {
        client,
        staff: one(world.staff),
        services: [{ service: one(world.services) }],
        coverage: draw(2) === 0 ? null : world.policies[who],
      });
    case "desk": {
      const found = row(
        "SELECT id, version FROM practice_reception WHERE status IN ('waiting','in_room') AND deleted_at IS NULL ORDER BY id"
      );
      const step = draw(3);
      return (
        found &&
        (step === 0
          ? ask("reception.call", { visit: found.id })
          : step === 1
            ? ask("reception.finish", { visit: found.id })
            : ask("reception.left", { visit: found.id, reason }))
      );
    }
    case "plan": {
      const plan = ask("plans.plan:save", {
        client,
        title: "Tedavi",
        plan_kind: "treatment",
        staff: one(world.staff),
      });
      if (plan === null) return null;
      const items = [0, 1].map((index) =>
        ask("plans.item:save", {
          plan: plan.id,
          service: world.services[index],
          quantity: 1 + draw(2),
        })
      );
      ask("plans.present", { plan: plan.id });
      return ask("plans.decide", {
        plan: plan.id,
        items: items.map((item) => ({ item: item?.id, decision: "accepted" })),
      });
    }
    case "item": {
      const back = draw(4) === 0;
      const found = row(
        `SELECT id, version FROM practice_plan_item WHERE status IN (${back ? "'done'" : "'accepted','in_progress'"}) AND deleted_at IS NULL ORDER BY id`
      );
      return (
        found &&
        ask(back ? "plans.item.retreat" : "plans.item.advance", {
          item: found.id,
        })
      );
    }
    case "instalments": {
      const items = world
        .read<Given>(
          `SELECT i.id FROM practice_plan_item i JOIN practice_plan p ON p.id = i.plan_id
           WHERE i.status = 'accepted' AND i.deleted_at IS NULL AND p.client_id = '${String(client)}' ORDER BY i.id`
        )
        .map(({ id }) => id);
      const charges = world
        .read<Given>(
          `SELECT id FROM practice_charge WHERE status = 'live' AND client_id = '${String(client)}' ORDER BY id`
        )
        .map(({ id }) => id);
      const down = draw(3) === 0 ? 0 : 1 + draw(20_000);
      return ask("billing.plan.create", {
        client,
        charges: charges.slice(0, draw(3)),
        planItems: items.slice(0, draw(3)),
        downPayment: down,
        method: down === 0 ? null : "cash",
        count: 1 + draw(5),
        firstDue: world.today(1 + draw(20)),
      });
    }
    case "cancel-instalments": {
      const found = row(
        "SELECT id, version FROM billingschedule_plan WHERE status = 'active' ORDER BY id"
      );
      return found && ask("billing.plan.cancel", { plan: found.id, reason });
    }
    case "package":
      return ask("plans.package.sell", { client, package: world.packageId });
    case "receive":
      return ask("stock.receive", {
        supplier: draw(3) === 0 ? null : world.depot,
        lines: [
          {
            product: world.plain,
            quantity: (1 + draw(20)) * PIECE,
            unitPrice: 1 + draw(90_000),
          },
          {
            product: world.products[1],
            quantity: (1 + draw(4)) * PIECE,
            unitPrice: 1 + draw(9_000_000),
            lot: `L${String(draw(3))}`,
            expiresOn: "2027-12-31",
          },
        ],
      });
    case "return-goods": {
      const found = row(
        "SELECT id, version FROM practice_goods_receipt WHERE status = 'live' ORDER BY id"
      );
      return (
        found && ask("stock.receive.reverse", { receipt: found.id, reason })
      );
    }
    case "use":
      return ask("stock.consume", {
        client,
        product: one(world.products),
        quantity: 5_000 * (1 + draw(6)),
        price: draw(3) === 0 ? null : 1 + draw(90_000),
      });
    case "unuse": {
      const found = row(
        "SELECT id, version FROM practice_usage WHERE status = 'live' ORDER BY id"
      );
      return found && ask("stock.consume.reverse", { usage: found.id, reason });
    }
    case "count":
      return ask("stock.count", {
        lines: [{ product: world.plain, counted: draw(40) * PIECE }],
      });
    case "send":
      return ask("labwork.send", {
        client,
        laboratory: world.laboratory,
        workType: "Kron",
        expectedOn: world.today(3),
      });
    case "work": {
      const found = row(
        "SELECT id, version FROM practice_lab_order WHERE status IN ('sent','returned','rework') ORDER BY id"
      );
      const step = draw(4);
      return (
        found &&
        (step < 2
          ? ask("labwork.return", { order: found.id, cost: draw(90_000) })
          : step === 2
            ? ask("labwork.rework", {
                order: found.id,
                expectedOn: world.today(5),
                reason,
              })
            : ask("labwork.cancel", { order: found.id, reason }))
      );
    }
    case "owe":
      return ask("billing.charge.add", {
        client,
        product: one(world.services),
        quantity: 1 + draw(3),
        discount: draw(2) === 0 ? 0 : draw(10_000),
        institution: draw(2) === 0 ? null : world.insurance,
        staff: one(world.staff),
      });
    case "cancel-charge": {
      const found = row(
        "SELECT id, version FROM practice_charge WHERE status = 'live' ORDER BY id"
      );
      return (
        found && ask("billing.charge.cancel", { charge: found.id, reason })
      );
    }
    case "collect":
      return ask("billing.collect", {
        account: draw(4) === 0 ? world.insurance : world.payers[who],
        amount: 1 + draw(90_000),
        method: one(["cash", "card", "wire_transfer"]),
      });
    case "uncollect": {
      const found = row(
        "SELECT id, version FROM treasury_movement WHERE kind IN ('collection','down_payment') AND reversal_of IS NULL ORDER BY id"
      );
      return (
        found && ask("billing.collect.reverse", { payment: found.id, reason })
      );
    }
    case "refund": {
      const found = row(
        "SELECT id, version FROM treasury_movement WHERE kind IN ('collection','down_payment') AND reversal_of IS NULL ORDER BY id"
      );
      return (
        found &&
        ask("billing.refund", {
          payment: found.id,
          amount: 1 + draw(20_000),
          method: one(["cash", "wire_transfer"]),
          reason,
        })
      );
    }
    case "deposit":
      return ask("billing.deposit.take", {
        client,
        amount: 1 + draw(50_000),
        method: "card",
      });
    case "spend":
      return ask("treasury.expense", {
        amount: 1 + draw(5_000),
        method: one(["cash", "wire_transfer"]),
        kind: world.expense,
      });
    case "pay":
      return ask("treasury.pay", {
        account: draw(2) === 0 ? world.laboratory : world.depot,
        amount: 1 + draw(50_000),
        method: one(["cash", "wire_transfer"]),
      });
    case "transfer":
      return ask("treasury.transfer", {
        from: one(["cash", "wire_transfer"]),
        amount: 1 + draw(20_000),
      });
    case "invoice": {
      const account = draw(2) === 0 ? world.insurance : world.payers[who];
      const waiting = ask<{ rows?: { charge: string }[] }>(
        "billing.invoice.waiting",
        { account }
      );
      const rows = (
        Array.isArray(waiting) ? waiting : (waiting?.rows ?? [])
      ) as { charge?: string; id?: string }[];
      const draft = ask("billing.invoice.draft", {
        account,
        charges: rows
          .slice(0, 1 + draw(3))
          .map(({ charge, id }) => charge ?? id),
      });
      const found =
        draft &&
        row(
          `SELECT id, version FROM commercialdocument_document WHERE id = '${draft.id}'`
        );
      return (
        found &&
        ask("billing.invoice.issue", {
          invoice: found.id,
          id: found.id,
          version: found.version,
        })
      );
    }
    case "end": {
      const read = ask<{
        tills: { summary: { expected: number; session: Given } }[];
      }>("treasury.session.read", {});
      ask("treasury.session.close", {
        counts: (read?.tills ?? []).map(({ summary }) => ({
          sessionId: summary.session.id,
          counted: summary.expected,
        })),
      });
      world.nextDay();
      return "ok";
    }
    default:
      world.nextDay();
      return "ok";
  }
};

const promise = (name: string, sql: string): Invariant<World> => ({
  name,
  check: (world) => {
    const rows = world.read(sql);
    return rows.length === 0 ? null : JSON.stringify(rows.slice(0, 3));
  },
});
const LEDGER = (type: string, id: string): string =>
  `COALESCE((SELECT SUM(CASE m.side WHEN 'debit' THEN m.amount ELSE -m.amount END)
     FROM party_movement m WHERE m.source_type = '${type}' AND m.source_id = ${id}), 0)`;

const invariants: readonly Invariant<World>[] = [
  promise(
    "an account of money holds the sum of its movements, and the till never goes under zero",
    `SELECT b.account_id, b.balance, a.kind FROM treasury_balance b
      JOIN treasury_account a ON a.id = b.account_id WHERE b.balance <>
      COALESCE((SELECT SUM(m.amount) FROM treasury_movement m WHERE m.account_id = b.account_id), 0)
      OR (a.kind = 'cash' AND b.balance < 0)`
  ),
  promise(
    "a party's balance is the sum of its ledger",
    `SELECT b.account_id FROM party_balance b WHERE b.debit - b.credit <>
      COALESCE((SELECT SUM(CASE m.side WHEN 'debit' THEN m.amount_base ELSE -m.amount_base END)
        FROM party_movement m WHERE m.account_id = b.account_id), 0)`
  ),
  promise(
    "a charge is owed once: its price less what its instalments took over, nothing when cancelled",
    `SELECT c.id, c.status, c.total, c.planned_share, ${LEDGER("practice.charge", "c.id")} AS owed
      FROM practice_charge c WHERE owed <>
      CASE c.status WHEN 'live' THEN c.total - c.planned_share ELSE 0 END`
  ),
  promise(
    "the instalments of a plan are what its charges handed over",
    `SELECT p.id, p.status,
        COALESCE((SELECT SUM(i.amount) FROM billingschedule_installment i
          WHERE i.plan_id = p.id AND i.deleted_at IS NULL AND i.status <> 'cancelled'), 0) AS parts,
        COALESCE((SELECT SUM(c.planned_share) FROM practice_charge c
          WHERE c.plan_id = p.id AND c.status = 'live'), 0) AS shares
      FROM billingschedule_plan p WHERE p.status = 'active' AND parts <> shares`
  ),
  promise(
    "work taken back or never finished is not owed",
    `SELECT c.id, e.status FROM practice_charge c JOIN practice_encounter e ON e.id = c.source_id
      WHERE c.source_type = 'practice.encounter' AND c.status = 'live' AND e.status <> 'closed'
     UNION ALL SELECT c.id, r.status FROM practice_charge c JOIN practice_reception r ON r.id = c.source_id
      WHERE c.source_type = 'practice.reception' AND c.status = 'live' AND r.status = 'left'
     UNION ALL SELECT c.id, u.status FROM practice_charge c JOIN practice_usage u ON u.id = c.source_id
      WHERE c.source_type = 'practice.usage' AND c.status = 'live' AND u.status <> 'live'`
  ),
  promise(
    "the stock is the sum of its movements, and no lot goes under zero",
    `SELECT v.id FROM product_variant v WHERE
      COALESCE((SELECT SUM(direction * quantity) FROM stock_movement m WHERE m.variant_id = v.id), 0)
      <> COALESCE((SELECT SUM(quantity) FROM stock_summary s WHERE s.variant_id = v.id), 0)
     UNION ALL SELECT lot_key FROM stock_balance WHERE lot_key <> '' AND quantity < 0`
  ),
  promise(
    "a use took from the stock what it says, and nothing once it is taken back",
    `SELECT u.id, u.status, u.quantity, COALESCE((SELECT SUM(m.direction * m.quantity) FROM stock_movement m
        WHERE m.source_type = 'practice.usage' AND m.source_id = u.id), 0) AS moved
      FROM practice_usage u WHERE moved <> CASE u.status WHEN 'live' THEN -u.quantity ELSE 0 END`
  ),
  promise(
    "the laboratory and the supplier are owed what came back and what came in",
    `SELECT o.id, o.status, o.cost, ${LEDGER("practice.lab_order", "o.id")} AS owed
      FROM practice_lab_order o WHERE owed <> CASE WHEN o.status IN ('returned', 'rework') THEN -o.cost ELSE 0 END
     UNION ALL SELECT g.id, g.status, g.total, ${LEDGER("practice.goods", "g.id")} AS owed
      FROM practice_goods_receipt g WHERE owed <>
        CASE WHEN g.status = 'live' AND g.supplier_account_id IS NOT NULL THEN -g.total ELSE 0 END`
  ),
  promise(
    "no more sessions are used than were given",
    `SELECT package_id, SUM(units) AS remaining FROM entitlement_movement
      GROUP BY package_id HAVING remaining < 0`
  ),
];

const OPS = [
  "visit",
  "visit",
  "close",
  "close",
  "close",
  "reopen",
  "admit",
  "desk",
  "plan",
  "item",
  "item",
  "instalments",
  "cancel-instalments",
  "package",
  "receive",
  "return-goods",
  "use",
  "unuse",
  "count",
  "send",
  "work",
  "work",
  "owe",
  "owe",
  "cancel-charge",
  "collect",
  "collect",
  "collect",
  "uncollect",
  "refund",
  "deposit",
  "spend",
  "pay",
  "transfer",
  "invoice",
  "end",
  "day",
] as const;

it(
  "keeps the money's promises in random worlds",
  { timeout: 20_000 * WORLDS },
  () => {
    const seeds = Array.from({ length: WORLDS }, (_, index) => index + 1);
    expect(
      checkWorlds({
        seeds,
        length: 60,
        ops: OPS,
        run: (steps, log) =>
          runWorld<World>({
            steps,
            setup,
            exec,
            invariants,
            teardown: (world) => world.close(),
            ...(log === undefined ? {} : { log }),
          }),
      })
    ).toEqual([]);
    // Another count of worlds is asked for by hand; it meets other writes.
    if (process.env["WORLDS"] !== undefined) return;
    // Every kind of write went through at least once.
    expect([...done].sort()).toMatchInlineSnapshot(`
    [
      "billing.charge.add",
      "billing.charge.cancel",
      "billing.collect",
      "billing.collect.reverse",
      "billing.deposit.take",
      "billing.invoice.draft",
      "billing.invoice.issue",
      "billing.invoice.waiting",
      "billing.plan.create",
      "billing.refund",
      "encounters.close",
      "encounters.open",
      "encounters.reopen",
      "labwork.cancel",
      "labwork.return",
      "labwork.rework",
      "labwork.send",
      "plans.decide",
      "plans.item.advance",
      "plans.item.retreat",
      "plans.item:save",
      "plans.package.sell",
      "plans.plan:save",
      "plans.present",
      "reception.admit",
      "reception.call",
      "reception.finish",
      "reception.left",
      "stock.consume",
      "stock.consume.reverse",
      "stock.count",
      "stock.receive",
      "stock.receive.reverse",
      "treasury.expense",
      "treasury.pay",
      "treasury.session.close",
      "treasury.session.read",
      "treasury.transfer",
    ]
  `);
  }
);
