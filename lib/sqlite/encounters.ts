import type { Discount } from "@handijitcom/app-kit";
import type { Row } from "@handijitcom/data";
import { createStore } from "@handijitcom/data/sqlite";
import { instantToZonedTime } from "@handijitcom/date";
import { practiceError } from "@handijitcom/engine-practice-management";
import { replaceChildren } from "@handijitcom/engine-kit/sqlite";

import type { Booking, PracticeCalendar } from "./calendar";
import { needFile } from "./client";
import type { ChargeTerms, KeptSupply } from "./hooks";
import { createMeasurements } from "./measurements";
import type { MeasuredValue } from "./measurements";
import type { PracticePlans } from "./plans";
import type { PracticeRights } from "./rights";
import { PRACTICE_TABLE } from "./schema";
import type { PracticeWorld } from "./world";

const ENCOUNTER_TYPE = "practice.encounter";
const DAY_MS = 86_400_000;

/** A service done in an encounter, as the closing step says it. */
type DoneService = {
  readonly service: string;
  readonly quantity: number;
  /**
   * In kuruş, for one; null: the price list's. Left out, an encounter opened again keeps what was
   * agreed before, by hand too.
   */
  readonly price?: number | null | undefined;
  /** The plan's item it does: the item's own price is charged when it is done. */
  readonly planItem?: string | null | undefined;
};
type UsedSupply = {
  readonly product: string;
  /** At 1/10 000. */
  readonly quantity: number;
  readonly lot?: string | null | undefined;
  /** What the client pays for one, in kuruş; null: it is part of the service. */
  readonly price?: number | null | undefined;
};

/** What was done, as the encounter keeps it for its reopening. */
type KeptService = {
  readonly service: string;
  readonly quantity: number;
  readonly price: number | null;
  readonly planItem: string | null;
  /** How many of them a right of the file covered. */
  readonly covered: number;
  /** How many of the covered an institution gave: they are charged to it. */
  readonly given: number;
  /** How many of them were charged before, at the desk. */
  readonly charged: number;
  /** What was agreed by hand, kept as the encounter was opened again. */
  readonly terms?: ChargeTerms | undefined;
};

type EncounterRow = {
  readonly id: string;
  readonly version: number;
  readonly created_at: string;
  readonly client_id: string;
  readonly group_id: string | null;
  readonly staff_id: string;
  readonly appointment_id: string | null;
  readonly reception_id: string | null;
  readonly kind: string;
  readonly discipline: string;
  readonly started_at: string;
  readonly seen_on: string;
  readonly closed_at: string | null;
  readonly locked_at: string | null;
  readonly complaint: string;
  readonly findings: string;
  readonly private_note: string;
  readonly shareable_summary: string;
  readonly next_control_on: string | null;
  readonly services_json: string;
  readonly supplies_json: string | null;
  readonly discount_json: string | null;
  readonly status: "cancelled" | "closed" | "open";
};

type EncounterText = {
  readonly kind?: string | undefined;
  readonly discipline?: string | undefined;
  readonly complaint?: string | undefined;
  readonly findings?: string | undefined;
  readonly privateNote?: string | undefined;
  readonly summary?: string | undefined;
  readonly nextControlOn?: string | null | undefined;
};
type Diagnosis = {
  readonly system: "free" | "icd10";
  readonly code: string;
  readonly text: string;
  readonly rank: "primary" | "secondary";
  readonly chronicGroup: string;
};
type Medication = {
  readonly name: string;
  readonly dose: string;
  readonly usage: string;
  readonly duration: string;
};

type PracticeEncounters = {
  readonly need: (id: string) => EncounterRow;
  readonly servicesOf: (row: EncounterRow) => readonly KeptService[];
  /** What it had used when it was opened again; null when it never was. */
  readonly suppliesOf: (row: EncounterRow) => readonly KeptSupply[] | null;
  /** What was taken off the whole of it when it was opened again. */
  readonly discountOf: (row: EncounterRow) => Discount | null;
  readonly open: (what: {
    readonly client?: string | null | undefined;
    readonly staff?: string | null | undefined;
    readonly kind: string;
    readonly discipline?: string | undefined;
    readonly appointment?: string | null | undefined;
    readonly reception?: string | null | undefined;
    readonly startedAt?: string | undefined;
  }) => string[];
  readonly save: (
    id: string,
    version: number,
    what: EncounterText & {
      readonly diagnoses?: readonly Diagnosis[] | undefined;
      readonly medications?: readonly Medication[] | undefined;
      readonly measurements?: readonly MeasuredValue[] | undefined;
    }
  ) => number;
  /** Writes what is common to a group's session on each of its open encounters. */
  readonly saveShared: (id: string, findings: string) => void;
  readonly close: (
    id: string,
    what: {
      readonly services: readonly DoneService[];
      /** Left out: what it had used before it was opened again, else what the services use by their cards. */
      readonly supplies?: readonly UsedSupply[] | undefined;
      readonly nextControlOn?: string | null | undefined;
      /** Off all that it charges; left out, what stood when it was opened again. */
      readonly discount?: Discount | null | undefined;
      readonly next?: Omit<Booking, "client" | "group"> | null | undefined;
    }
  ) => { readonly appointment: string | null };
  /**
   * Pays a service of a finished encounter with rights that were given after it (a report entered
   * late): how many they covered; the client owes the rest. The note stays as it is, locked or not.
   */
  readonly cover: (id: string, service: string, reason: string) => number;
  /** Gives back what an institution's right paid of it; `cover` says who pays it instead. */
  readonly release: (id: string, service: string, reason: string) => boolean;
  readonly reopen: (id: string, reason: string) => void;
  /** A finished one is opened first: its charges, rights and supplies go back with it. */
  readonly cancel: (id: string, reason: string) => void;
  /** Puts a cancelled encounter back, open, with all that was written in it. */
  readonly restore: (id: string) => void;
  readonly addendum: (what: {
    readonly encounter: string;
    readonly staff: string;
    readonly text: string;
    readonly reason: string;
  }) => string;
};

const createEncounters = (
  world: Pick<
    PracticeWorld,
    "clock" | "data" | "hooks" | "program" | "services"
  >,
  {
    calendar,
    plans,
    rights,
  }: {
    readonly calendar: PracticeCalendar;
    readonly plans: PracticePlans;
    readonly rights: PracticeRights;
  }
): PracticeEncounters => {
  const { clock, data, hooks, services } = world;
  const table = createStore(data, PRACTICE_TABLE.encounter);
  const addenda = createStore(data, PRACTICE_TABLE.encounter_addendum);
  const measurements = createMeasurements(world);
  const nowIso = (): string => clock.now();

  const need = (id: string): EncounterRow => {
    const row = table.get(id);
    if (row === undefined)
      throw practiceError("NOT_FOUND", "Görüşme bulunamadı.");
    return row as unknown as EncounterRow;
  };
  const needOpen = (id: string): EncounterRow => {
    const row = need(id);
    if (row.status === "cancelled")
      throw practiceError("WRONG_STATUS", "Bu görüşme iptal edilmiş.");
    if (row.status === "closed")
      throw row.locked_at !== null && row.locked_at <= clock.now()
        ? practiceError(
            "LOCKED",
            "Kapanalı 24 saat geçti; bu görüşme değişmez. Ek not yazın."
          )
        : practiceError(
            "WRONG_STATUS",
            "Görüşme kapandı; değiştirmek için yeniden açın."
          );
    return row;
  };
  const servicesOf = ({ services_json: kept }: EncounterRow): KeptService[] =>
    JSON.parse(kept) as KeptService[];
  const suppliesOf: PracticeEncounters["suppliesOf"] = ({
    supplies_json: kept,
  }) => (kept === null ? null : (JSON.parse(kept) as KeptSupply[]));
  const sourceOf = (id: string) => ({ type: ENCOUNTER_TYPE, id });

  const needStaff = (staffId: string | null | undefined): string => {
    if (staffId == null)
      throw practiceError(
        "INVALID",
        `${world.program.term("staff")} seçin.`,
        "staff"
      );
    calendar.resourceOf(staffId);
    return staffId;
  };

  /** The branch of the appointment's service: which forms its closing asks for. */
  const disciplineOf = (service: string | undefined): string =>
    service === undefined
      ? ""
      : (
          data.db
            .prepare(
              "SELECT discipline AS name FROM practice_service WHERE id = ?"
            )
            .get(service) as { name: string }
        ).name;

  /** Whoever was admitted is seen with what the desk wrote. */
  const admitted = data.db.prepare(
    `SELECT client_id AS client, staff_id AS staff, appointment_id AS appointment
     FROM practice_reception WHERE id = ? AND deleted_at IS NULL`
  );
  const open: PracticeEncounters["open"] = ({
    reception = null,
    kind,
    discipline,
    startedAt = nowIso(),
    ...said
  }) => {
    const desk =
      reception === null
        ? undefined
        : (admitted.get(reception) as
            | {
                client: string;
                staff: string | null;
                appointment: string | null;
              }
            | undefined);
    if (reception !== null && desk === undefined)
      throw practiceError("NOT_FOUND", "Kabul bulunamadı.");
    const client = desk?.client ?? said.client ?? null;
    const staff = said.staff ?? desk?.staff ?? null;
    const appointment = desk?.appointment ?? said.appointment ?? null;
    if (startedAt > clock.now())
      throw practiceError("INVALID", "İleri bir saat yazılamaz.", "startedAt");
    const visit = appointment === null ? null : calendar.visit(appointment);
    const held =
      visit?.resources
        .map(({ resourceId }) => services.scheduling.resources.get(resourceId))
        .find((resource) => resource.kind === "person")?.subjectId ?? null;
    const common = {
      staff_id: needStaff(staff ?? held),
      kind,
      discipline: discipline ?? disciplineOf(visit?.service),
      appointment_id: appointment,
      reception_id: reception,
      started_at: startedAt,
      seen_on: instantToZonedTime(new Date(startedAt)).date,
      status: "open",
    };
    const openFor = (clientId: string, groupId: string | null): string => {
      needFile({ data }, clientId);
      const known =
        appointment !== null
          ? table.list({
              where:
                "appointment_id = ? AND client_id = ? AND status <> 'cancelled'",
              params: [appointment, clientId],
            })
          : reception !== null
            ? // Asked for twice from the desk, it is the one already open.
              table.list({
                where: "reception_id = ? AND staff_id = ? AND status = 'open'",
                params: [reception, common.staff_id],
              })
            : [];
      if (known.length > 0) return (known[0] as Row)["id"] as string;
      const opened = table.insert({
        ...common,
        client_id: clientId,
        group_id: groupId,
      })["id"] as string;
      hooks.events.emit({
        type: "practice.encounter.opened",
        encounterId: opened,
        receptionId: reception,
      });
      return opened;
    };
    if (visit === null) {
      if (client === null)
        throw practiceError("INVALID", "Dosya seçin.", "client");
      return [openFor(client, null)];
    }
    if (visit.status === "cancelled" || visit.status === "no_show")
      throw practiceError(
        "WRONG_STATUS",
        "Gelinmemiş ya da iptal edilmiş randevudan görüşme açılmaz."
      );
    if (visit.group === null) {
      if (visit.status === "planned" || visit.status === "confirmed")
        calendar.arrive(visit.id);
      return [openFor(visit.client as string, null)];
    }
    // Everyone of the group who was not marked absent has an encounter of their own.
    const absent = new Set(
      services.scheduling.attendance
        .list(visit.sourceId)
        .filter(({ status }) => status === "absent" || status === "excused")
        .map(({ contactId }) => contactId)
    );
    return calendar
      .membersOf(visit.group)
      .filter(({ contact }) => !absent.has(contact))
      .map((member) => {
        calendar.arrive(visit.id, member.client);
        return openFor(member.client, visit.group);
      });
  };

  const textOf = (
    row: EncounterRow,
    {
      kind = row.kind,
      discipline = row.discipline,
      complaint = row.complaint,
      findings = row.findings,
      privateNote = row.private_note,
      summary = row.shareable_summary,
      nextControlOn = row.next_control_on,
    }: EncounterText
  ): Row => ({
    kind,
    discipline,
    complaint,
    findings,
    private_note: privateNote,
    shareable_summary: summary,
    next_control_on: nextControlOn,
  });

  const save: PracticeEncounters["save"] = (
    id,
    version,
    { diagnoses, medications, measurements: measured, ...text }
  ) => {
    const row = needOpen(id);
    const saved = table.update(id, version, textOf(row, text));
    if (diagnoses !== undefined)
      replaceChildren(
        data,
        PRACTICE_TABLE.diagnosis,
        { encounter_id: id },
        ["code_system", "code", "text"],
        diagnoses.map((each) => ({
          code_system: each.system,
          code: each.code,
          text: each.text,
          rank: each.rank,
          chronic_group: each.chronicGroup,
        }))
      );
    if (medications !== undefined)
      replaceChildren(
        data,
        PRACTICE_TABLE.medication,
        { encounter_id: id },
        ["name", "dose", "usage", "duration"],
        medications
      );
    if (measured !== undefined && measured.length > 0)
      measurements.save({
        client: row.client_id,
        on: row.seen_on,
        encounter: id,
        items: measured,
      });
    return saved["version"] as number;
  };

  const saveShared: PracticeEncounters["saveShared"] = (id, findings) => {
    const { appointment_id: appointment, group_id: group } = needOpen(id);
    if (group === null || appointment === null)
      throw practiceError("INVALID", "Ortak not grup görüşmesine yazılır.");
    for (const each of table.list({
      where: "appointment_id = ? AND status = 'open'",
      params: [appointment],
    }))
      table.update(each["id"] as string, each["version"] as number, {
        findings,
      });
  };

  /** The forms the practice made a condition of closing, that are not filled yet. */
  const missingForms = (row: EncounterRow): string[] =>
    (
      data.db
        .prepare(
          `SELECT t.name AS name FROM practice_form_profile f
           JOIN dynamicform_template t ON t.id = f.template_id AND t.deleted_at IS NULL
             AND t.status = 'active'
           WHERE f.required_at_close = 1 AND f.deleted_at IS NULL
             AND (t.owner_kind IS NULL OR t.owner_kind = '' OR t.owner_kind = ?)
             AND NOT EXISTS (SELECT 1 FROM dynamicform_response r WHERE r.template_id = t.id
               AND r.owner_type = '${ENCOUNTER_TYPE}' AND r.owner_id = ? AND r.deleted_at IS NULL
               AND r.completed_at IS NOT NULL)
           ORDER BY t.name_sort`
        )
        .all(`b_${row.discipline.replaceAll("-", "_")}`, row.id) as {
        name: string;
      }[]
    ).map(({ name }) => name);

  /**
   * The day a closing writes its work on: today, for a day gone by keeps what it said. An encounter
   * entered for an earlier day is that day's; closed once more, it is today's too, as what its
   * reopening took back was.
   */
  const chargedOnOf = (row: EncounterRow): string => {
    const enteredOn = instantToZonedTime(new Date(row.created_at)).date;
    return row.seen_on < enteredOn && servicesOf(row).length === 0
      ? row.seen_on
      : clock.today();
  };

  const discountOf: PracticeEncounters["discountOf"] = ({
    discount_json: kept,
  }) => (kept === null ? null : (JSON.parse(kept) as Discount));

  const close: PracticeEncounters["close"] = (
    id,
    { services: done, supplies, nextControlOn, discount: said, next = null }
  ) => {
    const row = needOpen(id);
    const discount = said === undefined ? discountOf(row) : said;
    const missing = missingForms(row);
    if (missing.length > 0)
      throw practiceError(
        "BLOCKED",
        `Kapatmadan önce doldurun: ${missing.join(", ")}.`
      );
    const on = row.seen_on;
    const chargedOn = chargedOnOf(row);
    if (nextControlOn != null && nextControlOn <= on)
      throw practiceError(
        "INVALID",
        `${world.program.term("control.next")} daha ileri bir gün olmalı.`,
        "nextControlOn"
      );
    if (new Set(done.map(({ service }) => service)).size < done.length)
      throw practiceError(
        "INVALID",
        "Bir hizmet iki kez yazılmış; adedini artırın.",
        "services"
      );
    /** What the desk charged of a service, and no other encounter of the visit counted yet. */
    const deskOf = (service: string): number => {
      const reception = row.reception_id;
      if (reception === null) return 0;
      const counted = table
        .list({
          where: "reception_id = ? AND status = 'closed'",
          params: [reception],
        })
        .flatMap((other) => servicesOf(other as unknown as EncounterRow))
        .filter((other) => other.service === service)
        .reduce((sum, other) => sum + other.charged, 0);
      return hooks.chargedAtDesk.reduce(
        (sum, charged) => sum + charged(reception, service),
        -counted
      );
    };
    const before = new Map(
      servicesOf(row).map((line) => [line.service, line] as const)
    );
    const kept = done.map(
      ({ service, quantity, planItem = null, price: said }): KeptService => {
        const known = before.get(service);
        const price = said === undefined ? (known?.price ?? null) : said;
        // A price said now is the whole price: a discount off the one before is not taken off it, and
        // an empty one is the list's of today.
        const terms =
          said === undefined || known?.terms === undefined
            ? known?.terms
            : { ...known.terms, discount: 0, listed: undefined };
        const charged =
          planItem === null ? Math.min(deskOf(service), quantity) : 0;
        return {
          service,
          quantity,
          price,
          planItem,
          charged,
          ...(terms === undefined ? {} : { terms }),
          // A plan's item has its own price; a right is not spent on it.
          ...(planItem === null
            ? rights.use({
                client: row.client_id,
                service,
                quantity: quantity - charged,
                on,
                source: sourceOf(id),
              })
            : { covered: 0, given: 0 }),
        };
      }
    );
    const used = supplies ?? suppliesOf(row);
    const closedAt = nowIso();
    table.update(id, row.version, {
      status: "closed",
      closed_at: closedAt,
      locked_at: new Date(Date.parse(closedAt) + DAY_MS).toISOString(),
      services_json: kept,
      discount_json: null,
      ...(nextControlOn === undefined
        ? {}
        : { next_control_on: nextControlOn }),
    });
    for (const { planItem } of kept)
      if (planItem !== null) plans.advance(planItem, row.staff_id);
    if (row.appointment_id !== null) {
      const others = table.count({
        where: "appointment_id = ? AND status = 'open'",
        params: [row.appointment_id],
      });
      // Seen during its stay, it still stays.
      if (
        others === 0 &&
        calendar.visit(row.appointment_id).kind !== "overnight"
      )
        calendar.finish(row.appointment_id);
    }
    hooks.events.emit({
      type: "practice.encounter.closed",
      encounterId: id,
      clientId: row.client_id,
      staffId: row.staff_id,
      receptionId: row.reception_id,
      on,
      chargedOn,
      services: kept,
      supplies:
        used?.map(({ price = null, product, quantity, ...supply }) => ({
          product,
          quantity,
          lot: "lot" in supply ? (supply.lot ?? null) : null,
          price,
        })) ?? null,
      nextControlOn: need(id).next_control_on,
    });
    if (discount !== null) for (const take of hooks.takeOff) take(id, discount);
    return {
      appointment:
        next === null
          ? null
          : calendar.book({ ...next, client: row.client_id }),
    };
  };

  /** Writes how a finished encounter's service was paid, without opening it. */
  const settleLine = (
    row: EncounterRow,
    service: string,
    paid: { readonly covered: number; readonly given: number },
    reason: string
  ): void => {
    table.update(
      row.id,
      row.version,
      {
        services_json: servicesOf(row).map((each) =>
          each.service === service ? { ...each, ...paid } : each
        ),
      },
      { reason }
    );
  };
  const release: PracticeEncounters["release"] = (id, service, reason) => {
    const row = need(id);
    const line = servicesOf(row).find((each) => each.service === service);
    if (row.status !== "closed" || line === undefined || line.given === 0)
      return false;
    rights.giveBack(row.client_id, service, sourceOf(id));
    settleLine(row, service, { covered: 0, given: 0 }, reason);
    hooks.events.emit({
      type: "practice.encounter.released",
      encounterId: id,
      service,
      reason,
    });
    return true;
  };
  const cover: PracticeEncounters["cover"] = (id, service, reason) => {
    const row = need(id);
    const line = servicesOf(row).find((each) => each.service === service);
    if (
      row.status !== "closed" ||
      line === undefined ||
      line.planItem !== null ||
      line.covered + line.charged > 0
    )
      return 0;
    const used = rights.use({
      client: row.client_id,
      service,
      quantity: line.quantity,
      on: row.seen_on,
      source: sourceOf(id),
    });
    settleLine(row, service, used, reason);
    hooks.events.emit({
      type: "practice.encounter.covered",
      encounterId: id,
      clientId: row.client_id,
      staffId: row.staff_id,
      on: row.seen_on,
      service,
      quantity: line.quantity,
      ...used,
      reason,
    });
    return used.covered;
  };

  const reopen: PracticeEncounters["reopen"] = (id, reason) => {
    const row = need(id);
    if (row.status !== "closed")
      throw practiceError("WRONG_STATUS", "Yalnız kapanmış görüşme açılır.");
    if ((row.locked_at as string) <= clock.now())
      throw practiceError(
        "LOCKED",
        "Kapanalı 24 saat geçti; bu görüşme değişmez. Ek not yazın."
      );
    const kept = servicesOf(row);
    /** As it stands now, whatever was changed by hand since it was closed. */
    const standing = kept.map((line): KeptService => {
      if (line.planItem !== null) return line;
      const { price, ...terms } = Object.assign(
        {},
        ...hooks.chargedFor.map((read) => read(id, line.service))
      ) as ChargeTerms & { readonly price?: number };
      return { ...line, price: price ?? line.price, terms };
    });
    const used = hooks.usedAtClose.flatMap((read) => read(id));
    const [takenOff = null] = hooks.takenOff.map((read) => read(id));
    for (const { covered, planItem, service } of kept) {
      if (covered > 0) rights.giveBack(row.client_id, service, sourceOf(id));
      if (planItem !== null) plans.retreat(planItem);
    }
    table.update(
      id,
      row.version,
      {
        status: "open",
        closed_at: null,
        locked_at: null,
        services_json: standing,
        supplies_json: used,
        discount_json: takenOff,
      },
      { reason }
    );
    hooks.events.emit({
      type: "practice.encounter.reopened",
      encounterId: id,
      clientId: row.client_id,
      reason,
    });
  };

  const cancel: PracticeEncounters["cancel"] = (id, reason) => {
    if (need(id).status === "closed") reopen(id, reason);
    const row = needOpen(id);
    table.update(
      id,
      row.version,
      { status: "cancelled", cancelled_on: clock.today() },
      { reason }
    );
    hooks.events.emit({
      type: "practice.encounter.cancelled",
      encounterId: id,
      clientId: row.client_id,
      reason,
    });
  };

  const restore: PracticeEncounters["restore"] = (id) => {
    const row = need(id);
    if (row.status !== "cancelled")
      throw practiceError("WRONG_STATUS", "Bu görüşme iptal edilmemiş.");
    if (
      row.appointment_id !== null &&
      table.count({
        where: "appointment_id = ? AND client_id = ? AND status <> 'cancelled'",
        params: [row.appointment_id, row.client_id],
      }) > 0
    )
      throw practiceError(
        "WRONG_STATUS",
        "Bu randevu için başka bir görüşme açılmış; önce onu iptal edin."
      );
    table.update(id, row.version, { status: "open", cancelled_on: null });
  };

  const addendum: PracticeEncounters["addendum"] = ({
    encounter,
    staff,
    text,
    reason,
  }) => {
    if (need(encounter).status !== "closed")
      throw practiceError(
        "WRONG_STATUS",
        "Ek not kapanmış görüşmeye yazılır; açık görüşmeyi doğrudan düzenleyin."
      );
    return addenda.insert({
      encounter_id: encounter,
      staff_id: needStaff(staff),
      text,
      reason,
    })["id"] as string;
  };

  return {
    need,
    servicesOf,
    suppliesOf,
    open,
    save,
    saveShared,
    close,
    discountOf,
    cover,
    release,
    reopen,
    cancel,
    restore,
    addendum,
  };
};

export type {
  DoneService,
  EncounterRow,
  KeptService,
  PracticeEncounters,
  UsedSupply,
};
export { createEncounters, ENCOUNTER_TYPE };
