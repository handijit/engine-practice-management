import { PRACTICE_BRIDGE_CHANNELS } from "@handijitcom/engine-practice-management";
import { practiceProgramOptions } from "@handijitcom/engine-practice-management/main";
import { definePracticeProgram } from "@handijitcom/engine-practice-management";
import { createDataKey } from "@handijitcom/data/node";
import type { DataRequest } from "@handijitcom/data";
import { dialog, shell } from "electron";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

import { app } from "../support/electron";
import { openPractice } from "../support/practice";

const { attachments: CALL, purgeFiles: PURGE } = PRACTICE_BRIDGE_CHANNELS;
const program = definePracticeProgram({
  id: "deneme",
  name: "Deneme",
  glyph: "program-frame",
});
const { dataKey } = createDataKey();

type Answer = { ok: boolean; value?: unknown; error?: { code: string } };
type Handler = (input?: unknown) => Promise<unknown>;

/** Main's half over a clinic's data process, with a folder of its own. */
const open = ({
  isReadOnly = false,
  key = () => Promise.resolve(dataKey),
} = {}) => {
  const clinic = openPractice();
  const folder = join(clinic.directory, "attachments");
  const userData = join(clinic.directory, "user");
  mkdirSync(folder, { recursive: true });
  app.setPath("userData", userData);
  let isDown = false;
  const { extension } = practiceProgramOptions(program);
  const handlers = extension.handlers({
    data: {
      request: async (message: DataRequest) => {
        if (isDown) throw new Error("the data did not open");
        return clinic.request(message);
      },
    },
    window: () => null,
    dialog,
    folders: { attachments: folder },
    guard: { check: () => (isReadOnly ? { ok: false } : null) },
    dataKey: key,
  } as never) as unknown as Record<string, Handler>;
  const call = (method: string, ...args: unknown[]): Promise<Answer> =>
    (handlers[CALL] as Handler)({ method, args }) as Promise<Answer>;
  return {
    clinic,
    folder,
    userData,
    extension,
    call,
    purge: () => (handlers[PURGE] as Handler)(),
    down: (state: boolean) => (isDown = state),
  };
};
const NOTE = "Hemoglobin 12,4";
const attachNote = async (host: ReturnType<typeof open>, client: string) => {
  const path = join(host.clinic.directory, "not.txt");
  writeFileSync(path, NOTE);
  vi.mocked(dialog.showOpenDialog).mockResolvedValue({
    canceled: false,
    filePaths: [path],
  });
  return host.call("pick", {
    entity: { type: "practice.client", id: client },
  });
};

describe("main's half of the documents", () => {
  it("keeps a document encrypted, opens a copy and clears it at the quit", async () => {
    const host = open();
    const client = host.clinic.client("Zeynep");
    expect(await attachNote(host, client.id)).toMatchObject({ ok: true });
    for (const name of readdirSync(host.folder))
      expect(readFileSync(join(host.folder, name)).includes(NOTE)).toBe(false);
    const { value } = await host.call("list", {
      type: "practice.client",
      id: client.id,
    });
    const [document] = value as { id: string }[];
    let opened = "";
    Object.assign(shell, {
      openPath: (path: string) => {
        opened = path;
        return Promise.resolve("");
      },
    });
    expect(await host.call("open", { documentId: document?.id })).toMatchObject(
      {
        ok: true,
      }
    );
    expect(opened.startsWith(host.userData)).toBe(true);
    expect(readFileSync(opened, "utf8")).toBe(NOTE);
    await host.extension.atQuit?.();
    expect(existsSync(opened)).toBe(false);
  });

  it("drops the files nobody refers to, at once after a destruction", async () => {
    const host = open();
    writeFileSync(join(host.folder, `${"a".repeat(64)}.jpg`), "x");
    expect(await host.purge()).toEqual({ removedFiles: 1 });
    expect(readdirSync(host.folder)).toEqual([]);
  });

  it("refuses a write while the program is read-only", async () => {
    const host = open({ isReadOnly: true });
    const client = host.clinic.client("Zeynep");
    expect(await attachNote(host, client.id)).toMatchObject({ ok: false });
    expect(
      await host.call("list", { type: "practice.client", id: client.id })
    ).toMatchObject({ ok: true, value: [] });
  });

  it("tries again once the data opened, after a start whose data did not", async () => {
    const host = open();
    host.down(true);
    await expect(
      host.call("list", { type: "practice.client", id: "yok" })
    ).rejects.toThrow("did not open");
    host.down(false);
    expect(await host.purge()).toEqual({ removedFiles: 0 });
  });

  it("does not hold the quit while the recovery code is waited for", async () => {
    const host = open({ key: () => new Promise(() => undefined) });
    await expect(host.extension.atQuit?.()).resolves.toBeUndefined();
  });
});
