import { checkWorlds, runWorld } from "@handijitcom/engine-kit/testing";
import type { Invariant, WorldStep } from "@handijitcom/engine-kit/testing";
import { createTestWorld } from "@handijitcom/engine-practice-management/testing";
import type { TestWorld } from "@handijitcom/engine-practice-management/testing";
import type { PracticeWorld } from "@handijitcom/engine-practice-management/sqlite";
import { describe, expect, it } from "vitest";

/** How many worlds are run; `WORLDS=200` before a release. */
const WORLDS = Number(process.env["WORLDS"] ?? 12);

type Row = { readonly id: string; readonly version: number } & Record<
  string,
  unknown
>;
type World = {
  readonly host: TestWorld;
  /** The engine as it is open now: a restart opens another. */
  readonly engine: () => PracticeWorld;
  readonly clock: { now: number };
  readonly services: readonly string[];
  readonly institutions: readonly Row[];
  readonly staff: readonly string[];
  readonly topic: string;
  readonly types: readonly string[];
  /** Whose consent was withdrawn last: it stands again only by a decision of their own. */
  readonly withdrawn: Set<string>;
};

const DAY_MS = 86_400_000;
const NAMES = ["Ali Can", "Ece Kaya", "Can Ak", "Oya Tan"];

const setup = (): World => {
  const clock = { now: Date.parse("2026-11-02T09:00:00Z") };
  let engine: PracticeWorld | undefined;
  const host = createTestWorld({
    now: () => clock.now,
    sector: {
      operations: (opened) => {
        engine = opened;
        return {};
      },
    },
  });
  const save = (channel: string, values: object): Row =>
    host.call<Row>(`${channel}:save`, values);
  const services = [1_234.56, 999.99, 40_000].map((lira, index) =>
    save("services.service", {
      name: `Hizmet ${String(index)}`,
      sale_price: Math.round(lira * 10_000),
      vat_rate: 1000,
    })
  );
  return {
    host,
    engine: () => engine as PracticeWorld,
    clock,
    services: services.map(({ id }) => id),
    institutions: ["Anadolu Sigorta", "Güven Sigorta"].map((name) =>
      save("party.institution", { name, kind: "insurance" })
    ),
    staff: ["Dr. Ece", "Dr. Ali"].map(
      (name) => save("staff.employee", { name }).id
    ),
    topic: save("consent.notice", {
      code: "foto",
      title: "Fotoğraf",
      notice_kind: "consent",
      text: "Fotoğrafım çekilebilir.",
    }).id,
    types: [
      save("forms.measure-type", { name: "Kilo", code: "kilo" }).id,
      save("forms.measure-type", { name: "Boy", code: "boy" }).id,
      save("forms.measure-type", {
        name: "Oran",
        code: "oran",
        formula: "kilo / boy",
      }).id,
    ],
    withdrawn: new Set(),
  };
};

const pick = <T>(rows: readonly T[], draw: number): T | undefined =>
  rows[Math.floor(draw * rows.length)];
const all = <R>({ host }: World, sql: string): R[] => host.read<R>(sql);
/** What succeeded at least once: a world that only refuses proves nothing. */
const done = new Set<string>();
/** Asks for an operation; a refusal is an answer, a fault breaks the world. */
const ask = ({ host }: World, channel: string, input: unknown): unknown => {
  const answer = host.answer<{ ok: boolean; code?: string }>(channel, input);
  if (answer.ok) done.add(channel);
  return answer.ok ? "ok" : answer.code;
};
const people = (world: World): Row[] =>
  world.host.call<{ rows: Row[] }>("party.client:list", {}).rows;

const STEPS: Readonly<
  Record<string, (world: World, draws: readonly number[]) => unknown>
> = {
  client: (world, [name = 0, debt = 0, staff = 0]) =>
    ask(world, "party.client:save", {
      name: pick(NAMES, name),
      phone: `0532 100 00 ${String(10 + Math.floor(name * 80))}`,
      opening_balance: debt < 0.5 ? 0 : Math.floor(debt * 90_000),
      primary_staff: pick(world.staff, staff),
    }),
  relative: (world, [who = 0, name = 0, pays = 0]) => {
    const client = pick(people(world), who);
    return (
      client &&
      ask(world, "party.relation:save", {
        client: client.id,
        name: `Yakın ${String(Math.floor(name * 5))}`,
        relation_kind: "relative",
        is_payer: pays < 0.4,
        is_primary: pays < 0.6,
      })
    );
  },
  debt: (world, [who = 0, amount = 0, side = 0]) => {
    const [account] = [
      pick(
        all<{ id: string }>(
          world,
          "SELECT id FROM party_account WHERE deleted_at IS NULL ORDER BY id"
        ),
        who
      ),
    ];
    const { ledger } = world.engine().services.party;
    ledger.post({
      accountId: account?.id,
      date: new Date(world.clock.now).toISOString().slice(0, 10),
      kind: side < 0.5 ? "charge" : "collection",
      side: side < 0.5 ? "debit" : "credit",
      amount: 1 + Math.floor(amount * 50_000),
      currency: "TRY",
    } as never);
    return "ok";
  },
  coverage: (world, [who = 0, which = 0]) =>
    ask(world, "party.coverage:save", {
      client: pick(people(world), who)?.id,
      institution: pick(world.institutions, which)?.id,
    }),
  rule: (world, [which = 0, what = 0, kind = 0, value = 0]) =>
    ask(world, "services.coverage-rule:save", {
      institution: pick(world.institutions, which)?.id,
      ...(what < 0.7 ? { service: pick(world.services, what / 0.7) } : {}),
      ...(kind < 0.5
        ? { share_kind: "percent", rate: Math.floor(value * 10_001) }
        : kind < 0.8
          ? { share_kind: "fixed", amount: Math.floor(value * 300_000) }
          : { share_kind: "excluded" }),
    }),
  priceList: (world, [which = 0, what = 0, price = 0]) =>
    ask(world, "services.price-list:save", {
      name: `Liste ${String(Math.floor(price * 100))}`,
      institution: pick(world.institutions, which)?.id,
      lines: [
        {
          service: pick(world.services, what),
          price: Math.floor(price * 9_000_000),
        },
      ],
    }),
  measure: (world, [who = 0, which = 0, value = 0, back = 0]) =>
    ask(world, "forms.measure.save", {
      client: pick(people(world), who)?.id,
      on: new Date(world.clock.now - Math.floor(back * 5) * DAY_MS)
        .toISOString()
        .slice(0, 10),
      items: [
        {
          type: world.types[which < 0.5 ? 0 : 1],
          value: Math.floor(value * 2_000_000),
        },
      ],
    }),
  unmeasure: (world, [which = 0]) => {
    const row = pick(
      all<Row>(
        world,
        `SELECT m.id, m.version FROM practice_measurement m
         JOIN practice_measure_type t ON t.id = m.measure_type_id AND t.formula = ''
         WHERE m.deleted_at IS NULL ORDER BY m.id`
      ),
      which
    );
    return (
      row &&
      ask(world, "forms.measure.remove", { id: row.id, version: row.version })
    );
  },
  consent: (world, [who = 0, given = 0]) => {
    const client = pick(people(world), who);
    if (client === undefined) return undefined;
    const answer = ask(world, "consent.record:save", {
      client: client.id,
      notice: world.topic,
      decision: given < 0.7 ? "given" : "refused",
      given_channel: "verbal",
    });
    if (answer === "ok")
      if (given < 0.7) world.withdrawn.delete(client.id);
      else world.withdrawn.add(client.id);
    return answer;
  },
  merge: (world, [first = 0, second = 0]) => {
    const [keep, merge] = [
      pick(people(world), first),
      pick(people(world), second),
    ];
    if (keep === undefined || merge === undefined) return undefined;
    const answer = ask(world, "party.duplicates.merge", {
      keep: keep.id,
      merge: merge.id,
      version: merge.version,
    });
    // Whichever of the two had taken it back, nobody gave it for the one file since.
    if (answer === "ok" && world.withdrawn.delete(merge.id))
      world.withdrawn.add(keep.id);
    return answer;
  },
  remove: (world, [who = 0]) => {
    const client = pick(people(world), who);
    return (
      client &&
      ask(world, "party.client:remove", {
        id: client.id,
        version: client.version,
      })
    );
  },
  restart: (world) => {
    world.host.restart();
    return "ok";
  },
  day: (world) => {
    world.clock.now += DAY_MS;
    return "ok";
  },
};

const none = (rows: readonly unknown[]): string | null =>
  rows.length === 0 ? null : JSON.stringify(rows.slice(0, 3));

const INVARIANTS: readonly Invariant<World>[] = [
  {
    name: "the ledger is the balance",
    check: (world) =>
      none(
        all(
          world,
          `SELECT a.id, COALESCE(b.debit, 0) AS debit, COALESCE(m.debit, 0) AS posted
           FROM party_account a
           LEFT JOIN party_balance b ON b.account_id = a.id
           LEFT JOIN (SELECT account_id,
               SUM(CASE side WHEN 'debit' THEN amount_base ELSE 0 END) AS debit,
               SUM(CASE side WHEN 'credit' THEN amount_base ELSE 0 END) AS credit
             FROM party_movement GROUP BY account_id) m ON m.account_id = a.id
           WHERE COALESCE(b.debit, 0) - COALESCE(b.credit, 0)
             <> COALESCE(m.debit, 0) - COALESCE(m.credit, 0)`
        )
      ),
  },
  {
    name: "the two shares are the price",
    check: (world) => {
      for (const service of world.services)
        for (const institution of world.institutions) {
          const found = world.host.call<{
            price: number;
            institutionShare: number;
            clientShare: number;
          }>("services.price.resolve", {
            service,
            institution: institution["account_id"] ?? institution.id,
            date: "2026-11-05",
          });
          if (
            found.institutionShare + found.clientShare !== found.price ||
            found.institutionShare < 0 ||
            found.clientShare < 0
          )
            return JSON.stringify(found);
        }
      return null;
    },
  },
  {
    name: "a computed value is what its parts say",
    check: (world) =>
      none(
        all(
          world,
          `SELECT c.client_id, c.measured_on, c.value FROM practice_measurement c
           JOIN practice_measure_type t ON t.id = c.measure_type_id AND t.code = 'oran'
           WHERE c.deleted_at IS NULL AND NOT EXISTS (
             SELECT 1 FROM practice_measurement p
             JOIN practice_measure_type q ON q.id = p.measure_type_id AND q.formula = ''
             WHERE p.client_id = c.client_id AND p.measured_on = c.measured_on
               AND p.deleted_at IS NULL)`
        )
      ),
  },
  {
    name: "a file has its own number, card and paying account",
    check: (world) =>
      none(
        all(
          world,
          `SELECT f.id FROM practice_client f
           LEFT JOIN party_contact c ON c.id = f.contact_id AND c.deleted_at IS NULL
           LEFT JOIN party_account a ON a.id = f.account_id AND a.deleted_at IS NULL
           WHERE f.deleted_at IS NULL AND (c.id IS NULL OR a.id IS NULL OR
             f.file_no IN (SELECT o.file_no FROM practice_client o
               WHERE o.deleted_at IS NULL GROUP BY o.file_no HAVING COUNT(*) > 1))`
        )
      ),
  },
  {
    name: "one relative pays and one is called first",
    check: (world) =>
      none(
        all(
          world,
          `SELECT contact_id FROM party_contact_link WHERE deleted_at IS NULL
           GROUP BY contact_id HAVING SUM(is_payer) > 1 OR SUM(is_primary) > 1`
        )
      ),
  },
  {
    name: "a consent taken back does not come back by itself",
    check: (world) =>
      none(
        people(world)
          .filter(({ id }) => world.withdrawn.has(id))
          .filter(({ id }) =>
            world.host
              .call<{ rows: Row[] }>("consent.record:list", {
                filters: { client: [id] },
              })
              .rows.some((row) => row["is_standing"] === true)
          )
          .map(({ id }) => id)
      ),
  },
];

const run = (
  steps: readonly WorldStep[],
  log?: (line: string) => void
): ReturnType<typeof runWorld> =>
  runWorld({
    steps,
    setup,
    exec: (world, { op, draws }) => STEPS[op]?.(world, draws),
    invariants: INVARIANTS,
    teardown: ({ host }) => host.close(),
    ...(log === undefined ? {} : { log }),
  });

describe("random worlds (section 3.4)", () => {
  it(
    "keep every promise after every step",
    { timeout: 20_000 * WORLDS },
    () => {
      expect(
        checkWorlds({
          seeds: Array.from({ length: WORLDS }, (_, index) => index + 1),
          length: 60,
          ops: Object.keys(STEPS)
            .filter((name) => name !== "restart")
            .concat(["client", "client", "restart"]),
          run,
        })
      ).toEqual([]);
      expect([...done].sort()).toEqual([
        "consent.record:save",
        "forms.measure.remove",
        "forms.measure.save",
        "party.client:remove",
        "party.client:save",
        "party.coverage:save",
        "party.duplicates.merge",
        "party.relation:save",
        "services.coverage-rule:save",
        "services.price-list:save",
      ]);
    }
  );
});
