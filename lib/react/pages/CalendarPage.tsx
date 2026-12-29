import {
  calendarDays,
  ProgramRefusalError,
  todayIso,
} from "@handijitcom/app-kit";
import type { CalendarRangeView } from "@handijitcom/app-kit";
import {
  ProgramRecordDialog,
  ReasonDialog,
  RecordListSettings,
  useLoad,
  useNumberSettings,
  useOpeningHours,
} from "@handijitcom/app-kit/program-react";
import {
  CalendarBoard,
  RulesPanel,
  useNavigation,
  useReadOnly,
  WriteButton,
  useTabState,
} from "@handijitcom/app-kit/react";
import {
  RESOURCE_KINDS,
  WAITLIST_STATUSES,
} from "@handijitcom/engine-practice-management";
import {
  Button,
  SegmentedControl,
  Select,
  toast,
  UIVariant,
} from "@handijitcom/ui";
import type {
  CalendarEvent,
  CalendarEventChange,
} from "@handijitcom/ui/calendar";
import type { ComponentProps, ReactElement, ReactNode } from "react";
import { useState } from "react";

import {
  day as dayColumn,
  phone,
  state,
  text,
  textOf,
  useRefColumn,
} from "../columns";
import { BookingDialog } from "../dialogs/booking";
import type { BookingAsk } from "../dialogs/booking";
import { RemindersDrawer } from "../dialogs/reminders";
import { SeriesDialog } from "../dialogs/series";
import { act, RowButton, sayError, useEngine } from "../kit";
import type { Row } from "../kit";
import { ListScreen, listTab } from "../list";
import type { PanelTab } from "../list";
import type { CalendarTab, Route } from "../routes";
import { useSlots } from "../slots";
import { eventTone, isWaiting, timeOf, whenText } from "../visit";
import type { VisitLine } from "../visit";
import { VisitDrawer } from "../visit-drawer";
import { nameColumn } from "./records-page";
import type { NamedRow } from "./records-page";

type Block = VisitLine & { readonly resource: string };
/** `calendar.board`. */
type Board = {
  readonly columns: readonly {
    readonly id: string;
    readonly name: string;
    readonly staff: string | null;
  }[];
  readonly blocks: readonly Block[];
  readonly away: readonly {
    readonly resource: string;
    readonly startsAt: string;
    readonly endsAt: string;
  }[];
  readonly slotMinutes: number;
  readonly opensAt: string | null;
  readonly closesAt: string | null;
  readonly closed: readonly string[];
};
type Axis = "place" | "staff";
type Move = {
  readonly appointment: string;
  readonly startsAt: string;
  readonly staff?: string | null;
  readonly resources?: readonly string[];
};

const EVERYONE = "";
const OPENS = "09:00";
const CLOSES = "18:00";
const TABS: readonly { readonly id: CalendarTab; readonly label: string }[] = [
  { id: "calendar", label: "Randevular" },
  { id: "waitlist", label: "Bekleme listesi" },
  // Said in the program's words by `useTabs`.
  { id: "places", label: "resource.plural" },
  { id: "rules", label: "Kurallar" },
];

/** The page's tabs, with what the sector keeps in the calendar beside the appointments. */
const useTabs = (): readonly {
  readonly id: string;
  readonly label: string;
}[] => {
  const { calendarTabs = [] } = useSlots();
  const { term } = useEngine();
  const tabs = TABS.map((tab) =>
    tab.id === "places" ? { ...tab, label: term(tab.label) } : tab
  );
  return [...tabs.slice(0, 1), ...calendarTabs, ...tabs.slice(1)];
};

const blockId = ({ id, resource }: Block): string => `${id}|${resource}`;

/** What a waiting request says; the days that suit are a list of their own. */
const WAIT_FIELDS = [
  "client",
  "service",
  "staff",
  "wanted_from",
  "wanted_to",
  "after",
  "before",
  "weekdays",
  "note",
] as const;

/** The day by staff or by place, the week and the month of one or all. */
const Appointments = ({ date }: { readonly date?: string }): ReactElement => {
  const { call, print, term } = useEngine();
  const navigation = useNavigation<Route>();
  const isReadOnly = useReadOnly() !== null;
  const today = todayIso();
  // Without a day it is today's, also when the page was left open overnight.
  const day = date ?? today;
  const [view, setView] = useTabState<CalendarRangeView>("view", "day");
  const [axis, setAxis] = useTabState<Axis>("axis", "staff");
  const [column, setColumn] = useTabState("column", EVERYONE);
  const [opened, setOpened] = useState<string | null>(null);
  const [booking, setBooking] = useState<BookingAsk | null>(null);
  const [blocked, setBlocked] = useState<{
    readonly move: Move;
    readonly why: string;
  } | null>(null);
  const [aside, setAside] = useState<"reminders" | "series" | null>(null);
  const range = calendarDays(view, day, today);
  const from = range[0]?.date ?? day;
  const to = range.at(-1)?.date ?? day;
  const load = useLoad(
    async () => ({
      ...(await call<Board>("calendar.board", { from, to, axis })),
      axis,
    }),
    [from, to, axis]
  );
  const { data } = load;
  // What is done here may close a waiting request: the tabs' counts are read again with the board.
  const [revision, setRevision] = useState(0);
  const changed = (): void => {
    load.reload();
    setRevision((now) => now + 1);
  };
  /** What the drawn columns are: the ones asked for may still be on their way. */
  const drawn = data?.axis ?? axis;
  const isDay = view === "day";
  const columns = data?.columns ?? [];
  const seen = new Set<string>();
  const blocks = (data?.blocks ?? []).filter((block) => {
    if (block.status === "cancelled") return false;
    if (isDay) return true;
    if (column !== EVERYONE) return block.resource === column;
    // A week shows an appointment once, whatever it holds.
    if (seen.has(block.id)) return false;
    seen.add(block.id);
    return true;
  });
  const events: CalendarEvent[] = [
    ...blocks.map((block): CalendarEvent => ({
      id: blockId(block),
      title: `${block.who}, ${block.serviceName}`,
      start: block.startsAt,
      end: block.endsAt,
      ...(isDay ? { resourceId: block.resource } : {}),
      // The box writes it beside the name: a short appointment has room for its service.
      isTimeInBody: true,
      tone: eventTone(block.status),
      isLocked: isReadOnly || !isWaiting(block.status),
    })),
    ...(isDay
      ? (data?.away ?? []).map((away, index): CalendarEvent => ({
          id: `away|${String(index)}`,
          title: "Çalışmıyor",
          start: away.startsAt,
          end: away.endsAt,
          resourceId: away.resource,
          isBackground: true,
        }))
      : []),
  ];
  const blockOf = (id: string): Block | undefined =>
    blocks.find((block) => blockId(block) === id);
  // A stay goes on through the night: its own hours do not stretch the day.
  const hours = blocks
    .filter(({ kind }) => kind !== "overnight")
    .flatMap(({ startsAt, endsAt }) => [timeOf(startsAt), timeOf(endsAt)]);
  const move = async (asked: Move, override: string | null): Promise<void> => {
    await call("calendar.move", { ...asked, override });
    toast.success(`Randevu taşındı: ${whenText(asked.startsAt)}.`);
    changed();
  };
  const onMove = (change: CalendarEventChange): void => {
    const block = blockOf(change.id);
    if (block === undefined) return;
    const target =
      change.resourceId === undefined || change.resourceId === block.resource
        ? undefined
        : columns.find(({ id }) => id === change.resourceId);
    const asked: Move = {
      appointment: block.id,
      startsAt: change.start,
      ...(target === undefined
        ? {}
        : drawn === "staff"
          ? { staff: target.staff }
          : {
              resources: [
                target.id,
                ...(data?.blocks ?? [])
                  .filter(
                    ({ id, resource }) =>
                      id === block.id && resource !== block.resource
                  )
                  .map(({ resource }) => resource),
              ],
            }),
    };
    move(asked, null).catch((cause: unknown) => {
      load.reload();
      if (cause instanceof ProgramRefusalError && cause.code === "CONFLICT")
        setBlocked({ move: asked, why: cause.message });
      else toast.error(sayError(cause));
    });
  };
  return (
    <>
      <CalendarTabs
        tab="calendar"
        testId="calendar"
        revision={revision}
        add={{
          label: "Randevu ver",
          isNew: true,
          onClick: () => setBooking({ startsAt: day < today ? today : day }),
        }}
        actions={
          <>
            {isDay && (
              <WriteButton
                isWrite={false}
                type="button"
                variant={UIVariant.SECONDARY}
                onClick={() => print({ output: "day-list", record: day })}
              >
                Gün listesini yazdır
              </WriteButton>
            )}
            <Button
              type="button"
              variant={UIVariant.SECONDARY}
              onClick={() => setAside("reminders")}
            >
              Hatırlatılacaklar
            </Button>
            <WriteButton
              type="button"
              variant={UIVariant.SECONDARY}
              onClick={() => setAside("series")}
            >
              Toplu randevu
            </WriteButton>
          </>
        }
      >
        <div className="hd-practice-actions">
          <SegmentedControl<Axis>
            label="Sütunlar"
            options={[
              { value: "staff", label: term("staff.plural") },
              { value: "place", label: term("resource.plural") },
            ]}
            value={axis}
            onChange={(next) => {
              setAxis(next);
              setColumn(EVERYONE);
            }}
          />
          {!isDay && (
            <Select<string>
              label={axis === "staff" ? term("staff") : term("resource")}
              options={[
                { value: EVERYONE, label: "Hepsi" },
                ...columns.map(({ id, name }) => ({
                  value: id,
                  label: name,
                })),
              ]}
              value={column}
              onChange={setColumn}
            />
          )}
        </div>
        <CalendarBoard
          label="Randevular"
          view={view}
          onViewChange={setView}
          date={day}
          onDateChange={(chosen) =>
            navigation.replace({ view: "calendar", date: chosen })
          }
          today={today}
          events={events}
          {...(isDay && columns.length > 0
            ? {
                resources: columns.map(({ id, name }) => ({ id, label: name })),
              }
            : { showConflicts: false })}
          startTime={[data?.opensAt ?? OPENS, ...hours].sort()[0] ?? OPENS}
          endTime={[data?.closesAt ?? CLOSES, ...hours].sort().at(-1) ?? CLOSES}
          slotMinutes={data?.slotMinutes ?? 15}
          isOff={(each) => data?.closed.includes(each) === true}
          {...(isReadOnly
            ? {}
            : {
                onEventChange: onMove,
                onSlotSelect: (slot) => {
                  const held = columns.find(({ id }) => id === slot.resourceId);
                  setBooking({
                    startsAt: slot.start,
                    ...(held === undefined
                      ? {}
                      : drawn === "staff"
                        ? { staff: held.staff }
                        : { place: held.id }),
                  });
                },
              })}
          onEventOpen={(id) => setOpened(blockOf(id)?.id ?? null)}
          renderEvent={(event) => {
            const block = blockOf(event.id);
            return block === undefined ? (
              event.title
            ) : (
              // A short appointment draws the lines that fit; its hint has all of them.
              <span
                className="hd-practice-event"
                title={`${timeOf(block.startsAt)}–${timeOf(block.endsAt)} ${block.who}\n${block.serviceName}`}
              >
                <strong>{`${timeOf(block.startsAt)} ${block.who}`}</strong>
                <span>{block.serviceName}</span>
              </span>
            );
          }}
          isLoading={load.isLoading && data === null}
          error={load.error}
          onRetry={load.reload}
          testId="calendar-board"
        />
      </CalendarTabs>
      {opened !== null && (
        <VisitDrawer
          key={opened}
          id={opened}
          onClose={() => setOpened(null)}
          onChanged={changed}
        />
      )}
      {booking !== null && (
        <BookingDialog
          ask={booking}
          onClose={() => setBooking(null)}
          onBooked={() => {
            setBooking(null);
            changed();
          }}
        />
      )}
      {aside === "reminders" && (
        <RemindersDrawer onClose={() => setAside(null)} />
      )}
      {aside === "series" && (
        <SeriesDialog onClose={() => setAside(null)} onDone={changed} />
      )}
      {blocked !== null && (
        <ReasonDialog
          title="Yine de taşı"
          description={blocked.why}
          submitLabel="Yine de taşı"
          onClose={() => setBlocked(null)}
          onSubmit={async (reason) => {
            await move(blocked.move, reason);
            setBlocked(null);
          }}
        />
      )}
    </>
  );
};

/** Takvim › Kurallar: when the practice is open, and what an hour given up late costs. */
const CalendarRules = (): ReactElement => {
  const hours = useOpeningHours();
  const { lower } = useEngine();
  const grid = useNumberSettings([
    {
      key: "calendar.slotMinutes",
      label: "Randevu aralığı (dakika)",
      hint: "Takvimin çizgileri ve önerilen saatler bu aralıkla gider.",
      min: 5,
      max: 120,
      refusal: "5 ile 120 dakika arasında yazın.",
    },
  ]);
  const fees = useNumberSettings([
    {
      key: "calendar.cancelHours",
      label: "Kaç saat kala geç sayılır",
      min: 0,
      max: 720,
      refusal: "0 ile 720 saat arasında yazın.",
    },
    {
      key: "calendar.lateCancelFee",
      label: "Geç iptal ücreti",
      hint: "0 ise ücret yazılmaz.",
      kind: "money",
      min: 0,
      max: 10_000_000,
      refusal: "0,00 ile 100.000,00 TL arasında yazın.",
    },
    {
      key: "calendar.noShowFee",
      label: "Gelmedi ücreti",
      hint: "0 ise ücret yazılmaz.",
      kind: "money",
      min: 0,
      max: 10_000_000,
      refusal: "0,00 ile 100.000,00 TL arasında yazın.",
    },
  ]);
  return (
    <RulesPanel
      sections={[
        {
          id: "hours",
          label: "Çalışma saatleri",
          description: "Takvim ve uygun saatler bu saatlere göre çıkar.",
          ...hours,
        },
        { id: "grid", label: "Randevu aralığı", ...grid },
        {
          id: "fees",
          label: "Geç iptal ve gelmedi",
          description: `Kendisi iptal eden ya da gelmeyen ${lower("client.gen")} hesabına yazılır.`,
          ...fees,
        },
      ]}
    />
  );
};

const WAITING_TONES = {
  open: "warning",
  offered: "info",
  booked: "success",
  closed: "neutral",
} as const;

/**
 * The page on one of its tabs. The appointments stand in it too (`children`): one row of tabs, its
 * counts read in one place, so that nothing in it moves from one tab to the next.
 */
const CalendarTabs = ({
  tab,
  revision: outside = 0,
  add,
  children,
  ...page
}: {
  readonly tab: CalendarTab;
  /** Grows after an act on the appointments. */
  readonly revision?: number;
  /** The appointments' primary. */
  readonly add?: PanelTab["add"];
  /** The appointments, on their tab. */
  readonly children?: ReactNode;
} & Pick<
  ComponentProps<typeof ListScreen>,
  "actions" | "testId"
>): ReactElement => {
  const { call, lower, profile, term } = useEngine();
  const ref = useRefColumn();
  const tabs = useTabs();
  const sectorTabs = useSlots().calendarTabs ?? [];
  const [revision, setRevision] = useState(0);
  const [editing, setEditing] = useState<Row | "new" | null>(null);
  const [booking, setBooking] = useState<BookingAsk | null>(null);
  const changed = (): void => {
    setEditing(null);
    setBooking(null);
    setRevision((now) => now + 1);
  };
  const isOpen = (row: Row): boolean =>
    row["waitlist_status"] === "open" || row["waitlist_status"] === "offered";
  const named = (row: Row, key: string) => ({
    id: textOf(row, key) ?? "",
    name: textOf(row, `${key}_name`) ?? "",
  });
  return (
    <>
      <ListScreen
        {...page}
        title={term("page.calendar")}
        activeId={tab}
        routeOf={(id) => ({ view: "calendar", tab: id as CalendarTab })}
        revision={outside + revision}
        tabs={tabs.map(({ id, label }) =>
          id === "waitlist"
            ? listTab<Row>({
                id,
                label,
                source: "calendar.waitlist",
                filters: { status: ["open", "offered"] },
                noun: "istek",
                empty: "Boş saat bekleyen yok.",
                placeholder: "Ad",
                add: {
                  label: "Bekleyen ekle",
                  isNew: true,
                  onClick: () => setEditing("new"),
                },
                columns: [
                  {
                    ...ref("client", term("client"), "client"),
                    isAlwaysVisible: true,
                  },
                  ref("service", term("service"), "service"),
                  state("waitlist_status", WAITLIST_STATUSES, WAITING_TONES),
                  phone(),
                  dayColumn("wanted_from", "Bu günden"),
                  dayColumn("wanted_to", "Bu güne"),
                  ref("staff", term("staff"), "employee"),
                  text("note", "Not"),
                  {
                    key: "actions",
                    srLabel: "İşlemler",
                    isAlwaysVisible: true,
                    render: (row) =>
                      isOpen(row) ? (
                        <span className="hd-practice-actions">
                          <RowButton
                            label="Randevu ver"
                            onClick={() =>
                              setBooking({
                                client: named(row, "client"),
                                service: named(row, "service"),
                                staff: textOf(row, "staff"),
                                waitlist: row.id,
                                ...((textOf(row, "wanted_from") ?? "") >
                                todayIso()
                                  ? {
                                      startsAt: textOf(
                                        row,
                                        "wanted_from"
                                      ) as string,
                                    }
                                  : {}),
                              })
                            }
                          />
                          {/* The names in the row open their own pages. */}
                          <RowButton
                            label="Düzenle"
                            onClick={() => setEditing(row)}
                          />
                          <RowButton
                            label="Vazgeçti"
                            onClick={() =>
                              act(async () => {
                                await call("calendar.waitlist.close", {
                                  waitlist: row.id,
                                });
                                changed();
                              })
                            }
                          />
                        </span>
                      ) : null,
                  },
                ],
                onOpen: setEditing,
              })
            : (sectorTabs.find((each) => each.id === id) ?? {
                id,
                label,
                ...(id === "calendar" && add !== undefined ? { add } : {}),
                panel:
                  id === "calendar" ? (
                    children
                  ) : id === "places" ? (
                    <RecordListSettings<NamedRow>
                      record="resource"
                      label={term("resource.plural")}
                      addLabel={`Yeni ${lower("resource")}`}
                      emptyMessage={`Henüz ${lower("resource")} yok; randevuyla birlikte ayrılacak oda, ünite, cihaz ya da araç varsa ekleyin.`}
                      columns={[
                        nameColumn,
                        {
                          key: "resource_kind",
                          label: "Tür",
                          render: (row) => {
                            const kind = RESOURCE_KINDS.find(
                              ({ value }) => value === row["resource_kind"]
                            );
                            return kind === undefined
                              ? "–"
                              : profile.text(kind.label);
                          },
                        },
                        {
                          key: "capacity",
                          label: "Aynı anda",
                          isNumeric: true,
                          render: (row) => String(row["capacity"]),
                        },
                        {
                          key: "in_service",
                          label: "Kullanımda",
                          render: (row) =>
                            row["in_service"] === false ? "Hayır" : "Evet",
                        },
                      ]}
                    />
                  ) : id === "rules" ? (
                    <CalendarRules />
                  ) : null,
              })
        )}
      />
      {editing !== null && (
        <ProgramRecordDialog
          record="waitlist"
          fields={WAIT_FIELDS}
          title={editing === "new" ? "Bekleyen ekle" : "Bekleme isteği"}
          {...(editing === "new" ? {} : { row: editing })}
          onClose={() => setEditing(null)}
          onSaved={changed}
        />
      )}
      {booking !== null && (
        <BookingDialog
          ask={booking}
          onClose={() => setBooking(null)}
          onBooked={changed}
        />
      )}
    </>
  );
};

/** Takvim: the appointments, who waits for an hour, the places and the rules. */
const CalendarPage = ({
  date,
  tab = "calendar",
}: {
  readonly date?: string;
  readonly tab?: CalendarTab;
}): ReactElement =>
  tab === "calendar" ? (
    <Appointments {...(date === undefined ? {} : { date })} />
  ) : (
    <CalendarTabs tab={tab} />
  );

export { CalendarPage };
