import { RECORDS_CHANNEL } from "@handijitcom/domain-attachment";
import { formOperations } from "@handijitcom/domain-dynamic-form";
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
  "retention.repeat",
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
    "party.custom.save": "write",
    ...formOperations(),
    "forms.response.list": "read",
    "forms.response.open": "read",
    "forms.response.get": "read",
    "forms.response.complete": "write",
    "forms.response.reopen": "write",
    "forms.response.remove": "write",
    "forms.score": "read",
    "forms.profile.get": "read",
    "forms.profile.save": "write",
    "forms.measure.list": "read",
    "forms.measure.save": "write",
    "forms.measure.remove": "write",
    "forms.custom-field.list": "read",
    "forms.custom-field.save": "write",
    "forms.custom-field.reorder": "write",
    "forms.custom-field.archive": "write",
    "forms.custom-field.restore": "write",
    "consent.draft.list": "read",
    "consent.state": "read",
    "consent.check": "read",
    "consent.withdraw": "write",
    "services.price.resolve": "read",
    "services.checklist": "read",
    "plans.present": "write",
    "plans.decide": "write",
    "plans.revise": "write",
    "plans.revisions": "read",
    "plans.item.advance": "write",
    "plans.entitlement.grant": "write",
    "plans.entitlement.balance": "read",
    "plans.package.sell": "write",
    "plans.package.cancel": "write",
    "calendar.board": "read",
    "calendar.day": "read",
    "calendar.open": "read",
    "calendar.slots.suggest": "read",
    "calendar.book": "write",
    "calendar.bookSeries": "write",
    "calendar.bookBatch": "write",
    "calendar.move": "write",
    "calendar.confirm": "write",
    "calendar.arrive": "write",
    "calendar.finish": "write",
    "calendar.noShow": "write",
    "calendar.reopen": "write",
    "calendar.cancel": "write",
    "calendar.waitlist.candidates": "read",
    "calendar.waitlist.offer": "write",
    "calendar.waitlist.close": "write",
    "calendar.hours.get": "read",
    "calendar.hours.save": "write",
    "calendar.closedDays.save": "write",
    "calendar.closedDays.remove": "write",
    "staff.absence.list": "read",
    "staff.absence.add": "write",
    "staff.absence.remove": "write",
    "retention.status": "read",
    "retention.due.list": "read",
    "retention.dispose.plan": "read",
    "retention.dispose": "write",
    "retention.resume": "write",
    "retention.runs": "read",
    "retention.run.get": "read",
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
