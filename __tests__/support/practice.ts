import type { PracticeWorld } from "@handijitcom/engine-practice-management/sqlite";
import { createTestWorld } from "@handijitcom/engine-practice-management/testing";
import type {
  TestWorld,
  TestWorldOptions,
} from "@handijitcom/engine-practice-management/testing";
import { onTestFinished } from "vitest";

type Row = Readonly<Record<string, unknown>> & {
  readonly id: string;
  readonly version: number;
};
type Values = Readonly<Record<string, unknown>>;

const DAY = "2026-12-22";
const DAY_MS = 86_400_000;

/** An amount in kuruş. */
const tl = (lira: number): number => Math.round(lira * 100);

/** What names a row's version to a write. */
const versionOf = ({ id, version }: Row) => ({ id, version });

/** A clinic to test: the engine over an encrypted file, a clock to move, short ways to records. */
const openPractice = (options: TestWorldOptions = {}) => {
  const clock = { now: Date.parse(`${DAY}T09:00:00Z`) };
  let engine: PracticeWorld | undefined;
  const world: TestWorld = createTestWorld({
    now: () => clock.now,
    ...options,
    sector: {
      ...options.sector,
      operations: (opened, given) => {
        engine = opened;
        return options.sector?.operations?.(opened, given) ?? {};
      },
    },
  });
  onTestFinished(world.close);
  const { call } = world;

  const add = (channel: string, values: Values): Row =>
    call<Row>(`${channel}:save`, { ...values });
  const change = (channel: string, row: Row, values: Values): Row =>
    call<Row>(`${channel}:save`, { ...versionOf(row), ...values });
  const get = (channel: string, id: string): Row =>
    call<Row>(`${channel}:get`, id);
  const list = (channel: string, query: Values = {}) =>
    call<{ rows: Row[]; total: number }>(`${channel}:list`, query);

  let phones = 0;
  const phone = (): string => {
    phones += 1;
    return `0532 100 ${String(Math.floor(phones / 100)).padStart(2, "0")} ${String(phones % 100).padStart(2, "0")}`;
  };
  const client = (name: string, more: Values = {}): Row =>
    add("party.client", { name, phone: phone(), ...more });
  const owner = (name: string, more: Values = {}): Row =>
    add("party.owner", { name, phone: phone(), ...more });
  const animal = (name: string, of: Row, more: Values = {}): Row =>
    add("party.animal", { name, owner: of.id, ...more });
  const institution = (name: string, more: Values = {}): Row =>
    add("party.institution", { name, kind: "insurance", ...more });
  /** A person who works here. */
  const employee = (name: string, more: Values = {}): Row =>
    add("staff.employee", { name, ...more });
  const file = (id: string) =>
    call<{
      client: Row;
      payer: { account: string; name: string } | null;
      account: Record<string, unknown>;
      accountId: string;
      relations: Row[];
      coverages: (Row & { is_valid: boolean; institution_name: string })[];
      groups: { id: string; name: string }[];
    }>("party.open", { client: id });

  return {
    ...world,
    clock,
    /** Moves the clock by whole days. */
    later: (days: number): void => {
      clock.now += days * DAY_MS;
    },
    engine: () => engine as PracticeWorld,
    add,
    change,
    get,
    list,
    client,
    owner,
    animal,
    institution,
    employee,
    file,
    phone,
  };
};

type Practice = ReturnType<typeof openPractice>;

export type { Practice, Row, Values };
export { DAY, DAY_MS, openPractice, tl, versionOf };
