import type { ProgramBridge } from "@handijitcom/app-kit";
import { createAttachmentClient } from "@handijitcom/domain-attachment";
import type { AttachmentApi } from "@handijitcom/domain-attachment";
import {
  PRACTICE_BRIDGE_CHANNELS,
  PRACTICE_RECORD_TYPES,
} from "@handijitcom/engine-practice-management";
import { createContext, useContext } from "react";

/** The documents' half of main: the panel's calls, and the cleaning after a destruction. */
type Documents = {
  readonly api: AttachmentApi;
  /** Deletes the stored files nothing refers to any more; answers how many went. */
  readonly purge: () => Promise<number>;
};

const createDocuments = ({ invoke }: ProgramBridge): Documents => ({
  api: createAttachmentClient((method, args) =>
    invoke(PRACTICE_BRIDGE_CHANNELS.attachments, { method, args })
  ),
  purge: async () =>
    (
      (await invoke(PRACTICE_BRIDGE_CHANNELS.purgeFiles)) as {
        removedFiles: number;
      }
    ).removedFiles,
});

const DocumentsContext = createContext<Documents | null>(null);

const useDocuments = (): Documents => {
  const documents = useContext(DocumentsContext);
  if (documents === null)
    throw new Error("useDocuments needs PracticeProgram above it");
  return documents;
};

/** The file a document belongs to, as domain-attachment names it. */
const entityOf = (clientId: string) =>
  ({ type: PRACTICE_RECORD_TYPES.client, id: clientId }) as const;

export { createDocuments, DocumentsContext, entityOf, useDocuments };
