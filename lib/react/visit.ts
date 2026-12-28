import { formatDay } from "@handijitcom/app-kit";
import { APPOINTMENT_STATUSES } from "@handijitcom/engine-practice-management";
import type { StatusTone } from "@handijitcom/ui";
import type { CalendarEvent } from "@handijitcom/ui/calendar";

import { labelOf } from "./kit";
import type { Badge } from "./kit";

type VisitStatus = (typeof APPOINTMENT_STATUSES)[number]["value"];

/** An appointment as the days and the summary read it. */
type VisitLine = {
  readonly id: string;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly client: string | null;
  readonly group: string | null;
  readonly who: string;
  readonly service: string;
  readonly serviceName: string;
  readonly kind: string;
  readonly status: VisitStatus;
  readonly staff: string | null;
  readonly staffName?: string | null;
  readonly note: string | null;
};

/** `calendar.open`. */
type Visit = {
  readonly id: string;
  readonly version: number;
  readonly client: string | null;
  readonly group: string | null;
  readonly service: string;
  readonly serviceName: string;
  readonly planItem: string | null;
  readonly kind: "home_visit" | "normal" | "overnight";
  readonly address: string;
  readonly cancelClass: string | null;
  readonly cancelReason: string;
  /** Why nobody came (`who`), or in a group why somebody did not, by the file's id. */
  readonly absences: Readonly<Record<string, string>>;
  readonly overrideReason: string;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly status: VisitStatus;
  /** How many hours of the same work the person has after it. */
  readonly after: number;
  /** Its hour has come: who is not here may be marked. */
  readonly isStarted: boolean;
  readonly note: string;
  readonly who: string;
  readonly fileNo: string | null;
  readonly holds: readonly {
    readonly id: string;
    readonly kind: string;
    readonly name: string;
    readonly staff: string | null;
  }[];
  readonly members: readonly {
    readonly client: string;
    readonly name: string;
    readonly mark: string;
  }[];
};

const VISIT_TONES: Readonly<Record<VisitStatus, StatusTone>> = {
  planned: "warning",
  confirmed: "info",
  arrived: "info",
  done: "success",
  no_show: "danger",
  cancelled: "neutral",
};
const visitBadge = (status: VisitStatus): Badge => ({
  label: labelOf(APPOINTMENT_STATUSES, status),
  tone: VISIT_TONES[status],
});
/** The box in the calendar; a confirmed hour stands in the program's own colour. */
const eventTone = (status: VisitStatus): CalendarEvent["tone"] =>
  status === "confirmed" ? "primary" : VISIT_TONES[status];

/** An hour that can still be given to another time. */
const isWaiting = (status: VisitStatus): boolean =>
  status === "planned" || status === "confirmed";

/** "10:30" of a wall moment. */
const timeOf = (wall: string): string => wall.slice(11, 16);
/** "22.12.2026 10:30". */
const whenText = (wall: string): string =>
  `${formatDay(wall.slice(0, 10))} ${timeOf(wall)}`;
/** "22.12.2026 10:30–11:00", or both days of a stay. */
const spanText = (from: string, to: string): string =>
  from.slice(0, 10) === to.slice(0, 10)
    ? `${whenText(from)}–${timeOf(to)}`
    : `${whenText(from)} – ${whenText(to)}`;

const minutesBetween = (from: string, to: string): number =>
  (Date.parse(`${to}:00Z`) - Date.parse(`${from}:00Z`)) / 60_000;

export type { Visit, VisitLine, VisitStatus };
export {
  eventTone,
  isWaiting,
  minutesBetween,
  spanText,
  timeOf,
  VISIT_TONES,
  visitBadge,
  whenText,
};
