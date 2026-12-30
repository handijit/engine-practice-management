// The engine's screens over a real file: the page, the frame and the data process, without
// Electron (host/ drives the built program).
import type { PracticeProgramDefinition } from "@handijitcom/engine-practice-management";
import { PracticeProgram } from "@handijitcom/engine-practice-management/react";
import type { PracticeSlots } from "@handijitcom/engine-practice-management/react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect } from "vitest";

import type { Practice } from "./practice";

const LICENSE = {
  status: "active",
  holder: null,
  keyLast4: null,
  expiresAt: null,
  daysLeft: null,
  lastCheckedAt: null,
  isLocal: true,
  activation: { pending: false, error: null },
};
const UPDATE = {
  status: "idle",
  revision: 1,
  currentVersion: "0.1.0",
  policy: {
    verdict: "supported",
    latestVersion: null,
    minSupportedVersion: null,
    checkedAt: null,
  },
  checkedAt: null,
  isInstallPending: false,
};
/** What the window's own channels answer. */
const WINDOW: Readonly<Record<string, unknown>> = {
  "license:get-state": LICENSE,
  "update:get-state": UPDATE,
  "core-theme:get": { preference: "light", resolved: "light" },
};
/** The channels the preload exposes, each answered by `answer`. */
const channels = (answer: (channel: string) => unknown): object =>
  new Proxy(
    {},
    {
      get: (_target, channel) => answer(String(channel)),
      getOwnPropertyDescriptor: (_target, channel) => ({
        configurable: true,
        enumerable: true,
        value: answer(String(channel)),
      }),
    }
  );

/** What the screen asked of the window, in its order: a paper to print is among it. */
const asked: { readonly channel: string; readonly input: unknown }[] = [];

/** The lists asked for by something their record does not know: the data process throws on those. */
const refusedLists: string[] = [];
const answered = (
  practice: Pick<Practice, "answer">,
  channel: string,
  input: unknown
): unknown => {
  try {
    return practice.answer(channel, input);
  } catch (error) {
    if (channel.endsWith(":list"))
      refusedLists.push(`${channel} ${JSON.stringify(input)}`);
    throw error;
  }
};
afterEach(() => {
  expect(refusedLists.splice(0)).toEqual([]);
});

/** The program open over a real file, on its first page. */
const openProgram = async (
  practice: Pick<Practice, "answer" | "call">,
  program: PracticeProgramDefinition,
  /** The license; one that is over leaves the program read-only. */
  license: "active" | "expired" = "active",
  slots: PracticeSlots = {},
  /** Whether the file can be read: "locked" waits for its recovery code. */
  data: "locked" | "open" = "open"
): Promise<void> => {
  practice.call("shell.firstRun.done");
  asked.length = 0;
  const bridge = {
    on: () => () => undefined,
    invoke: (channel: string, input?: unknown): Promise<unknown> => {
      asked.push({ channel, input });
      if (channel === "program:invoke") {
        const asked = input as { channel: string; input?: unknown };
        return Promise.resolve(answered(practice, asked.channel, asked.input));
      }
      if (channel === "program:info")
        return Promise.resolve({
          version: "0.1.0",
          license: { status: "valid" },
          isReadOnly: false,
          platform: "win32",
        });
      if (channel === "encryption:state")
        return Promise.resolve({
          status: data === "open" ? "off" : "needs-code",
        });
      if (channel === "backup:list") return Promise.resolve([]);
      if (channel === "program:seen")
        return Promise.resolve(["first-run", "tour-offer"]);
      return Promise.resolve(null);
    },
  };
  Object.assign(window, {
    desktop: {
      invoke: channels((channel) => (input?: unknown) => {
        asked.push({ channel, input });
        return Promise.resolve(
          channel === "license:get-state"
            ? { ...LICENSE, status: license }
            : (WINDOW[channel] ?? null)
        );
      }),
      on: channels(() => () => () => undefined),
    },
  });
  window.history.replaceState(null, "", "/");
  render(<PracticeProgram program={program} bridge={bridge} slots={slots} />);
  if (data === "open") await screen.findAllByRole("link");
  else await settle();
};

/** A file whose answers may be kept waiting, or refused, one channel at a time. */
const slowly = (practice: Practice) => {
  const held = new Map<string, (() => void)[]>();
  const refused = new Set<string>();
  const release = (channel: string): void => {
    const queue = held.get(channel) ?? [];
    held.delete(channel);
    queue.forEach((answer) => answer());
  };
  return {
    call: practice.call,
    answer: ((channel: string, input?: unknown) => {
      if (refused.has(channel))
        return { ok: false, code: "FAILED", fields: [], message: "Okunamadı." };
      const queue = held.get(channel);
      return queue === undefined
        ? practice.answer(channel, input)
        : new Promise((resolve) => {
            queue.push(() => resolve(practice.answer(channel, input)));
          });
    }) as Practice["answer"],
    /** Its answers wait until `free`. */
    hold: (channel: string): void => void held.set(channel, []),
    free: async (channel: string): Promise<void> => {
      release(channel);
      await settle();
    },
    /** The same outside `act`: React draws and runs its effects one after the other, as in a window. */
    release,
    refuse: (channel: string): void => void refused.add(channel),
    allow: (channel: string): void => void refused.delete(channel),
  };
};

/** Whether it is on view: the pages behind the open tab stay in the document, undrawn. */
const isShown = (element: Element): boolean =>
  element.closest('[style*="display: none"]') === null;
/** What the user reads: no page of another tab is in it. */
const shownText = (from: Element = document.body): string =>
  [...from.childNodes]
    .map((node) =>
      node instanceof Element
        ? isShown(node)
          ? shownText(node)
          : ""
        : (node.textContent ?? "")
    )
    .join("");

/** Lets the answers of the data process reach the page. */
const settle = (): Promise<void> =>
  act(() => new Promise<void>((resolve) => setTimeout(resolve, 40)));
/** Presses an item of the sidebar. */
const goTo = async (item: string): Promise<void> => {
  fireEvent.click(
    screen.getAllByRole("link", { name: item })[0] as HTMLElement
  );
  await settle();
};
/** Presses the button of a name once it is there. */
const click = async (name: string | RegExp): Promise<void> => {
  const [button] = await screen.findAllByRole("button", { name });
  fireEvent.click(button as HTMLElement);
};
/** Opens a cell by its column and what it shows, and takes what is typed in it with Enter. */
const type = async (name: RegExp, value: string): Promise<void> => {
  await click(name);
  const box = document.activeElement as HTMLElement;
  fireEvent.change(box, { target: { value } });
  fireEvent.keyDown(box, { key: "Enter" });
};

export {
  asked,
  click,
  goTo,
  isShown,
  openProgram,
  settle,
  shownText,
  slowly,
  type,
};
