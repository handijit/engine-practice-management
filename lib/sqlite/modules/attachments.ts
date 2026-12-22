import { attachmentOps } from "@handijitcom/domain-attachment";
import { PRACTICE_RECORD_TYPES } from "@handijitcom/engine-practice-management";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";

import type { PracticeWorld } from "../world";

/** `attachments`: the documents' records for main, which keeps the files. */
const attachmentsModule = ({
  data,
  hooks,
  services,
}: PracticeWorld): OperationTable => {
  const documents = data.db.prepare(
    `SELECT id, created_at AS at, title, category AS detail
     FROM attachment_document
     WHERE entity_type = '${PRACTICE_RECORD_TYPES.client}' AND entity_id = ? AND created_at < ?
       AND deleted_at IS NULL ORDER BY created_at DESC, id DESC LIMIT ?`
  );
  type Line = { id: string; at: string; title: string; detail: string };
  const find = (clientId: string, before: string, limit: number): Line[] =>
    documents.all(clientId, before, limit) as Line[];
  hooks.fileUses.push((clientId) => find(clientId, "9999", 1).length > 0);
  hooks.timeline.push({
    kind: "document",
    label: "Belge",
    find: (clientId, { before, limit }) =>
      find(clientId, before, limit).map((line) => ({
        kind: "document",
        ...line,
      })),
  });
  return attachmentOps(services.attachments);
};

export { attachmentsModule };
