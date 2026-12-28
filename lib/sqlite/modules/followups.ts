import type { TextRef } from "@handijitcom/engine-kit";
import { addDays } from "@handijitcom/date";
import type { Followup, FollowupId } from "@handijitcom/domain-reminder";
import { FOLLOWUP_LIVE_STATUSES } from "@handijitcom/domain-reminder";
import type { FollowupRule } from "@handijitcom/domain-reminder";
import { REMINDER_TABLES } from "@handijitcom/domain-reminder/sqlite";
import type { RecordService, RecordServiceRow } from "@handijitcom/engine-kit";
import {
  operation,
  operationTable,
  searchClause,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import {
  clientSearchSql,
  FOLLOWUP_KINDS,
  FOLLOWUP_RULE,
  FOLLOWUP_STATUSES,
  followupKindsOf,
  isFollowupKindOf,
  MANUAL_FOLLOWUP,
  measureField,
  practiceError,
  PRACTICE_RECORD_TYPES,
  STEP_KINDS,
} from "@handijitcom/engine-practice-management";
import { z } from "zod";

import { needFile } from "../client";
import { BOOKED_AHEAD, DECEASED } from "../followups";
import { day, id } from "../input";
import { recipientOf } from "../recipient";
import type { PracticeWorld } from "../world";

const { appointment: APPOINTMENT, client: CLIENT } = PRACTICE_RECORD_TYPES;
const LIVE = FOLLOWUP_LIVE_STATUSES.map((status) => `'${status}'`).join(", ");
/** What a visit answers: the calls that were for coming at all. */
const ANSWERED_BY_VISIT = ["control", "no_visit", "absence"];
/** One call, however many reasons: the rows of whoever is called stand together, the earliest first. */
const ONE_CALL =
  "MIN(f.next_on) OVER (PARTITION BY c.contact_id), k.name_sort, c.contact_id";
const MAX_STEPS = 12;
const MAX_DAYS = 3650;

const statusLabel = (status: string): string =>
  (FOLLOWUP_STATUSES.find(({ value }) => value === status) as { label: string })
    .label;
const kindOf = (trigger: string) =>
  FOLLOWUP_KINDS.find((kind) => kind.id === trigger);

/** The days of a rule as its form writes them: "7, 30, 90". */
const stepsOf = (text: string): number[] => {
  const steps = text
    .split(/[\s,;]+/u)
    .filter((part) => part !== "")
    .map(Number);
  if (
    steps.length > MAX_STEPS ||
    steps.some(
      (step, index) =>
        !Number.isInteger(step) ||
        step < 0 ||
        step > MAX_DAYS ||
        step <= (steps[index - 1] ?? -1)
    )
  )
    throw practiceError(
      "INVALID",
      "Günleri küçükten büyüğe, virgülle ayırarak yazın: 7, 30, 90",
      "steps"
    );
  return steps;
};

/** When a rule calls, in words. */
const whenOf = (
  { params, trigger }: FollowupRule,
  text: (ref: TextRef) => string
): string => {
  const kind = kindOf(trigger);
  if (kind !== undefined) {
    const rule = text(kind.rule);
    return (
      params["value"] === 0
        ? // "Kontrol gününden 0 gün önce" is the day itself.
          rule.replace(/n kaç gün önce$/u, "")
        : rule
    ).replace(/kaç/iu, String(params["value"]));
  }
  const steps = params["steps"] as readonly number[];
  const every = params["every"] as number | null;
  return [
    ...(steps.length === 0 ? [] : [`${steps.join(", ")} gün sonra`]),
    ...(every === null
      ? []
      : [`${steps.length === 0 ? "" : "sonra "}${String(every)} günde bir`]),
  ].join(", ");
};

/** The rules of Takip › Kurallar: the program's, and those the practice wrote. */
const ruleRecord = ({
  data,
  program,
  services: { followups },
}: PracticeWorld): RecordService => {
  const { rules } = followups;
  const asRow = (rule: FollowupRule): RecordServiceRow =>
    ({
      id: rule.id,
      version: rule.version,
      name: rule.name,
      trigger: rule.trigger,
      ...(kindOf(rule.trigger) === undefined
        ? {
            steps: (rule.params["steps"] as readonly number[]).join(", "),
            every: rule.params["every"],
            chronic_group: rule.params["group"] ?? null,
          }
        : { [measureField(rule.trigger)]: rule.params["value"] }),
      max_attempts: rule.maxAttempts,
      retry_days: rule.retryDays,
      active: rule.isActive,
      when: whenOf(rule, program.text),
    }) as unknown as RecordServiceRow;
  const find = (ruleId: string): FollowupRule | undefined =>
    rules.list().find((rule) => rule.id === ruleId);

  return {
    get: (ruleId) => {
      const rule = find(ruleId);
      return rule === undefined ? null : asRow(rule);
    },
    list: () => {
      // The program's own kinds first, in the order of the tabs; then the practice's by name.
      const order = (rule: FollowupRule): number => {
        const at = FOLLOWUP_KINDS.findIndex(
          ({ id: kind }) => kind === rule.code
        );
        return at === -1 ? FOLLOWUP_KINDS.length : at;
      };
      const rows = rules
        .list()
        .filter(({ trigger }) => isFollowupKindOf(program, trigger))
        .toSorted((one, other) => order(one) - order(other))
        .map(asRow);
      return { rows, total: rows.length };
    },
    save: ({ id: ruleId, version, values }, previous) => {
      const row = { ...previous, ...values } as Readonly<
        Record<string, unknown>
      >;
      const trigger = row["trigger"] as string;
      if (previous !== null && trigger !== previous["trigger"])
        throw practiceError(
          "INVALID",
          "Kuralın neye göre aradığı değişmez; yeni bir kural ekleyin.",
          "trigger"
        );
      const isOwn = kindOf(trigger) === undefined;
      if (previous === null && !isOwn)
        throw practiceError(
          "CONFLICT",
          `“${program.text((kindOf(trigger) as { label: TextRef }).label)}” kuralı listede var; onu değiştirin.`,
          "trigger"
        );
      const steps = isOwn ? stepsOf((row["steps"] as string | null) ?? "") : [];
      const every = (row["every"] as number | null | undefined) ?? null;
      if (isOwn && steps.length === 0 && every === null)
        throw practiceError(
          "INVALID",
          "Kaç gün sonra aranacağını yazın.",
          "steps"
        );
      const input = {
        name: row["name"] as string,
        params: isOwn
          ? {
              steps,
              every,
              ...(trigger === "diagnosis_group"
                ? { group: row["chronic_group"] }
                : {}),
            }
          : { value: row[measureField(trigger)] },
        maxAttempts: row["max_attempts"] as number,
        retryDays: row["retry_days"] as number,
        isActive: row["active"] !== false,
      };
      return ruleId === null
        ? rules.add({ ...input, trigger }).id
        : rules.update(ruleId as never, version as number, input).id;
    },
    remove: ({ id: ruleId, version }) => {
      if ((find(ruleId) as FollowupRule).code !== null)
        throw practiceError(
          "BLOCKED",
          "Programın kendi kuralı silinmez; “Kullanımda” işaretini kaldırın."
        );
      const user = data.db
        .prepare(
          `SELECT p.name AS name FROM practice_service s JOIN product_product p ON p.id = s.product_id
           WHERE s.followup_rule_id = ? AND s.deleted_at IS NULL LIMIT 1`
        )
        .get(ruleId) as { name: string } | undefined;
      if (user !== undefined)
        throw practiceError(
          "BLOCKED",
          `“${user.name}” bu kuralı kullanıyor; önce hizmetin kartından çıkarın.`
        );
      rules.remove(ruleId as never, version);
    },
  };
};

type Row = {
  readonly id: string;
  readonly version: number;
  readonly kind: string;
  readonly status: string;
  readonly client: string;
  readonly name: string;
  readonly fileNo: string;
  readonly detail: string;
  readonly dueOn: string;
  readonly nextOn: string;
  readonly attempts: number;
  readonly note: string;
  readonly staff: string | null;
  readonly staffName: string | null;
  readonly variant: string;
};

/** `followups`: whom to call again and why, and what came of the calls. */
const followupsModule = (world: PracticeWorld): OperationTable => {
  const { bridge, clock, data, hooks, operations, program, services } = world;
  const { followups: service } = services;
  const kinds = followupKindsOf(program.followups);
  const labelOf = (kind: string): string =>
    program.text(
      (kinds.find((each) => each.id === kind) as { label: TextRef }).label
    );
  /** What an appointment answers. */
  const answeredByBooking = [
    ...ANSWERED_BY_VISIT,
    ...STEP_KINDS.map((kind) => kind.id as string),
    ...program.followups
      .filter((kind) => kind.isAnsweredByBooking === true)
      .map((kind) => kind.id),
  ];
  const { db } = data;
  const FROM = `FROM reminder_followup f
    JOIN practice_client c ON c.id = f.subject_id AND c.deleted_at IS NULL
    JOIN party_contact k ON k.id = c.contact_id
    LEFT JOIN employee_staff e ON e.id = f.assignee_staff_id
    WHERE f.subject_type = '${CLIENT}' AND f.deleted_at IS NULL`;
  const SELECT = `SELECT f.id AS id, f.version AS version, f.trigger_code AS kind,
    f.status AS status, c.id AS client, c.display_name AS name, c.file_no AS fileNo,
    f.detail AS detail, f.due_on AS dueOn, f.next_on AS nextOn, f.attempts AS attempts,
    f.result_note AS note, f.assignee_staff_id AS staff, e.name AS staffName, f.variant AS variant`;

  const viewOf = ({ variant, ...row }: Row) => ({
    ...row,
    kindLabel: labelOf(row.kind),
    statusLabel: statusLabel(row.status),
    isLate: row.nextOn < clock.today(),
    // Randevu ver opens with the service the call is about.
    service:
      row.kind === "service_done"
        ? (db
            .prepare("SELECT id, name FROM product_product WHERE id = ?")
            .get(variant.split("|")[0] as string) as {
            id: string;
            name: string;
          })
        : null,
    recipient: recipientOf(world, row.client),
  });
  const countDue = (): Record<string, number> =>
    Object.fromEntries(
      (
        db
          .prepare(
            `SELECT f.trigger_code AS kind, COUNT(*) AS count ${FROM}
             AND f.status IN (${LIVE}) AND f.next_on <= ? GROUP BY f.trigger_code`
          )
          .all(clock.today()) as { kind: string; count: number }[]
      ).map(({ kind, count }) => [kind, count])
    );
  const answer = ({ id: row, version, status, nextOn }: Followup) => ({
    id: row,
    version,
    status,
    nextOn,
  });
  const liveOf = (clientId: string): Followup[] =>
    service.list({ subject: { type: CLIENT, id: clientId }, limit: 500 }).items;

  // --- What the others' work does to the calls ------------------------------------------------
  hooks.events.on(
    "practice.encounter.closed",
    ({ clientId, encounterId, on }) => {
      for (const row of liveOf(clientId)) {
        const isOwn = row.anchor?.id === encounterId;
        const isAnswered =
          ANSWERED_BY_VISIT.includes(row.trigger) && !isOwn && row.dueOn <= on;
        if (isAnswered) service.close(row.id, row.version, "Geldi.");
        // Closed again after a correction: its calls are written anew below.
        else if (isOwn) {
          const control = db
            .prepare(
              "SELECT next_control_on AS day FROM practice_encounter WHERE id = ?"
            )
            .get(encounterId) as { day: string | null };
          if (row.trigger === "control" && control.day === null)
            service.close(
              row.id,
              row.version,
              `${program.term("control.day")} kaldırıldı.`
            );
          else if (row.trigger === "control")
            reschedule(row, control.day as string);
        }
      }
      service.look(clientId);
      // A newer control day takes the older one's place.
      const controls = liveOf(clientId).filter(
        ({ trigger }) => trigger === "control"
      );
      if (controls.some(({ anchor }) => anchor?.id === encounterId))
        for (const row of controls)
          if (row.anchor?.id !== encounterId)
            service.close(
              row.id,
              row.version,
              `Yeni ${program.term("control.day").toLocaleLowerCase("tr")} verildi.`
            );
    }
  );
  /** An untouched control whose day was corrected waits for the new day. */
  const reschedule = (row: Followup, controlDay: string): void => {
    const rule = service.rules.get(row.ruleId as never);
    const dueOn = addDays(controlDay, -(rule.params["value"] as number));
    if (row.attempts === 0 && dueOn !== row.nextOn && dueOn > clock.today())
      service.postpone(row.id, row.version, dueOn);
  };

  /** Whoever has an hour near the day of their call is not called. */
  const answerByHour = (
    appointmentId: string,
    clientIds: readonly string[],
    startsAt: string
  ): void => {
    const until = addDays(startsAt.slice(0, 10), BOOKED_AHEAD);
    for (const clientId of clientIds)
      for (const row of liveOf(clientId))
        if (answeredByBooking.includes(row.trigger) && row.dueOn <= until)
          service.result(row.id, row.version, {
            outcome: "booked",
            note: "Randevu verildi.",
            booking: { type: APPOINTMENT, id: appointmentId },
          });
  };
  hooks.events.on(
    "practice.appointment.booked",
    ({ appointmentId, clientIds, followup, startsAt }) => {
      if (followup !== null) {
        const row = service.get(followup as FollowupId);
        service.result(row.id, row.version, {
          outcome: "booked",
          booking: { type: APPOINTMENT, id: appointmentId },
        });
      }
      answerByHour(appointmentId, clientIds, startsAt);
    }
  );
  hooks.events.on(
    "practice.appointment.restored",
    ({ appointmentId, clientIds, startsAt }) => {
      answerByHour(appointmentId, clientIds, startsAt);
    }
  );
  /** Opened again, it waits for its own day. */
  const openAgain = (row: {
    readonly id: FollowupId;
    readonly version: number;
    readonly dueOn: string;
  }): void => {
    const { version } = service.reopen(row.id, row.version);
    if (row.dueOn > clock.today()) service.postpone(row.id, version, row.dueOn);
  };
  hooks.events.on("practice.client.deceased", ({ clientId }) => {
    for (const row of liveOf(clientId))
      service.close(row.id, row.version, DECEASED);
  });
  hooks.events.on("practice.client.living", ({ clientId }) => {
    for (const row of service.list({
      subject: { type: CLIENT, id: clientId },
      statuses: ["closed"],
      limit: 500,
    }).items)
      if (row.resultNote === DECEASED) openAgain(row);
    for (const { id, startsAt } of db
      .prepare(
        `SELECT t.id AS id, s.starts_at AS startsAt FROM practice_appointment t
         JOIN scheduling_appointment s ON s.id = t.source_id AND s.status = 'booked'
         WHERE t.client_id = ? AND t.deleted_at IS NULL AND s.starts_at >= ?`
      )
      .all(clientId, clock.today()) as { id: string; startsAt: string }[])
      answerByHour(id, [clientId], startsAt);
    service.look(clientId);
  });
  /** An hour that came to nothing: whoever was to come is called again. */
  const release = (
    appointmentId: string,
    clientIds: readonly string[]
  ): void => {
    for (const row of db
      .prepare(
        `SELECT id, version, due_on AS dueOn FROM reminder_followup
         WHERE booking_type = '${APPOINTMENT}' AND booking_id = ? AND status = 'booked'
           AND deleted_at IS NULL AND subject_id IN (SELECT value FROM json_each(?))`
      )
      .all(appointmentId, JSON.stringify(clientIds)) as {
      id: FollowupId;
      version: number;
      dueOn: string;
    }[])
      openAgain(row);
  };
  hooks.events.on(
    "practice.appointment.cancelled",
    ({ appointmentId, clientIds }) => {
      release(appointmentId, clientIds);
    }
  );
  hooks.events.on(
    "practice.appointment.reassigned",
    ({ appointmentId, from, startsAt, to }) => {
      release(appointmentId, [from]);
      answerByHour(appointmentId, [to], startsAt);
    }
  );
  hooks.events.on(
    "practice.appointment.no_show",
    ({ appointmentId, clientId }) => {
      release(appointmentId, [clientId]);
      service.look(clientId);
    }
  );
  // Nobody is called to buy more of what they gave up.
  hooks.events.on("practice.package.cancelled", ({ clientId }) => {
    const closedOf = db.prepare(
      `SELECT 1 FROM entitlement_movement WHERE package_id = ? AND kind = 'close'
         AND reversed_by IS NULL AND reverses_id IS NULL AND deleted_at IS NULL`
    );
    for (const row of liveOf(clientId))
      if (
        row.trigger === "entitlement_low" &&
        closedOf.get((row.anchor as { id: string }).id) !== undefined
      )
        service.close(row.id, row.version, "Paket iptal edildi.");
  });
  hooks.staffWork.push({
    preview: (staffId) => [
      {
        key: "followups",
        label: "Açık takip",
        count: service.list({ assigneeStaffId: staffId, limit: 1 }).total,
      },
    ],
    handover: (staffId, targets, targetOf) => {
      const open = db
        .prepare(
          `SELECT id, version, subject_id AS client FROM reminder_followup
           WHERE assignee_staff_id = ? AND deleted_at IS NULL AND status IN (${LIVE})
           ORDER BY next_on, id`
        )
        .all(staffId) as { id: FollowupId; version: number; client: string }[];
      open.forEach((row, index) => {
        service.assign(
          row.id,
          row.version,
          targetOf.get(row.client) ??
            (targets[index % targets.length] as string)
        );
      });
    },
  });
  hooks.clientSummary.push((clientId) => ({
    followups: liveOf(clientId).map((row) => ({
      ...answer(row),
      kindLabel: labelOf(row.trigger),
      detail: row.detail,
    })),
  }));
  hooks.dossier.push((clientId) => [
    {
      name: "Takip",
      columns: [
        { header: "Gün", kind: "date" },
        { header: "Neden" },
        { header: "Ayrıntı", width: 40 },
        { header: "Durum" },
        { header: "Not", width: 40 },
      ],
      rows: (
        db
          .prepare(`${SELECT} ${FROM} AND c.id = ? ORDER BY f.due_on, f.id`)
          .all(clientId) as Row[]
      ).map((row) => [
        new Date(`${row.dueOn}T00:00:00Z`),
        labelOf(row.kind),
        row.detail,
        statusLabel(row.status),
        row.note,
      ]),
    },
  ]);
  hooks.disposalGroups.push(({ files }) => [
    {
      table: REMINDER_TABLES.followup,
      ids: (
        db
          .prepare(
            `SELECT id FROM reminder_followup WHERE subject_type = '${CLIENT}'
              AND subject_id IN (SELECT value FROM json_each(?))`
          )
          .all(JSON.stringify(files)) as { id: string }[]
      ).map((row) => row.id),
      action: "delete",
    },
  ]);

  const row = { id, version: z.number().int().min(1) };
  const note = z.string().trim().max(1000).default("");
  return {
    ...bridge(FOLLOWUP_RULE, ruleRecord(world)),
    ...operationTable(operations, "followups", {
      "followups.scan": operation({
        input: z.object({}).optional(),
        write: true,
        run: () => service.lookAll(),
      }),
      "followups.list": operation({
        input: z.object({
          kinds: z
            .array(
              z.enum(kinds.map((kind) => kind.id) as [string, ...string[]])
            )
            .default([]),
          /** `due`: to call by today; `later`: after it; `done`: finished. */
          view: z.enum(["due", "later", "done"]).default("due"),
          staff: id.nullable().default(null),
          client: id.nullable().default(null),
          search: z.string().default(""),
          limit: z.number().int().min(1).max(500).default(50),
          offset: z.number().int().min(0).default(0),
        }),
        run: ({ kinds: asked, view, staff, client, search, limit, offset }) => {
          const found = searchClause(clientSearchSql("c"), search);
          const where = [
            view === "done"
              ? `f.status NOT IN (${LIVE})`
              : `f.status IN (${LIVE}) AND f.next_on ${view === "due" ? "<=" : ">"} @today`,
            ...(asked.length === 0
              ? []
              : ["f.trigger_code IN (SELECT value FROM json_each(@kinds))"]),
            ...(staff === null ? [] : ["f.assignee_staff_id = @staff"]),
            ...(client === null ? [] : ["c.id = @client"]),
            ...(found.sql === "" ? [] : [found.sql]),
          ].join(" AND ");
          const params = {
            ...(view === "done" ? {} : { today: clock.today() }),
            ...(asked.length === 0 ? {} : { kinds: JSON.stringify(asked) }),
            ...(staff === null ? {} : { staff }),
            ...(client === null ? {} : { client }),
          };
          const { total } = db
            .prepare(`SELECT COUNT(*) AS total ${FROM} AND ${where}`)
            .get(params as never, ...found.params) as { total: number };
          return {
            rows: (
              db
                .prepare(
                  `${SELECT} ${FROM} AND ${where}
                   ORDER BY ${view === "done" ? "f.closed_at DESC" : `${ONE_CALL}, f.next_on, c.display_name_sort`}, f.id
                   LIMIT ${String(limit)} OFFSET ${String(offset)}`
                )
                .all(params as never, ...found.params) as Row[]
            ).map(viewOf),
            total,
            counts: countDue(),
          };
        },
      }),
      "followups.add": operation({
        input: z.object({
          client: id,
          dueOn: day,
          detail: z.string().trim().min(1, "Neden aranacağını yazın.").max(200),
          staff: id.nullable().default(null),
        }),
        undo: "Takip eklendi",
        run: ({ client, dueOn, detail, staff }) =>
          answer(
            service.add({
              trigger: MANUAL_FOLLOWUP.id,
              subject: { type: CLIENT, id: needFile(world, client).id },
              dueOn,
              detail,
              assigneeStaffId: staff,
            })
          ),
      }),
      "followups.result": operation({
        input: z.object({
          ...row,
          outcome: z.enum(["reached", "unreachable", "declined"]),
          note,
          nextOn: day.nullable().default(null),
        }),
        undo: "Arama sonucu yazıldı",
        run: ({ id: followup, version, nextOn, ...result }) =>
          answer(
            service.result(followup as FollowupId, version, {
              ...result,
              ...(result.outcome === "declined" ? {} : { nextOn }),
            })
          ),
      }),
      "followups.postpone": operation({
        input: z.object({ ...row, until: day }),
        undo: "Takip ertelendi",
        run: ({ id: followup, version, until }) =>
          answer(service.postpone(followup as FollowupId, version, until)),
      }),
      "followups.assign": operation({
        input: z.object({ ...row, staff: id.nullable() }),
        undo: "Takibin sorumlusu değişti",
        run: ({ id: followup, version, staff }) =>
          answer(service.assign(followup as FollowupId, version, staff)),
      }),
      "followups.close": operation({
        input: z.object({ ...row, note }),
        undo: "Takip kapatıldı",
        run: ({ id: followup, version, note: why }) =>
          answer(service.close(followup as FollowupId, version, why)),
      }),
      "followups.reopen": operation({
        input: z.object(row),
        undo: "Takip yeniden açıldı",
        run: ({ id: followup, version }) =>
          answer(service.reopen(followup as FollowupId, version)),
      }),
    }),
  };
};

export { followupsModule };
