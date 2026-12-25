import { addDays } from "@handijitcom/date";
import type { WorkingCalendar } from "@handijitcom/domain-scheduling";

import type { PracticeWorld } from "./world";

type Scheduling = PracticeWorld["services"]["scheduling"];

/** The calendar of what is given by the night: it never closes. */
const ALL_DAY_CALENDAR = "Gece gündüz";
/** The hours a new file is open: weekdays, until the user writes theirs. */
const FIRST_HOURS = Object.fromEntries(
  [1, 2, 3, 4, 5].map((weekday) => [
    String(weekday),
    [{ start: "09:00", end: "18:00" }],
  ])
);
/** How far ahead the next open day is looked for. */
const OPEN_DAYS_AHEAD = 14;

/** The practice's own calendar: made with a new file. */
const companyCalendar = ({ calendar }: Scheduling): WorkingCalendar =>
  calendar.list().find(({ name }) => name !== ALL_DAY_CALENDAR) ??
  calendar.save({
    name: "Çalışma saatleri",
    hours: FIRST_HOURS,
    // Whether a public holiday is worked is the practice's own to say.
    observeHolidays: false,
  });

/** The next day after `today` the practice is open, its closed days counted; the day after when none is near. */
const nextOpenDay = (scheduling: Scheduling, today: string): string => {
  const tomorrow = addDays(today, 1);
  return (
    scheduling.calendar
      .days({
        calendarId: companyCalendar(scheduling).id,
        from: tomorrow,
        to: addDays(today, OPEN_DAYS_AHEAD),
      })
      .find(({ hours }) => hours.length > 0)?.date ?? tomorrow
  );
};

export { ALL_DAY_CALENDAR, companyCalendar, nextOpenDay };
