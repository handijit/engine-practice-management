/**
 * The engine's own main-side channels. The preload writes the same names itself, so that it stays
 * one small file; a test holds the two equal.
 */
const PRACTICE_BRIDGE_CHANNELS = Object.freeze({
  /** A call of the document panel (`createAttachmentClient`): method and arguments. */
  attachments: "attachments:call",
  /** Deletes the stored files nothing refers to any more, after a destruction. */
  purgeFiles: "attachments:purge",
} as const);

export { PRACTICE_BRIDGE_CHANNELS };
