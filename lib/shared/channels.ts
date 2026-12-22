import { RECORDS_CHANNEL } from "@handijitcom/domain-attachment";
import {
  ENGINE_KIT_INTERNAL_CHANNELS,
  ENGINE_KIT_OPERATIONS,
  engineChannels,
} from "@handijitcom/engine-kit";
import type { ChannelAccess } from "@handijitcom/engine-kit";

import { RECORDS, SERVICE_RECORDS } from "./records";

/** What main asks the data process for, never a page: the outputs, the documents' records. */
const PRACTICE_OUTPUT_CHANNELS = Object.freeze([
  RECORDS_CHANNEL,
  "outputs.render",
  "outputs.merge",
  "outputs.excel",
] as const);

/** The hand-written operations (engine document section 5.2), each with its access. */
const PRACTICE_OPERATIONS: Readonly<Record<string, ChannelAccess>> =
  Object.freeze({
    "party.open": "read",
    "party.timeline": "read",
    "party.duplicates.find": "read",
    "party.duplicates.merge": "write",
    "party.activate": "write",
    "party.account.state": "read",
    "party.account.statement": "read",
    "party.account.debtors": "read",
    "staff.handover.preview": "read",
    "staff.handover.run": "write",
    "staff.return": "write",
    "dashboard.report.list": "read",
    "dashboard.report.get": "read",
    "dashboard.report.page": "read",
  });

/** The engine's channels: the records', the shared operations and its own. */
const PRACTICE_CHANNELS = engineChannels({
  records: [...RECORDS, ...SERVICE_RECORDS],
  operations: { ...ENGINE_KIT_OPERATIONS, ...PRACTICE_OPERATIONS },
  internal: [...ENGINE_KIT_INTERNAL_CHANNELS, ...PRACTICE_OUTPUT_CHANNELS],
});

export { PRACTICE_CHANNELS, PRACTICE_OPERATIONS, PRACTICE_OUTPUT_CHANNELS };
