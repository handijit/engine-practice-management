// The engine's screens over a real file: the page, the frame and the data process, without
// Electron (host/ drives the built program).
import type { PracticeProgramDefinition } from "@handijitcom/engine-practice-management";
import { PracticeProgram } from "@handijitcom/engine-practice-management/react";
import { act, fireEvent, render, screen } from "@testing-library/react";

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

/** The program open over a real file, on its first page. */
const openProgram = async (
  practice: Pick<Practice, "answer" | "call">,
  program: PracticeProgramDefinition,
  /** The license; one that is over leaves the program read-only. */
  license: "active" | "expired" = "active"
): Promise<void> => {
  practice.call("shell.firstRun.done");
  asked.length = 0;
  const bridge = {
    on: () => () => undefined,
    invoke: (channel: string, input?: unknown): Promise<unknown> => {
      asked.push({ channel, input });
      if (channel === "program:invoke") {
        const asked = input as { channel: string; input?: unknown };
        return Promise.resolve(practice.answer(asked.channel, asked.input));
      }
      if (channel === "program:info")
        return Promise.resolve({
          version: "0.1.0",
          license: { status: "valid" },
          isReadOnly: false,
          platform: "win32",
        });
      if (channel === "encryption:state")
        return Promise.resolve({ status: "off" });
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
  render(<PracticeProgram program={program} bridge={bridge} />);
  await screen.findAllByRole("link");
};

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

export { asked, click, goTo, openProgram, settle, type };
