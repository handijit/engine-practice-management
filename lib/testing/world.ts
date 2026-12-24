import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { serviceErrorFrom } from "@handijitcom/data";
import type { DataReply, DataRequest } from "@handijitcom/data";
import { createDataKey } from "@handijitcom/data/node";
import type { CreatedDataKey, DataHost } from "@handijitcom/data/node";
import { COMPANY_CHANNELS } from "@handijitcom/engine-kit";
import type { Refusal } from "@handijitcom/engine-kit";
import { watchTransactions } from "@handijitcom/engine-kit/testing";
import type { TransactionWatch } from "@handijitcom/engine-kit/testing";
import { definePracticeProgram } from "@handijitcom/engine-practice-management";
import type { PracticeProgramDefinition } from "@handijitcom/engine-practice-management";
import { createPracticeDataHost } from "@handijitcom/engine-practice-management/sqlite";
import type {
  PracticeDataHostOptions,
  PracticeWorld,
} from "@handijitcom/engine-practice-management/sqlite";

/** What `createTestWorld` takes: the data host's own options, every one with a default. */
type TestWorldOptions = Partial<PracticeDataHostOptions> & {
  /** The company the file is set up as; default "Örnek İşletme". */
  readonly company?: string;
  /** A folder to open again (a copied or restored one); it is kept when the world closes. */
  readonly directory?: string;
  /** The computer's key; default one key for every test world of the run. */
  readonly dataKey?: DataKey;
};

type DataKey = CreatedDataKey["dataKey"];

let shared: DataKey | undefined;
/** Making a key is slow on purpose; the tests share one. */
const sharedKey = (): DataKey => (shared ??= createDataKey().dataKey);

/** The program a test runs when it names none: every module of the engine. */
const TEST_PROGRAM = definePracticeProgram({
  id: "test",
  name: "Test",
  glyph: "program-frame",
});

/**
 * The page may ask only what the program's `channels` names: an operation left out of them works
 * in a test and is refused in the window.
 */
const checkChannels = (
  { channels }: PracticeProgramDefinition,
  operations: object
): void => {
  const named = Object.keys(channels);
  const written = Object.keys(operations);
  const missing = written.filter((name) => !named.includes(name));
  const unknown = named.filter((name) => !written.includes(name));
  if (missing.length + unknown.length > 0)
    throw new TypeError(
      `definePracticeProgram: the sector's operations and \`channels\` differ: ${[...missing.map((name) => `+${name}`), ...unknown.map((name) => `-${name}`)].join(", ")}`
    );
};

/** A world of the engine for a test (`createTestWorld`). */
type TestWorld = {
  readonly directory: string;
  /** An operation's whole answer; a refusal is answered as it is. */
  readonly answer: <T = Record<string, unknown>>(
    channel: string,
    input?: unknown
  ) => T;
  /** An operation's value (a record's saved row); a refusal is thrown with its code. */
  readonly call: <T = Record<string, unknown>>(
    channel: string,
    input?: unknown
  ) => T;
  /** The code an operation refuses with; undefined when it does not. */
  readonly refusal: (channel: string, input?: unknown) => string | undefined;
  /** Rows of the open file: it is encrypted, so no second connection reads it. */
  readonly read: <R = Record<string, unknown>>(
    sql: string,
    ...params: (string | number | null)[]
  ) => R[];
  /** What main asks beside the operations: a copy, a restore (`copy-to`, `replace-with`). */
  readonly request: <T = unknown>(message: DataRequest) => T;
  /** Closes the data process and opens it again over the same folder. */
  readonly restart: () => void;
  readonly close: () => void;
};

/**
 * test world (ORTAK section 18): the engine's data process on a real file in a temporary
 * folder, driven as main drives it, without Electron.
 */
const createTestWorld = ({
  company = "Örnek İşletme",
  program = TEST_PROGRAM,
  stylesheet = "",
  dataKey = sharedKey(),
  directory: kept,
  sector,
  ...options
}: TestWorldOptions = {}): TestWorld => {
  let opened: PracticeWorld | undefined;
  const directory =
    kept ?? mkdtempSync(join(tmpdir(), "engine-practice-management-"));
  const discard = (): void => {
    if (kept === undefined) rmSync(directory, { recursive: true, force: true });
  };
  let id = 0;
  /** No operation writes outside one transaction: a fault halfway leaves nothing of it. */
  let watch: TransactionWatch | undefined;
  const open = (): DataHost => {
    const host = createPracticeDataHost({
      program,
      stylesheet,
      ...options,
      sector: {
        ...sector,
        operations: (world, engine) => {
          opened = world;
          const operations = sector?.operations?.(world, engine) ?? {};
          if (program !== TEST_PROGRAM) checkChannels(program, operations);
          watch = watchTransactions(world.db.raw);
          return operations;
        },
      },
    });
    const ready = host.answer(++id, {
      type: "init",
      dataDirectory: join(directory, "data"),
      backupDirectory: join(directory, "backups"),
      dataKey,
    });
    if (!ready.ok) {
      host.close();
      discard();
      throw serviceErrorFrom(ready.error as never);
    }
    return host;
  };
  let host = open();
  const ask = (request: DataRequest): unknown => {
    const reply: DataReply = host.answer(++id, request);
    if (!reply.ok) throw serviceErrorFrom(reply.error as never);
    return reply.result;
  };
  const answer = <T = Record<string, unknown>>(
    channel: string,
    input?: unknown
  ): T =>
    (watch as TransactionWatch).measure(channel, () =>
      ask({ type: "op", channel, input, actorId: null })
    ) as T;
  const call = <T = Record<string, unknown>>(
    channel: string,
    input?: unknown
  ): T => {
    const given = answer<unknown>(channel, input);
    if (given === null || typeof given !== "object" || !("ok" in given))
      return given as T;
    if (given.ok === false) {
      const refusal = given as Refusal;
      throw Object.assign(
        new Error(
          [
            `${channel}: ${refusal.message}`,
            ...refusal.fields.map(
              ({ field, message }) => `${field}: ${message}`
            ),
          ].join(" ")
        ),
        {
          code: refusal.code,
          refusal,
        }
      );
    }
    if ("value" in given) return given.value as T;
    return ("row" in given ? given.row : given) as T;
  };
  const refusal = (channel: string, input?: unknown): string | undefined => {
    const given = answer<{ ok?: boolean; code?: string } | null>(
      channel,
      input
    );
    return given?.ok === false ? given.code : undefined;
  };
  if (kept === undefined) call(COMPANY_CHANNELS.ensure, { name: company });
  return {
    directory,
    answer,
    call,
    refusal,
    request: <T>(message: DataRequest): T => ask(message) as T,
    read: <R = Record<string, unknown>>(
      sql: string,
      ...params: (string | number | null)[]
    ): R[] =>
      (opened as PracticeWorld).data.db.prepare(sql).all(...params) as R[],
    restart: (): void => {
      host.close();
      host = open();
    },
    close: (): void => {
      host.close();
      discard();
    },
  };
};

export type { TestWorld, TestWorldOptions };
export { createTestWorld };
