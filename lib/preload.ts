import { exposeProgramBridge } from "@handijitcom/app-kit/preload";

/** The engine's own main-side channels a page reaches (`PRACTICE_BRIDGE_CHANNELS`). */
const PRACTICE_PRELOAD_CHANNELS = Object.freeze({
  invoke: Object.freeze({
    "attachments:call": true,
    "attachments:purge": true,
  } as const),
});

/** The preload of a program on the engine: `window.desktop` with the program's channels. */
const exposePracticeProgramBridge = (): void => {
  exposeProgramBridge(PRACTICE_PRELOAD_CHANNELS);
};

export { exposePracticeProgramBridge, PRACTICE_PRELOAD_CHANNELS };
