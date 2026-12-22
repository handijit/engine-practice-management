import { attachmentOps } from "@handijitcom/domain-attachment";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";

import type { PracticeWorld } from "../world";

/** `attachments`: the documents' records for main, which keeps the files. */
const attachmentsModule = ({ services }: PracticeWorld): OperationTable =>
  attachmentOps(services.attachments);

export { attachmentsModule };
