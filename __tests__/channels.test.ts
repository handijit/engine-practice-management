/// <reference types="vite/client" />
// Main passes on only the channels of the list; the engine's other tests call the data process
// directly and would not see one left out.
import { auditEngineChannels } from "@handijitcom/engine-kit/testing";
import {
  PRACTICE_CHANNELS,
  SETTING_DEFAULTS,
} from "@handijitcom/engine-practice-management";
import { expect, it } from "vitest";

import { openPractice } from "./support/practice";

it("lists every operation of the data process, and the screens call only listed ones", () => {
  // The ready lists are a program's own: the operation is there where the sector brings a script.
  const { engine } = openPractice({ sector: { setup: () => undefined } });
  expect(
    auditEngineChannels({
      channels: PRACTICE_CHANNELS,
      operations: engine().ops,
      pages: import.meta.glob<string>("../lib/react/**/*.{ts,tsx}", {
        query: "?raw",
        import: "default",
        eager: true,
      }),
      names: [...Object.keys(SETTING_DEFAULTS), "staff.plural", "staff.acc"],
    })
  ).toEqual([]);
});
