import { calendarDays, todayIso } from "@handijitcom/app-kit";
import type { TimelineRangeView } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
import { CalendarBoard, useReadOnly } from "@handijitcom/app-kit/react";
import { EmptyState } from "@handijitcom/ui";
import type { CalendarEventChange } from "@handijitcom/ui/calendar";
import type { ReactElement } from "react";
import { useState } from "react";

import { BookingDialog } from "../dialogs/booking";
import type { BookingAsk } from "../dialogs/booking";
import { act, useEngine } from "../kit";
import { eventTone, isWaiting, spanText } from "../visit";
import type { VisitLine } from "../visit";
import { VisitDrawer } from "../visit-drawer";
import type { VisitPaper } from "../visit-drawer";

/** `calendar.board` by place. */
type Board = {
  readonly columns: readonly {
    readonly id: string;
    readonly name: string;
    readonly kind: string;
  }[];
  readonly blocks: readonly (VisitLine & { readonly resource: string })[];
};

/** The cages over the days, a stay as one bar: an empty day of a cage opens its booking. */
const StayBoard = ({
  label,
  papers = [],
}: {
  readonly label: string;
  /** What the sector prints of a stay (its cage's label). */
  readonly papers?: readonly VisitPaper[];
}): ReactElement => {
  const { call, lower, term } = useEngine();
  const isReadOnly = useReadOnly() !== null;
  const today = todayIso();
  const [day, setDay] = useState(today);
  const [view, setView] = useState<TimelineRangeView>("twoWeeks");
  const [opened, setOpened] = useState<string | null>(null);
  const [booking, setBooking] = useState<BookingAsk | null>(null);
  const range = calendarDays(view, day, today, undefined, "timeline");
  const from = range[0]?.date ?? day;
  const to = range.at(-1)?.date ?? day;
  const load = useLoad(
    () => call<Board>("calendar.board", { from, to, axis: "place" }),
    [from, to]
  );
  const cages = (load.data?.columns ?? []).filter(
    ({ kind }) => kind === "cage"
  );
  const stays = (load.data?.blocks ?? []).filter(
    ({ kind, status }) => kind === "overnight" && status !== "cancelled"
  );
  const book = (ask: BookingAsk): void =>
    setBooking({ ...ask, kind: "overnight" });
  const move = ({ id, start, end, resourceId }: CalendarEventChange): void =>
    void act(async () => {
      try {
        await call("calendar.move", {
          appointment: id,
          startsAt: start,
          endsAt: end,
          ...(resourceId === undefined ? {} : { resources: [resourceId] }),
        });
      } finally {
        load.reload();
      }
    });
  // Nobody stays before there is a place to stay in.
  if (load.data !== null && cages.length === 0)
    return (
      <EmptyState
        title="Henüz kafes yok"
        description={`Kafesleri “${term("resource.plural")}” sekmesinden ekleyin; ${lower("client.plural")} günleriyle burada görünür.`}
      />
    );
  return (
    <>
      <CalendarBoard
        layout="timeline"
        label={label}
        view={view}
        onViewChange={setView}
        date={day}
        onDateChange={setDay}
        today={today}
        resources={cages.map(({ id, name }) => ({ id, label: name }))}
        events={stays.map((stay) => ({
          id: stay.id,
          title: `${stay.who}, ${stay.serviceName}`,
          start: stay.startsAt,
          end: stay.endsAt,
          resourceId: stay.resource,
          tone: eventTone(stay.status),
          isLocked: isReadOnly || !isWaiting(stay.status),
        }))}
        renderEvent={({ id, title }) => {
          const stay = stays.find((each) => each.id === id);
          return stay === undefined ? (
            title
          ) : (
            <span
              title={`${stay.who}\n${spanText(stay.startsAt, stay.endsAt)}`}
            >
              {stay.who}
            </span>
          );
        }}
        // A wide cage holds several at once: they do not clash.
        showConflicts={false}
        {...(isReadOnly
          ? {}
          : {
              onEventChange: move,
              onSlotSelect: ({ start, resourceId }) =>
                book({
                  startsAt: start.slice(0, 10),
                  place: resourceId ?? null,
                }),
            })}
        onEventOpen={setOpened}
        newAction={{
          label: "Yer ayır",
          onSelect: () => book({ startsAt: day < today ? today : day }),
        }}
        isLoading={load.isLoading && load.data === null}
        error={load.error}
        onRetry={load.reload}
        testId="stay-board"
      />
      {opened !== null && (
        <VisitDrawer
          key={opened}
          id={opened}
          papers={papers}
          onClose={() => setOpened(null)}
          onChanged={load.reload}
        />
      )}
      {booking !== null && (
        <BookingDialog
          ask={booking}
          onClose={() => setBooking(null)}
          onBooked={() => {
            setBooking(null);
            load.reload();
          }}
        />
      )}
    </>
  );
};

export { StayBoard };
