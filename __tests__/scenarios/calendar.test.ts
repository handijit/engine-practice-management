import { describe, expect, test } from "vitest";

import { DAY, openPractice } from "../support/practice";
import type { Practice, Row, Values } from "../support/practice";

const at = (time: string, day = "2026-12-23"): string => `${day}T${time}`;

type Open = {
  readonly status: string;
  readonly statusLabel: string;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly confirmedAt: string | null;
  readonly overrideReason: string;
  readonly holds: { id: string; staff: string | null; name: string }[];
  readonly members: { client: string; name: string; mark: string }[];
  readonly fileNo: string | null;
  readonly who: string;
};

/** A clinic with a doctor, a room and a thirty-minute examination. */
const openClinic = (options: Parameters<typeof openPractice>[0] = {}) => {
  const practice = openPractice(options);
  const doctor = practice.employee("Dr. Elif Kaya");
  const room = practice.add("calendar.resource", { name: "Oda 1" });
  const service = practice.add("services.service", {
    name: "Muayene",
    sale_price: 10_000_000,
    vat_rate: 1000,
    duration: 30,
  });
  const ayse = practice.client("Ayşe Demir");
  const book = (values: Values): string =>
    practice.call<{ id: string }>("calendar.book", {
      client: ayse.id,
      service: service.id,
      staff: doctor.id,
      startsAt: at("10:00"),
      ...values,
    }).id;
  const open = (appointment: string): Open =>
    practice.call<Open>("calendar.open", { appointment });
  return { ...practice, doctor, room, service, ayse, book, open };
};
const refused = (practice: Practice, channel: string, input: unknown): string =>
  practice.refusal(channel, input as never) as string;

describe("an appointment", () => {
  test("holds its people and places, by the service's time", () => {
    const clinic = openClinic();
    const id = clinic.book({ resources: [clinic.room.id] });
    expect(clinic.open(id)).toMatchObject({
      status: "planned",
      statusLabel: "Onay bekliyor",
      startsAt: at("10:00"),
      endsAt: at("10:30"),
      who: "Ayşe Demir",
      members: [],
    });
    expect(
      clinic
        .open(id)
        .holds.map(({ name }) => name)
        .sort()
    ).toEqual(["Dr. Elif Kaya", "Oda 1"]);
  });

  test("does not meet another of the same person or place, unless it says why", () => {
    const clinic = openClinic();
    clinic.book({ resources: [clinic.room.id] });
    const other = clinic.client("Mehmet Ak");
    const hour = {
      client: other.id,
      service: clinic.service.id,
      staff: clinic.doctor.id,
      startsAt: at("10:15"),
    };
    expect(refused(clinic, "calendar.book", hour)).toBe("CONFLICT");
    const second = clinic.employee("Dr. Can Er");
    expect(
      refused(clinic, "calendar.book", {
        ...hour,
        staff: second.id,
        resources: [clinic.room.id],
      })
    ).toBe("CONFLICT");
    const forced = clinic.book({ ...hour, override: "Acil" });
    expect(clinic.open(forced).overrideReason).toBe("Acil");
    // The file itself is in one place at a time.
    expect(
      refused(clinic, "calendar.book", {
        ...hour,
        client: clinic.ayse.id,
        staff: second.id,
      })
    ).toBe("CONFLICT");
  });

  test("asks for what it cannot be without", () => {
    const clinic = openClinic();
    const base = { service: clinic.service.id, startsAt: at("10:00") };
    const who = { ...base, client: clinic.ayse.id };
    const wrong: Values[] = [
      base,
      { ...who, staff: clinic.doctor.id, kind: "home_visit" },
      { ...who, staff: clinic.doctor.id, kind: "overnight" },
      { ...who, staff: clinic.doctor.id, endsAt: at("09:00") },
      { ...who, staff: clinic.doctor.id, planItem: "yok" },
    ];
    for (const input of wrong)
      expect(refused(clinic, "calendar.book", input)).toBe("INVALID");
    for (const input of [
      { ...who, staff: "yok" },
      { ...who, staff: clinic.doctor.id, service: "yok" },
    ])
      expect(refused(clinic, "calendar.book", input)).toBe("NOT_FOUND");
    expect(refused(clinic, "calendar.open", { appointment: "yok" })).toBe(
      "NOT_FOUND"
    );
    clinic.change("party.client", clinic.ayse, {
      client_status: "deceased",
    });
    expect(
      refused(clinic, "calendar.book", { ...who, staff: clinic.doctor.id })
    ).toBe("BLOCKED");
  });

  test("is confirmed, and confirmed again after it moves", () => {
    const clinic = openClinic();
    const id = clinic.book({ note: "Aç gelsin" });
    clinic.call("calendar.confirm", { appointment: id });
    expect(clinic.open(id).status).toBe("confirmed");
    clinic.call("calendar.book", {
      appointment: id,
      client: clinic.ayse.id,
      service: clinic.service.id,
      staff: clinic.doctor.id,
      startsAt: at("10:00"),
      minutes: 45,
    });
    expect(clinic.open(id)).toMatchObject({
      status: "confirmed",
      endsAt: at("10:45"),
    });
    clinic.call("calendar.move", { appointment: id, startsAt: at("14:00") });
    expect(clinic.open(id)).toMatchObject({
      status: "planned",
      startsAt: at("14:00"),
      endsAt: at("14:45"),
    });
    expect(clinic.open(id).holds).toHaveLength(1);
    // Only its places change.
    clinic.call("calendar.move", {
      appointment: id,
      startsAt: at("14:00"),
      staff: null,
      resources: [clinic.room.id],
    });
    expect(clinic.open(id).holds.map(({ name }) => name)).toEqual(["Oda 1"]);
    const other = clinic.client("Başka Biri").id;
    clinic.call("calendar.book", {
      appointment: id,
      client: other,
      service: clinic.service.id,
      staff: clinic.doctor.id,
      startsAt: at("15:00"),
    });
    expect(clinic.get("calendar.appointment", id)["client"]).toBe(other);
  });

  test("goes through its day and can be taken back", () => {
    const clinic = openClinic();
    const id = clinic.book({});
    expect(refused(clinic, "calendar.noShow", { appointment: id })).toBe(
      "WRONG_STATUS"
    );
    expect(refused(clinic, "calendar.reopen", { appointment: id })).toBe(
      "WRONG_STATUS"
    );
    clinic.later(1);
    clinic.call("calendar.arrive", { appointment: id });
    clinic.call("calendar.arrive", { appointment: id });
    expect(clinic.open(id).status).toBe("arrived");
    expect(
      refused(clinic, "calendar.move", {
        appointment: id,
        startsAt: at("16:00"),
      })
    ).toBe("WRONG_STATUS");
    clinic.call("calendar.finish", { appointment: id });
    clinic.call("calendar.finish", { appointment: id });
    expect(clinic.open(id).status).toBe("done");
    clinic.call("calendar.reopen", { appointment: id });
    clinic.later(1);
    clinic.call("calendar.noShow", { appointment: id });
    expect(clinic.open(id).statusLabel).toBe("Gelmedi");
    expect(refused(clinic, "calendar.finish", { appointment: id })).toBe(
      "WRONG_STATUS"
    );
    const summary = clinic.call<{ noShows: number }>("party.open", {
      client: clinic.ayse.id,
    });
    expect(JSON.stringify(summary)).toContain('"noShows":1');
    clinic.call("calendar.reopen", { appointment: id });
    expect(clinic.open(id).status).toBe("planned");
    clinic.engine().undo.undo();
    expect(clinic.open(id).status).toBe("no_show");
  });

  test("keeps why somebody did not come until they turn out to have come", () => {
    const clinic = openClinic();
    const bora = clinic.client("Bora Ak");
    const id = clinic.book({});
    const group = clinic.add("party.group", {
      name: "Demir çifti",
      group_kind: "couple",
      members: [clinic.ayse.id, bora.id],
    });
    const { id: together } = clinic.call<{ id: string }>("calendar.book", {
      group: group.id,
      service: clinic.service.id,
      staff: clinic.doctor.id,
      startsAt: at("09:00"),
      override: "Birlikte",
    });
    const absences = (of: string) =>
      clinic.call<{ absences: object }>("calendar.open", { appointment: of })
        .absences;
    expect(clinic.open(id)).toMatchObject({ isStarted: false });
    clinic.later(1);
    expect(clinic.open(id)).toMatchObject({ isStarted: true });
    clinic.call("calendar.noShow", { appointment: id, reason: "Hastalık" });
    expect(absences(id)).toEqual({ who: "Hastalık" });
    clinic.call("calendar.reopen", { appointment: id });
    expect(absences(id)).toEqual({});
    for (const [member, reason] of [
      [clinic.ayse, "Tatil"],
      [bora, "Hastalık"],
    ] as const)
      clinic.call("calendar.noShow", {
        appointment: together,
        client: member.id,
        reason,
      });
    clinic.call("calendar.arrive", {
      appointment: together,
      client: clinic.ayse.id,
    });
    expect(absences(together)).toEqual({ [bora.id]: "Hastalık" });
  });

  test("is given up in time or late, with hours to make it up and who waits for it", () => {
    const clinic = openClinic();
    const other = clinic.client("Mehmet Ak");
    const waiting = clinic.add("calendar.waitlist", {
      client: other.id,
      service: clinic.service.id,
      wanted_from: DAY,
      wanted_to: "2026-12-31",
      after: "09:00",
      before: "12:00",
      weekdays: [{ day: "3" }],
    });
    // The clock stands at 12.00 of the day before: 22 hours are fewer than 24.
    const late = clinic.book({});
    expect(
      clinic.call("calendar.cancel", {
        appointment: late,
        reason: "Hastalandı",
        by: "client",
      })
    ).toMatchObject({
      cancelClass: "late",
      waiting: [{ id: waiting.id, name: "Mehmet Ak" }],
    });
    const early = clinic.book({ startsAt: at("10:00", "2026-12-25") });
    const answer = clinic.call<{ cancelClass: string; makeup: unknown[] }>(
      "calendar.cancel",
      { appointment: early, reason: "İşi çıktı", by: "client" }
    );
    expect(answer.cancelClass).toBe("on_time");
    expect(answer.makeup).toHaveLength(5);
    const ours = clinic.book({});
    expect(
      clinic.call("calendar.cancel", {
        appointment: ours,
        reason: "Hekim yok",
        by: "practice",
      })
    ).toMatchObject({ cancelClass: "on_time" });
    expect(refused(clinic, "calendar.arrive", { appointment: ours })).toBe(
      "WRONG_STATUS"
    );
  });

  test("is read as a list, and written only by the calendar", () => {
    const clinic = openClinic();
    const id = clinic.book({});
    clinic.book({ startsAt: at("10:00", "2026-12-28") });
    const rows = (filters: Values): string[] =>
      clinic
        .list("calendar.appointment", { filters })
        .rows.map((row) => row["date"] as string);
    expect(rows({})).toEqual(["2026-12-28", "2026-12-23"]);
    expect(rows({ date: { from: "2026-12-24" } })).toEqual(["2026-12-28"]);
    expect(rows({ date: { to: "2026-12-24" } })).toEqual(["2026-12-23"]);
    expect(
      rows({ staff: [clinic.doctor.id], client: [clinic.ayse.id] })
    ).toHaveLength(2);
    expect(rows({ status: ["planned"] })).toHaveLength(2);
    expect(rows({ status: ["done"] })).toEqual([]);
    const row = clinic.get("calendar.appointment", id);
    expect(row).toMatchObject({ who: "Ayşe Demir", time: "10:00" });
    for (const [channel, input] of [
      ["calendar.appointment:save", { id, version: row.version }],
      ["calendar.appointment:remove", { id, version: row.version }],
    ] as const)
      expect(refused(clinic, channel, input)).toBe("WRONG_STATUS");
  });
});

describe("a group's session", () => {
  test("is one hour for its members, each marked alone", () => {
    const clinic = openClinic();
    const veli = clinic.client("Veli Can");
    const group = clinic.add("party.group", {
      name: "Öfke grubu",
      members: [clinic.ayse.id, veli.id],
    });
    const input = {
      client: null,
      group: group.id,
      startsAt: at("10:00", DAY),
    };
    const id = clinic.book(input);
    expect(clinic.open(id)).toMatchObject({
      who: "Öfke grubu",
      fileNo: null,
      members: [{ mark: "enrolled" }, { mark: "enrolled" }],
    });
    clinic.call("calendar.arrive", { appointment: id, client: veli.id });
    clinic.call("calendar.noShow", {
      appointment: id,
      client: clinic.ayse.id,
    });
    expect(
      clinic
        .open(id)
        .members.map(({ mark }) => mark)
        .sort()
    ).toEqual(["absent", "present"]);
    expect(refused(clinic, "calendar.arrive", { appointment: id })).toBe(
      "INVALID"
    );
    clinic.call("calendar.finish", { appointment: id });
    expect(clinic.open(id).status).toBe("done");
    expect(refused(clinic, "calendar.reopen", { appointment: id })).toBe(
      "WRONG_STATUS"
    );
    const next = clinic.book({ ...input, startsAt: at("10:00") });
    clinic.call("calendar.move", { appointment: next, startsAt: at("11:00") });
    clinic.call("calendar.cancel", {
      appointment: next,
      reason: "Tatil",
      by: "practice",
    });
    expect(clinic.open(next).status).toBe("cancelled");
    expect(
      refused(clinic, "calendar.arrive", { appointment: next, client: veli.id })
    ).toBe("WRONG_STATUS");
  });
});

describe("free hours", () => {
  test("come from everything the appointment needs together", () => {
    const clinic = openClinic();
    type Slots = {
      slots: {
        startsAt: string;
        preferred: boolean;
        holds: { id: string; staff: string | null }[];
      }[];
    };
    const ask = (more: Values = {}): Slots["slots"] =>
      clinic.call<Slots>("calendar.slots.suggest", {
        service: clinic.service.id,
        staff: clinic.doctor.id,
        from: "2026-12-23",
        to: "2026-12-23",
        ...more,
      }).slots;
    expect(ask()[0]).toMatchObject({ startsAt: at("09:00") });
    const id = clinic.book({
      startsAt: at("09:00"),
      resources: [clinic.room.id],
    });
    expect(ask({ client: clinic.ayse.id })[0]?.startsAt).toBe(at("09:30"));
    // Being moved, its own hour is free for it.
    expect(ask({ appointment: id })[0]?.startsAt).toBe(at("09:00"));
    const second = clinic.employee("Dr. Can Er");
    clinic.call("staff.absence.list", { staff: second.id });
    expect(
      ask({ staff: second.id, resources: [clinic.room.id] })[0]?.startsAt
    ).toBe(at("09:30"));
    // The file's own doctor is offered first.
    clinic.change("party.client", clinic.get("party.client", clinic.ayse.id), {
      primary_staff: second.id,
    });
    const free = ask({ staff: null, client: clinic.ayse.id, kinds: ["room"] });
    expect(free[0]).toMatchObject({ preferred: true });
    expect(free[0]?.holds.map(({ staff }) => staff)).toContain(second.id);
    // Today, from the next line of the calendar on; a day that is over has none.
    expect(ask({ from: DAY, to: DAY })[0]?.startsAt).toBe(at("12:00", DAY));
    clinic.clock.now += 60_000;
    expect(ask({ from: DAY, to: DAY })[0]?.startsAt).toBe(at("12:15", DAY));
    clinic.call("core.settings.save", {
      key: "calendar.slotMinutes",
      value: 5,
    });
    expect(ask({ from: DAY, to: DAY })[0]?.startsAt).toBe(at("12:05", DAY));
    expect(
      clinic.call<{ slotMinutes: number }>("calendar.board", {
        from: DAY,
        to: DAY,
      }).slotMinutes
    ).toBe(5);
    expect(ask({ from: "2026-12-20", to: "2026-12-21" })).toEqual([]);
  });

  test("leave the time a place is made ready", () => {
    const clinic = openClinic();
    const service = clinic.add("services.service", {
      name: "Cerrahi",
      sale_price: 10_000_000,
      vat_rate: 1000,
      duration: 60,
      prep_time: 30,
    });
    clinic.book({ service: service.id, resources: [clinic.room.id] });
    const other = clinic.client("Mehmet Ak");
    const second = clinic.employee("Dr. Can Er");
    expect(
      refused(clinic, "calendar.book", {
        client: other.id,
        service: clinic.service.id,
        staff: second.id,
        resources: [clinic.room.id],
        startsAt: at("11:15"),
      })
    ).toBe("CONFLICT");
    // The doctor is free while the room is aired.
    clinic.book({ client: other.id, startsAt: at("11:00") });
  });
});

describe("many appointments at once", () => {
  test("repeat by a rule, the ones that clash told apart", () => {
    const clinic = openClinic();
    clinic.book({
      client: clinic.client("Mehmet Ak").id,
      startsAt: at("10:00", "2026-12-30"),
    });
    const answer = clinic.call<{
      booked: { startsAt: string }[];
      clashes: { startsAt: string; message: string }[];
    }>("calendar.bookSeries", {
      client: clinic.ayse.id,
      service: clinic.service.id,
      staff: clinic.doctor.id,
      from: "2026-12-23",
      time: "10:00",
      weekdays: [3, 5],
      count: 4,
    });
    expect(answer.booked.map(({ startsAt }) => startsAt.slice(0, 10))).toEqual([
      "2026-12-23",
      "2026-12-25",
      "2027-01-01",
    ]);
    expect(answer.clashes).toMatchObject([
      { startsAt: at("10:00", "2026-12-30") },
    ]);
    clinic.engine().undo.undo();
    expect(clinic.list("calendar.appointment").total).toBe(1);
    const until = clinic.call<{ booked: unknown[] }>("calendar.bookSeries", {
      client: clinic.ayse.id,
      service: clinic.service.id,
      staff: clinic.doctor.id,
      from: "2026-12-23",
      time: "15:00",
      until: "2027-01-06",
    });
    expect(until.booked).toHaveLength(3);
    const base = {
      client: clinic.ayse.id,
      staff: clinic.doctor.id,
      from: DAY,
      time: "16:00",
    };
    expect(refused(clinic, "calendar.bookSeries", base)).toBe("INVALID");
    expect(refused(clinic, "calendar.bookSeries", { ...base, count: 1 })).toBe(
      "INVALID"
    );
  });

  test("give an accepted plan's items an hour each", () => {
    const clinic = openClinic();
    const plan = clinic.add("plans.plan", {
      client: clinic.ayse.id,
      title: "Tedavi",
    });
    const items = [1, 2].map(() =>
      clinic.add("plans.item", { plan: plan.id, service: clinic.service.id })
    );
    const series = {
      client: clinic.ayse.id,
      staff: clinic.doctor.id,
      planItems: items.map(({ id }) => id),
      from: "2026-12-23",
      time: "10:00",
    };
    expect(refused(clinic, "calendar.bookSeries", series)).toBe("WRONG_STATUS");
    clinic.call("plans.present", { plan: plan.id });
    clinic.call("plans.decide", {
      plan: plan.id,
      items: items.map(({ id }) => ({ item: id, decision: "accepted" })),
    });
    expect(
      clinic.call<{ booked: unknown[] }>("calendar.bookSeries", series).booked
    ).toHaveLength(2);
    const other = clinic.add("services.service", {
      name: "Kontrol",
      sale_price: 10_000_000,
      vat_rate: 1000,
      duration: 15,
    });
    expect(
      refused(clinic, "calendar.book", {
        client: clinic.ayse.id,
        staff: clinic.doctor.id,
        service: other.id,
        planItem: items[0]?.id,
        startsAt: at("15:00"),
      })
    ).toBe("INVALID");
  });

  test("place many files one after another, and say who found no hour", () => {
    const clinic = openClinic();
    const files = Array.from({ length: 20 }, (_, index) =>
      clinic.client(`Öğrenci ${index + 1}`)
    );
    const answer = clinic.call<{
      booked: { startsAt: string }[];
      left: string[];
    }>("calendar.bookBatch", {
      clients: files.map(({ id }) => id),
      service: clinic.service.id,
      staff: clinic.doctor.id,
      from: "2026-12-23",
      to: "2026-12-23",
    });
    expect(answer.booked).toHaveLength(18);
    expect(new Set(answer.booked.map(({ startsAt }) => startsAt)).size).toBe(
      18
    );
    expect(answer.left).toHaveLength(2);
  });
});

describe("the board", () => {
  type Board = {
    columns: { id: string; name: string; staff: string | null }[];
    blocks: { id: string; resource: string }[];
    away: { resource: string; startsAt: string; endsAt: string }[];
    opensAt: string | null;
    closesAt: string | null;
    closed: string[];
  };

  test("shows the staff or the places, and who is away", () => {
    const clinic = openClinic();
    const id = clinic.book({ resources: [clinic.room.id] });
    const board = (more: Values = {}): Board =>
      clinic.call<Board>("calendar.board", {
        from: "2026-12-23",
        to: "2026-12-27",
        ...more,
      });
    expect(board()).toMatchObject({
      columns: [{ name: "Dr. Elif Kaya", staff: clinic.doctor.id }],
      blocks: [{ id, serviceName: "Muayene" }],
      opensAt: "09:00",
      closesAt: "18:00",
      closed: ["2026-12-26", "2026-12-27"],
      away: [],
    });
    expect(board({ axis: "place" }).columns.map(({ name }) => name)).toEqual([
      "Oda 1",
    ]);
    expect(
      clinic.call("staff.absence.add", {
        staff: clinic.doctor.id,
        from: "2026-12-23",
        to: "2026-12-23",
        start: "09:00",
        end: "11:00",
        note: "Kurs",
      })
    ).toEqual({ appointments: 1 });
    expect(board().away).toMatchObject([
      { startsAt: at("09:00"), endsAt: at("11:00") },
    ]);
    const [away] = clinic.call<{ rows: Row[] }>("staff.absence.list", {
      staff: clinic.doctor.id,
    }).rows as [Row];
    // Written again in its cell it is one absence still, and its day is looked at anew.
    const written = {
      staff: clinic.doctor.id,
      id: away.id,
      version: away.version,
      date: "2026-12-23",
      start: "14:00",
      end: "15:00",
      note: "Kurs",
    };
    expect(clinic.call("staff.absence.save", written)).toEqual({
      appointments: 0,
    });
    expect(board().away).toMatchObject([
      { startsAt: at("14:00"), endsAt: at("15:00") },
    ]);
    expect(refused(clinic, "staff.absence.save", written)).toBeDefined();
    const [moved] = clinic.call<{ rows: Row[] }>("staff.absence.list", {
      staff: clinic.doctor.id,
    }).rows as [Row];
    clinic.call("staff.absence.remove", {
      id: moved.id,
      version: moved.version,
    });
    expect(board().away).toEqual([]);
    expect(
      refused(clinic, "calendar.board", { from: DAY, to: "2027-03-01" })
    ).toBe("INVALID");
    expect(clinic.call("calendar.day", { from: "2026-12-23" })).toMatchObject({
      rows: [{ id, staffName: "Dr. Elif Kaya" }],
    });
  });

  test("keeps a night's stay in its cage over the days it lasts", () => {
    const clinic = openClinic();
    const cage = clinic.add("calendar.resource", {
      name: "Kafes 1",
      resource_kind: "cage",
      all_day: true,
      capacity: 2,
    });
    const stay = {
      staff: null,
      resources: [cage.id],
      kind: "overnight",
      startsAt: at("17:00"),
      endsAt: at("10:00", "2026-12-26"),
    };
    clinic.book(stay);
    clinic.book({ ...stay, client: clinic.client("Pamuk").id });
    // Two fit, a third does not.
    expect(
      refused(clinic, "calendar.book", {
        ...stay,
        client: clinic.client("Boncuk").id,
        service: clinic.service.id,
      })
    ).toBe("CONFLICT");
    const { blocks } = clinic.call<Board>("calendar.board", {
      from: "2026-12-25",
      to: "2026-12-25",
      axis: "place",
    });
    expect(blocks).toHaveLength(2);
  });

  test("keeps a stay of weeks in its cage, on its last day too", () => {
    const clinic = openClinic();
    const cage = clinic.add("calendar.resource", {
      name: "Kafes 1",
      resource_kind: "cage",
      all_day: true,
    });
    const stay = {
      staff: null,
      resources: [cage.id],
      kind: "overnight",
      startsAt: at("17:00"),
      endsAt: at("10:00", "2027-01-20"),
    };
    clinic.book(stay);
    const { blocks } = clinic.call<Board>("calendar.board", {
      from: "2027-01-20",
      to: "2027-01-20",
      axis: "place",
    });
    expect(blocks).toHaveLength(1);
    expect(
      refused(clinic, "calendar.book", {
        ...stay,
        client: clinic.client("Pamuk").id,
        service: clinic.service.id,
        startsAt: at("09:00", "2027-01-20"),
        endsAt: at("12:00", "2027-01-20"),
      })
    ).toBe("CONFLICT");
  });

  test("opens and closes by the practice's own hours", () => {
    const clinic = openClinic();
    type Hours = { hours: unknown[]; closedDays: Row[] };
    const read = (): Hours => clinic.call<Hours>("calendar.hours.get", {});
    expect(read().hours).toHaveLength(5);
    clinic.call("calendar.hours.save", {
      hours: [
        { day: "3", start: "10:00", end: "12:00" },
        { day: "3", start: "13:00", end: "16:00" },
      ],
    });
    expect(read().hours).toHaveLength(2);
    clinic.book({});
    expect(
      clinic.call("calendar.closedDays.save", {
        date: "2026-12-23",
        name: "Tadilat",
      })
    ).toMatchObject({ appointments: 1 });
    clinic.call("calendar.closedDays.save", {
      date: "2026-12-30",
      name: "Yarım gün",
      start: "10:00",
      end: "12:00",
    });
    const [first, second] = read().closedDays as [Row, Row];
    expect([first, second]).toMatchObject([
      { name: "Tadilat", start: null },
      { name: "Yarım gün", start: "10:00", end: "12:00" },
    ]);
    clinic.call("calendar.closedDays.remove", {
      id: first.id,
      version: first.version,
    });
    expect(read().closedDays).toHaveLength(1);
  });
});

describe("places", () => {
  test("have their own names, and stay while something is booked there", () => {
    const clinic = openClinic();
    expect(refused(clinic, "calendar.resource:save", { name: "ODA 1" })).toBe(
      "CONFLICT"
    );
    clinic.book({ resources: [clinic.room.id] });
    expect(
      refused(clinic, "calendar.resource:remove", {
        id: clinic.room.id,
        version: clinic.room.version,
      })
    ).toBe("BLOCKED");
    const changed = clinic.change("calendar.resource", clinic.room, {
      in_service: false,
    });
    expect(changed).toMatchObject({ in_service: false, all_day: false });
    // Out of use, it still shows the week it is booked in.
    expect(
      clinic.call<{ columns: unknown[] }>("calendar.board", {
        from: "2026-12-23",
        to: "2026-12-23",
        axis: "place",
      }).columns
    ).toHaveLength(1);
    const empty = clinic.add("calendar.resource", { name: "Oda 2" });
    clinic.call("calendar.resource:remove", {
      id: empty.id,
      version: empty.version,
    });
    expect(clinic.list("calendar.resource").total).toBe(1);
  });
});

describe("the waiting list", () => {
  test("is offered an hour, answered by an appointment, or closed", () => {
    const clinic = openClinic();
    const wish = { client: clinic.ayse.id, service: clinic.service.id };
    const row = clinic.add("calendar.waitlist", wish);
    expect(row).toMatchObject({ waitlist_status: "open", weekdays: [] });
    const status = (id: string): unknown =>
      clinic.get("calendar.waitlist", id)["waitlist_status"];
    clinic.call("calendar.waitlist.offer", { waitlist: row.id });
    expect(status(row.id)).toBe("offered");
    expect(
      clinic.call<{ rows: Row[] }>("calendar.waitlist.candidates", {
        startsAt: at("10:00"),
        staff: clinic.doctor.id,
      }).rows
    ).toHaveLength(1);
    clinic.book({ waitlist: row.id });
    expect(status(row.id)).toBe("booked");
    expect(
      refused(clinic, "calendar.waitlist.offer", { waitlist: row.id })
    ).toBe("WRONG_STATUS");
    const second = clinic.add("calendar.waitlist", {
      ...wish,
      staff: clinic.doctor.id,
      wanted_from: "2026-12-24",
    });
    expect(
      clinic.call("calendar.waitlist.candidates", { startsAt: at("10:00") })
    ).toEqual({ rows: [] });
    clinic.call("calendar.waitlist.close", { waitlist: second.id });
    expect(status(second.id)).toBe("closed");
    for (const wrong of [
      { wanted_from: "2026-12-24", wanted_to: "2026-12-23" },
      { after: "15:00", before: "10:00" },
    ])
      expect(
        refused(clinic, "calendar.waitlist:save", { ...wish, ...wrong })
      ).toBe("INVALID");
  });
});

describe("what the calendar gives the others", () => {
  test("a leaver's coming hours go to the ones who stay", () => {
    const clinic = openClinic();
    const id = clinic.book({ resources: [clinic.room.id] });
    const second = clinic.employee("Dr. Can Er");
    const preview = clinic.call("staff.handover.preview", {
      staff: clinic.doctor.id,
      leftOn: DAY,
    });
    expect(JSON.stringify(preview)).toContain('"count":1');
    clinic.call("staff.handover.run", {
      staff: clinic.doctor.id,
      leftOn: DAY,
      targets: [second.id],
    });
    expect(clinic.open(id).holds.map(({ staff }) => staff)).toContain(
      second.id
    );
    expect(
      refused(clinic, "calendar.book", {
        client: clinic.ayse.id,
        service: clinic.service.id,
        staff: clinic.doctor.id,
        startsAt: at("16:00"),
      })
    ).toBe("INVALID");
  });

  test("the file's history, its coming hours and its own request", () => {
    const clinic = openClinic();
    clinic.book({});
    clinic.later(3);
    const history = clinic.call("party.timeline", { client: clinic.ayse.id });
    expect(JSON.stringify(history)).toContain('"kind":"appointment"');
  });
});
