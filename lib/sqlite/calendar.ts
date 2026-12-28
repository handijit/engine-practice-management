import { createStore } from "@handijitcom/data/sqlite";
import { instantToZonedTime } from "@handijitcom/date";
import {
  addMinutes,
  cancelledOnTime,
  minutesBetween,
} from "@handijitcom/domain-scheduling";
import type {
  ResourceUse,
  SlotSuggestion,
} from "@handijitcom/domain-scheduling";
import {
  PRACTICE_RECORD_TYPES,
  practiceError,
} from "@handijitcom/engine-practice-management";

import { needFile } from "./client";
import { PRACTICE_TABLE } from "./schema";
import type { PracticeWorld } from "./world";
import { noteOf } from "./input";

type AppointmentStatus =
  "arrived" | "cancelled" | "confirmed" | "done" | "no_show" | "planned";
type AppointmentKind = "home_visit" | "normal" | "overnight";

/** An appointment with its time, whichever of the calendar's records keeps it. */
type Visit = {
  readonly id: string;
  readonly version: number;
  /** One client's appointment, or a group's session. */
  readonly isGroup: boolean;
  readonly sourceId: string;
  readonly client: string | null;
  readonly group: string | null;
  readonly service: string;
  readonly planItem: string | null;
  readonly kind: AppointmentKind;
  readonly address: string;
  readonly confirmedAt: string | null;
  readonly cancelClass: "late" | "on_time" | null;
  /** Why nobody came, or in a group why somebody did not, by the file's id (`who` for one person). */
  readonly absences: Readonly<Record<string, string>>;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly status: AppointmentStatus;
  readonly note: string;
  readonly cancelReason: string;
  readonly overrideReason: string;
  readonly resources: readonly ResourceUse[];
};

type Booking = {
  /** The appointment that changes; null for a new one. */
  readonly appointment?: string | null | undefined;
  readonly client?: string | null | undefined;
  readonly group?: string | null | undefined;
  readonly service: string;
  readonly planItem?: string | null | undefined;
  readonly startsAt: string;
  /** An overnight stay's own end; any other's is worked out from the service's time. */
  readonly endsAt?: string | null | undefined;
  readonly minutes?: number | null | undefined;
  readonly staff?: string | null | undefined;
  /** Rooms, units, devices and further staff, by resource id. */
  readonly resources?: readonly string[] | undefined;
  readonly kind?: AppointmentKind | undefined;
  readonly address?: string | undefined;
  readonly note?: string | undefined;
  /** The request of the waiting list it answers. */
  readonly waitlist?: string | null | undefined;
  /** The row of Takip it answers. */
  readonly followup?: string | null | undefined;
  /** Why it is written over a conflict; refused with the conflicts without it. */
  readonly override?: string | null | undefined;
};

type SlotQuestion = {
  readonly service: string;
  readonly from: string;
  readonly to: string;
  readonly client?: string | null | undefined;
  readonly staff?: string | null | undefined;
  readonly resources?: readonly string[] | undefined;
  /** The kinds of place it needs one of ("unit"). */
  readonly kinds?: readonly string[] | undefined;
  readonly minutes?: number | null | undefined;
  readonly limit?: number | undefined;
  /** The appointment being moved: what it holds itself does not count. */
  readonly appointment?: string | null | undefined;
};

/** The appointments' rules, for the operations and for the modules that stand on them. */
type PracticeCalendar = {
  readonly visit: (id: string) => Visit;
  readonly book: (booking: Booking) => string;
  readonly move: (
    id: string,
    to: {
      readonly startsAt: string;
      readonly endsAt?: string | null | undefined;
      readonly staff?: string | null | undefined;
      readonly resources?: readonly string[] | undefined;
      readonly override?: string | null | undefined;
    }
  ) => void;
  readonly confirm: (id: string) => void;
  /** Who did not come is marked; `client` names one of a group. */
  readonly arrive: (id: string, clientId?: string | null) => void;
  readonly finish: (id: string) => void;
  /** An overnight stay is over: its place is free from now on, and its nights are charged. */
  readonly leave: (id: string, nights: number) => void;
  /** Takes "geldi", "yapıldı" or "gelmedi" back to a planned appointment. */
  readonly reopen: (id: string) => void;
  readonly noShow: (
    id: string,
    clientId?: string | null,
    reason?: string
  ) => void;
  /** Puts a cancelled appointment back at its own hour; refused while another one holds it. */
  readonly restore: (id: string) => void;
  /** Takes away one that was written by mistake, with whatever was charged for it. */
  readonly remove: (id: string) => void;
  readonly cancel: (
    id: string,
    how: { readonly reason: string; readonly by: "client" | "practice" }
  ) => "late" | "on_time";
  /** The hours to come of one person by day, still kept or given up with a reason. */
  readonly ahead: (client: string) => readonly Visit[];
  readonly suggest: (question: SlotQuestion) => SlotSuggestion[];
  /** The staff's column in the calendar; refuses someone who left. */
  readonly resourceOf: (staffId: string) => string;
  /** The member files of a group, with the card each is marked by. */
  readonly membersOf: (
    groupId: string
  ) => readonly { readonly client: string; readonly contact: string }[];
  /** The company's clock now, as the calendar writes time. */
  readonly nowWall: () => string;
};

/** How long a booking looks for a free hour in one question. */
const GRID_MINUTES = 5;
/** The longest an appointment lasts: the board looks no further back for one still going on. */
const MAX_STAY_DAYS = 90;
const GROUP_TYPE = "practice.client_group";
const APPOINTMENT_TYPE = "scheduling.appointment";
const SESSION_TYPE = "scheduling.session";

/** Where the calendar keeps an appointment's time: one client's, or a group's session. */
const VISIT_JOINS = `LEFT JOIN scheduling_appointment s
    ON t.source_type = '${APPOINTMENT_TYPE}' AND s.id = t.source_id
  LEFT JOIN scheduling_session n
    ON t.source_type = '${SESSION_TYPE}' AND n.id = t.source_id`;
const STARTS_AT = "COALESCE(s.starts_at, n.starts_at)";
/** A session keeps how long it lasts, an appointment when it ends. */
const sessionEnd = (row: string): string =>
  `strftime('%Y-%m-%dT%H:%M', ${row}.starts_at, '+' || ${row}.duration_min || ' minutes')`;
const ENDS_AT = `COALESCE(s.ends_at, ${sessionEnd("n")})`;
const STATUS_SQL = `CASE COALESCE(s.status, n.status)
    WHEN 'booked' THEN CASE WHEN t.confirmed_at IS NULL THEN 'planned' ELSE 'confirmed' END
    WHEN 'planned' THEN CASE WHEN t.confirmed_at IS NULL THEN 'planned' ELSE 'confirmed' END
    ELSE COALESCE(s.status, n.status) END`;

const createCalendar = ({
  clock,
  data,
  hooks,
  services,
  settings,
}: Pick<
  PracticeWorld,
  "clock" | "data" | "hooks" | "services" | "settings"
>): PracticeCalendar => {
  const { employee, plan, scheduling } = services;
  const { appointments, attendance, sessions } = scheduling;
  const table = createStore(data, PRACTICE_TABLE.appointment);
  const waiting = createStore(data, PRACTICE_TABLE.waitlist);

  const nowWall = (): string => {
    const { date, time } = instantToZonedTime(new Date(clock.now()));
    return `${date}T${time.slice(0, 5)}`;
  };

  const visit = (id: string): Visit => {
    const row = table.get(id);
    if (row === undefined)
      throw practiceError("NOT_FOUND", "Randevu bulunamadı.");
    const isGroup = row["source_type"] === SESSION_TYPE;
    const sourceId = row["source_id"] as string;
    const kept = isGroup ? sessions.get(sourceId) : appointments.get(sourceId);
    const isOpen = kept.status === "booked" || kept.status === "planned";
    return {
      id,
      version: row["version"] as number,
      isGroup,
      sourceId,
      client: row["client_id"] as string | null,
      group: row["group_id"] as string | null,
      service: row["service_id"] as string,
      planItem: row["plan_item_id"] as string | null,
      kind: row["kind"] as AppointmentKind,
      address: row["address"] as string,
      confirmedAt: row["confirmed_at"] as string | null,
      cancelClass: row["cancel_class"] as Visit["cancelClass"],
      absences: JSON.parse(row["absences_json"] as string) as Visit["absences"],
      startsAt: kept.startsAt,
      endsAt: kept.endsAt,
      status: isOpen
        ? row["confirmed_at"] === null
          ? "planned"
          : "confirmed"
        : (kept.status as AppointmentStatus),
      note: kept.note ?? "",
      cancelReason: kept.cancelReason ?? "",
      overrideReason: kept.overrideReason ?? "",
      resources: kept.resources,
    };
  };
  const needOpen = (id: string): Visit => {
    const found = visit(id);
    if (found.status !== "planned" && found.status !== "confirmed")
      throw practiceError(
        "WRONG_STATUS",
        "Gelinmiş, kapanmış ya da iptal edilmiş randevu değiştirilmez."
      );
    return found;
  };

  const resourceOf = (staffId: string): string => {
    const card = employee.staff.get(staffId as never);
    if (card === null)
      throw practiceError("NOT_FOUND", "Uzman bulunamadı.", "staff");
    if (card.status !== "active")
      throw practiceError(
        "INVALID",
        `${card.name} artık çalışmıyor; başka birini seçin.`,
        "staff"
      );
    // Everybody of the staff has a column from the day their card is written.
    return (plan.ofPerson(staffId) as { id: string }).id;
  };

  const serviceOf = (
    serviceId: string
  ): { readonly duration: number; readonly prep: number } => {
    const row = data.db
      .prepare(
        "SELECT duration_min AS duration, prep_min AS prep FROM practice_service WHERE id = ? AND deleted_at IS NULL"
      )
      .get(serviceId) as { duration: number; prep: number } | undefined;
    if (row === undefined)
      throw practiceError("NOT_FOUND", "Hizmet bulunamadı.", "service");
    return row;
  };

  /** What it holds: the room is aired after it, or the person is, when there is no room. */
  const usesOf = (
    staffId: string | null,
    places: readonly string[],
    prep: number
  ): ResourceUse[] => {
    const person = staffId === null ? [] : [resourceOf(staffId)];
    const ids = [...new Set([...person, ...places])];
    if (ids.length === 0)
      throw practiceError("INVALID", "Kimin ya da nerenin randevusu?", "staff");
    return ids.map((resourceId) => ({
      resourceId: resourceId as ResourceUse["resourceId"],
      quantity: 1,
      ...(prep > 0 && (places.length === 0 || !person.includes(resourceId))
        ? { prepMin: prep }
        : {}),
    }));
  };

  const membersOf: PracticeCalendar["membersOf"] = (groupId) =>
    data.db
      .prepare(
        `SELECT m.client_id AS client, c.contact_id AS contact
         FROM practice_client_group_member m JOIN practice_client c ON c.id = m.client_id
         WHERE m.group_id = ? AND m.deleted_at IS NULL AND m.left_on IS NULL
           AND c.deleted_at IS NULL ORDER BY c.display_name_sort, c.id`
      )
      .all(groupId) as { client: string; contact: string }[];

  /** A client is in one place at a time; a second booking in the hour is said, then allowed. */
  const busyOf = (
    clientId: string,
    except: string | null
  ): { startsAt: string; endsAt: string }[] =>
    data.db
      .prepare(
        `SELECT s.starts_at AS startsAt, s.ends_at AS endsAt FROM practice_appointment t
         JOIN scheduling_appointment s ON s.id = t.source_id
         WHERE t.client_id = ? AND t.id <> ? AND t.deleted_at IS NULL
           AND s.status IN ('booked','arrived') AND s.ends_at > ?`
      )
      .all(clientId, except ?? "", nowWall()) as {
      startsAt: string;
      endsAt: string;
    }[];

  const checkClient = (
    clientId: string,
    startsAt: string,
    endsAt: string,
    except: string | null,
    override: string | null
  ): void => {
    const { status } = createStore(data, PRACTICE_TABLE.client).require(
      needFile({ data }, clientId).id
    );
    if (status === "deceased")
      throw practiceError(
        "BLOCKED",
        "Vefat etmiş kişinin dosyasına randevu verilmez.",
        "client"
      );
    const meets = busyOf(clientId, except).find(
      (busy) => busy.startsAt < endsAt && busy.endsAt > startsAt
    );
    if (meets !== undefined && override === null)
      throw practiceError(
        "CONFLICT",
        `Aynı kişinin ${meets.startsAt.slice(11)}–${meets.endsAt.slice(11)} arasında başka randevusu var.`
      );
  };

  const written = (override: string | null) =>
    override === null ? {} : { override: { reason: override } };

  /** Writes the time and what it holds, and answers the record that keeps them. */
  const schedule = (
    previous: Visit | null,
    {
      client,
      group,
      startsAt,
      endsAt,
      resources,
      note,
      override,
    }: {
      readonly client: string | null;
      readonly group: string | null;
      readonly startsAt: string;
      readonly endsAt: string;
      readonly resources: readonly ResourceUse[];
      readonly note: string;
      readonly override: string | null;
    }
  ): string => {
    if (group !== null) {
      const session = sessions.save(
        {
          ...(previous === null
            ? {}
            : {
                id: previous.sourceId,
                version: sessions.get(previous.sourceId).version,
              }),
          kind: "group",
          groupType: GROUP_TYPE,
          groupId: group,
          startsAt,
          durationMin: minutesBetween(startsAt, endsAt),
          resources,
          note: noteOf(note),
        },
        written(override)
      );
      const enrolled = new Set(
        attendance.list(session.id).map(({ contactId }) => contactId)
      );
      for (const { contact } of membersOf(group))
        if (!enrolled.has(contact)) attendance.enroll(session.id, contact);
      return session.id;
    }
    const clientId = client as string;
    return appointments.save(
      {
        ...(previous === null
          ? {}
          : {
              id: previous.sourceId,
              version: appointments.get(previous.sourceId).version,
            }),
        startsAt,
        endsAt,
        resources,
        subjectType: PRACTICE_RECORD_TYPES.client,
        subjectId: clientId,
        accountId: needFile({ data }, clientId).account_id,
        note: noteOf(note),
      },
      written(override)
    ).id;
  };

  const checkPlanItem = (
    itemId: string,
    clientId: string | null,
    serviceId: string
  ): void => {
    const item = data.db
      .prepare(
        `SELECT i.status AS status, i.service_id AS service, p.client_id AS client
         FROM practice_plan_item i JOIN practice_plan p ON p.id = i.plan_id
         WHERE i.id = ? AND i.deleted_at IS NULL`
      )
      .get(itemId) as
      { status: string; service: string; client: string } | undefined;
    if (item === undefined || item.client !== clientId)
      throw practiceError("INVALID", "Plan kalemi bu dosyanın değil.");
    if (item.service !== serviceId)
      throw practiceError(
        "INVALID",
        "Randevunun hizmeti plan kalemininkiyle aynı olmalı.",
        "service"
      );
    if (item.status !== "accepted" && item.status !== "in_progress")
      throw practiceError(
        "WRONG_STATUS",
        "Yalnız kabul edilmiş, bitmemiş kaleme randevu verilir."
      );
  };

  const book: PracticeCalendar["book"] = ({
    appointment = null,
    client = null,
    group = null,
    service,
    planItem = null,
    startsAt,
    endsAt = null,
    minutes = null,
    staff = null,
    resources = [],
    kind = "normal",
    address = "",
    note = "",
    waitlist = null,
    followup = null,
    override = null,
  }) => {
    if ((client === null) === (group === null))
      throw practiceError(
        "INVALID",
        "Kime randevu verileceğini seçin.",
        "client"
      );
    const previous = appointment === null ? null : needOpen(appointment);
    if (previous !== null && previous.group !== group)
      throw practiceError(
        "INVALID",
        "Grubun randevusu başkasına geçmez; bunu iptal edip yenisini verin.",
        "client"
      );
    const giver = previous?.client ?? null;
    const isReassigned = giver !== null && giver !== client;
    if (kind === "home_visit" && address.trim() === "")
      throw practiceError(
        "INVALID",
        "Ev ziyaretinin adresini yazın.",
        "address"
      );
    if (kind === "overnight" && endsAt === null)
      throw practiceError(
        "INVALID",
        "Çıkış gününü ve saatini yazın.",
        "endsAt"
      );
    const { duration, prep } = serviceOf(service);
    const end = endsAt ?? addMinutes(startsAt, minutes ?? duration);
    if (end <= startsAt)
      throw practiceError(
        "INVALID",
        "Bitiş başlangıçtan sonra olmalı.",
        "endsAt"
      );
    if (minutesBetween(startsAt, end) > MAX_STAY_DAYS * 1440)
      throw practiceError(
        "INVALID",
        `Bir kayıt en çok ${String(MAX_STAY_DAYS)} gün sürer.`,
        "endsAt"
      );
    if (planItem !== null && planItem !== previous?.planItem)
      checkPlanItem(planItem, client, service);
    if (client !== null)
      checkClient(client, startsAt, end, appointment, override);
    const sourceId = schedule(previous, {
      client,
      group,
      startsAt,
      endsAt: end,
      resources: usesOf(staff, resources, prep),
      note: note.trim(),
      override,
    });
    const values = {
      service_id: service,
      ...(isReassigned ? { client_id: client } : {}),
      plan_item_id: planItem,
      kind,
      address: address.trim(),
      // Another hour is another promise: it is confirmed again.
      confirmed_at:
        previous?.startsAt === startsAt ? previous.confirmedAt : null,
      ...(previous === null || previous.startsAt === startsAt
        ? {}
        : { reminded_json: {} }),
    };
    const id = (
      previous === null
        ? table.insert({
            ...values,
            source_type: group === null ? APPOINTMENT_TYPE : SESSION_TYPE,
            source_id: sourceId,
            client_id: client,
            group_id: group,
          })
        : table.update(previous.id, previous.version, values)
    )["id"] as string;
    if (waitlist !== null)
      waiting.update(waitlist, waiting.require(waitlist)["version"] as number, {
        status: "booked",
        appointment_id: id,
      });
    if (isReassigned)
      hooks.events.emit({
        type: "practice.appointment.reassigned",
        appointmentId: id,
        from: giver,
        to: client as string,
        startsAt,
      });
    if (previous === null)
      hooks.events.emit({
        type: "practice.appointment.booked",
        appointmentId: id,
        clientIds:
          client === null
            ? membersOf(group as string).map((member) => member.client)
            : [client],
        startsAt,
        followup,
      });
    return id;
  };

  /** The staff among what it holds, and the rest. */
  const holdersOf = (found: Visit) => {
    const people = new Map(
      found.resources.flatMap(({ resourceId }) => {
        const { subjectId, subjectType } = scheduling.resources.get(resourceId);
        return subjectType === PRACTICE_RECORD_TYPES.staff
          ? [[resourceId as string, subjectId as string] as const]
          : [];
      })
    );
    const [first] = people;
    return {
      staff: first?.[1] ?? null,
      others: found.resources
        .map(({ resourceId }) => resourceId as string)
        .filter((resourceId) => resourceId !== first?.[0]),
    };
  };

  const move: PracticeCalendar["move"] = (
    id,
    { startsAt, endsAt = null, staff, resources, override = null }
  ) => {
    const found = needOpen(id);
    const holders = holdersOf(found);
    book({
      appointment: id,
      client: found.client,
      group: found.group,
      service: found.service,
      planItem: found.planItem,
      startsAt,
      endsAt:
        endsAt ??
        addMinutes(startsAt, minutesBetween(found.startsAt, found.endsAt)),
      staff: staff === undefined ? holders.staff : staff,
      resources: resources ?? holders.others,
      kind: found.kind,
      address: found.address,
      note: found.note,
      override,
    });
    if (found.startsAt !== startsAt)
      hooks.events.emit({
        type: "practice.appointment.moved",
        appointmentId: id,
        from: found.startsAt,
        to: startsAt,
      });
  };

  const confirm: PracticeCalendar["confirm"] = (id) => {
    const found = needOpen(id);
    // A fitting is not promised before the laboratory's work is back.
    if (
      data.db
        .prepare(
          `SELECT 1 FROM practice_lab_order WHERE trial_appointment_id = ?
            AND deleted_at IS NULL AND status IN ('sent','rework') LIMIT 1`
        )
        .get(id) !== undefined
    )
      throw practiceError(
        "BLOCKED",
        "Laboratuvar işi dönmedi; iş gelince onaylayın."
      );
    table.update(id, found.version, {
      confirmed_at: new Date(clock.now()).toISOString(),
    });
  };

  const contactIn = (found: Visit, clientId: string | null): string => {
    const member = membersOf(found.group as string).find(
      ({ client }) => client === clientId
    );
    if (member === undefined)
      throw practiceError("INVALID", "Gruptan bir kişi seçin.", "client");
    return member.contact;
  };
  const setStatus = (
    found: Visit,
    status: "arrived" | "booked" | "done" | "no_show"
  ): void => {
    appointments.setStatus(
      found.sourceId,
      appointments.get(found.sourceId).version,
      status
    );
  };

  /** Keeps why a file did not come; empty when it came after all. */
  const sayAbsence = (
    found: Visit,
    clientId: string | null,
    reason: string
  ): void => {
    const file = found.isGroup ? (clientId as string) : "who";
    const { [file]: before = "", ...others } = found.absences;
    if (before === reason) return;
    table.update(found.id, found.version, {
      absences_json: reason === "" ? others : { ...others, [file]: reason },
    });
  };

  const arrive: PracticeCalendar["arrive"] = (id, clientId = null) => {
    const found = visit(id);
    if (found.isGroup) {
      if (found.status === "cancelled")
        throw practiceError("WRONG_STATUS", "Bu randevu iptal edilmiş.");
      attendance.mark(
        found.sourceId,
        contactIn(found, clientId),
        "present",
        "manual"
      );
      sayAbsence(found, clientId, "");
      hooks.events.emit({
        type: "practice.appointment.no_show_undone",
        appointmentId: id,
        member: clientId,
      });
      return;
    }
    if (found.status === "arrived") return;
    needOpen(id);
    setStatus(found, "arrived");
    hooks.events.emit({
      type: "practice.appointment.arrived",
      appointmentId: id,
    });
  };

  const finish: PracticeCalendar["finish"] = (id) => {
    const found = visit(id);
    if (found.status === "done") return;
    if (found.status === "cancelled" || found.status === "no_show")
      throw practiceError(
        "WRONG_STATUS",
        "Gelinmemiş ya da iptal edilmiş randevu yapılmış sayılmaz."
      );
    if (found.kind === "overnight")
      throw practiceError("WRONG_STATUS", "Gece kalış “Çıkış yap” ile biter.");
    if (found.isGroup) attendance.close(found.sourceId);
    else setStatus(found, "done");
  };

  const leave: PracticeCalendar["leave"] = (id, nights) => {
    const found = visit(id);
    if (found.kind !== "overnight" || found.client === null)
      throw practiceError("WRONG_STATUS", "Bu kayıt gece kalış değil.");
    if (found.status !== "arrived")
      throw practiceError(
        "WRONG_STATUS",
        "Çıkış yapmak için önce “Geldi” işaretlenmiş olmalı."
      );
    const now = nowWall();
    // Gone before its time, it leaves its place to the next one.
    if (now > found.startsAt && now < found.endsAt) {
      const held = appointments.get(found.sourceId);
      appointments.save({ ...held, endsAt: now }, written("Erken çıkış"));
    }
    setStatus(found, "done");
    hooks.events.emit({
      type: "practice.stay.ended",
      appointmentId: id,
      clientId: found.client,
      service: found.service,
      nights,
      on: now.slice(0, 10),
    });
  };

  const reopen: PracticeCalendar["reopen"] = (id) => {
    const found = visit(id);
    if (found.isGroup || !["arrived", "done", "no_show"].includes(found.status))
      throw practiceError(
        "WRONG_STATUS",
        "Bu randevu geri alınacak durumda değil."
      );
    setStatus(found, "booked");
    sayAbsence(found, null, "");
    if (found.status === "no_show")
      hooks.events.emit({
        type: "practice.appointment.no_show_undone",
        appointmentId: id,
        member: null,
      });
    if (found.status === "done" && found.kind === "overnight")
      hooks.events.emit({ type: "practice.stay.reopened", appointmentId: id });
  };

  const noShow: PracticeCalendar["noShow"] = (
    id,
    clientId = null,
    reason = ""
  ) => {
    const found = visit(id);
    if (found.startsAt > nowWall())
      throw practiceError(
        "WRONG_STATUS",
        "Saati gelmemiş randevuya “Gelmedi” denmez."
      );
    if (found.isGroup)
      attendance.mark(
        found.sourceId,
        contactIn(found, clientId),
        "absent",
        "manual"
      );
    else {
      needOpen(id);
      setStatus(found, "no_show");
    }
    sayAbsence(found, clientId, reason);
    hooks.events.emit({
      type: "practice.appointment.no_show",
      appointmentId: id,
      clientId: found.client ?? (clientId as string),
      on: found.startsAt.slice(0, 10),
    });
  };

  const peopleOf = ({ client, group }: Visit): readonly string[] =>
    client === null
      ? membersOf(group as string).map(({ client: member }) => member)
      : [client];

  const cancel: PracticeCalendar["cancel"] = (id, { reason, by }) => {
    const found = needOpen(id);
    const hours = settings.read("calendar.cancelHours") as number;
    const cancelClass =
      by === "practice" ||
      cancelledOnTime(found.startsAt, nowWall(), hours * 60)
        ? "on_time"
        : "late";
    if (found.isGroup) sessions.cancel(found.sourceId, reason);
    else appointments.cancel(found.sourceId, reason);
    table.update(id, found.version, { cancel_class: cancelClass });
    hooks.events.emit({
      type: "practice.appointment.cancelled",
      appointmentId: id,
      clientIds: peopleOf(found),
      cancelClass,
      on: found.startsAt.slice(0, 10),
    });
    return cancelClass;
  };

  const toCome = data.db.prepare(
    `SELECT t.id FROM practice_appointment t
     JOIN scheduling_appointment s ON s.id = t.source_id
     WHERE t.client_id = ? AND t.deleted_at IS NULL AND s.starts_at > ?
     ORDER BY s.starts_at, t.id`
  );
  const ahead: PracticeCalendar["ahead"] = (client) =>
    (toCome.all(client, nowWall()) as { id: string }[]).map((row) =>
      visit(row.id)
    );

  const restore: PracticeCalendar["restore"] = (id) => {
    const found = visit(id);
    if (found.status !== "cancelled")
      throw practiceError("WRONG_STATUS", "Bu randevu iptal edilmemiş.");
    if (found.isGroup)
      sessions.reopen(found.sourceId, sessions.get(found.sourceId).version);
    else
      appointments.reopen(
        found.sourceId,
        appointments.get(found.sourceId).version
      );
    table.update(id, found.version, { cancel_class: null });
    hooks.events.emit({
      type: "practice.appointment.restored",
      appointmentId: id,
      clientIds: peopleOf(found),
      startsAt: found.startsAt,
    });
  };

  const remove: PracticeCalendar["remove"] = (id) => {
    const found = visit(id);
    if (found.isGroup || found.status === "arrived" || found.status === "done")
      throw practiceError(
        "WRONG_STATUS",
        "Gelinmiş randevu silinmez; önce “Geldi” işaretini kaldırın."
      );
    const people = peopleOf(found);
    // What a late cancellation or an absence cost goes with it, and who was to come is called again.
    hooks.events.emit(
      found.status === "no_show"
        ? {
            type: "practice.appointment.no_show_undone",
            appointmentId: id,
            member: null,
          }
        : {
            type: "practice.appointment.restored",
            appointmentId: id,
            clientIds: people,
            startsAt: found.startsAt,
          }
    );
    hooks.events.emit({
      type: "practice.appointment.cancelled",
      appointmentId: id,
      clientIds: people,
      cancelClass: "on_time",
      on: found.startsAt.slice(0, 10),
    });
    table.remove(id, found.version);
    appointments.remove(
      found.sourceId,
      appointments.get(found.sourceId).version
    );
  };

  const suggest: PracticeCalendar["suggest"] = ({
    service,
    from,
    to,
    client = null,
    staff = null,
    resources = [],
    kinds = [],
    minutes = null,
    limit = 10,
    appointment = null,
  }) => {
    const { duration, prep } = serviceOf(service);
    const now = nowWall();
    const over = Number(now.slice(14)) % GRID_MINUTES;
    const next = over === 0 ? now : addMinutes(now, GRID_MINUTES - over);
    const first = from <= next.slice(0, 10) ? next : `${from}T00:00`;
    const last = `${to}T23:59`;
    if (first >= last) return [];
    const usual =
      client === null
        ? null
        : (createStore(data, PRACTICE_TABLE.client).require(client)[
            "primary_staff_id"
          ] as string | null);
    const usualColumn = usual === null ? undefined : plan.ofPerson(usual)?.id;
    return scheduling.slots.suggest({
      steps: [
        {
          minutes: minutes ?? duration,
          needs: [
            staff === null
              ? { kind: "person", prepMin: kinds.length === 0 ? prep : 0 }
              : { resourceIds: [resourceOf(staff)] },
            ...resources.map((resourceId) => ({
              resourceIds: [resourceId],
              prepMin: prep,
            })),
            ...kinds.map((kind) => ({ kind, prepMin: prep })),
          ],
        },
      ],
      from: first,
      to: last,
      limit,
      gridMin: settings.read("calendar.slotMinutes") as number,
      ...(usualColumn === undefined ? {} : { preferred: [usualColumn] }),
      ...(client === null ? {} : { customerBusy: busyOf(client, appointment) }),
      ...(appointment === null
        ? {}
        : {
            owner: {
              type: visit(appointment).isGroup
                ? SESSION_TYPE
                : APPOINTMENT_TYPE,
              id: visit(appointment).sourceId,
            },
          }),
    });
  };

  return {
    visit,
    book,
    move,
    confirm,
    arrive,
    finish,
    leave,
    reopen,
    noShow,
    cancel,
    remove,
    restore,
    ahead,
    suggest,
    resourceOf,
    membersOf,
    nowWall,
  };
};

export type {
  AppointmentStatus,
  Booking,
  PracticeCalendar,
  SlotQuestion,
  Visit,
};
export {
  APPOINTMENT_TYPE,
  createCalendar,
  ENDS_AT,
  GROUP_TYPE,
  MAX_STAY_DAYS,
  sessionEnd,
  SESSION_TYPE,
  STARTS_AT,
  STATUS_SQL,
  VISIT_JOINS,
};
