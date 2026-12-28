import type { DataContext } from "@handijitcom/data/sqlite";
import { addDays } from "@handijitcom/date";
import { FOLLOWUP_LIVE_STATUSES } from "@handijitcom/domain-reminder";
import type {
  FollowupCandidate,
  FollowupRule,
} from "@handijitcom/domain-reminder";
import { createFollowupService } from "@handijitcom/domain-reminder/sqlite";
import type { FollowupService } from "@handijitcom/domain-reminder/sqlite";
import type { TextRef } from "@handijitcom/engine-kit";
import { createCompanyClock } from "@handijitcom/engine-kit/sqlite";
import {
  FOLLOWUP_KINDS,
  MANUAL_FOLLOWUP,
  PRACTICE_RECORD_TYPES,
  STEP_KINDS,
} from "@handijitcom/engine-practice-management";
import type {
  SectorFollowupKind,
  StepKind,
  ValueKind,
} from "@handijitcom/engine-practice-management";

import { ENTITLEMENT_SOURCES } from "./rights";

const { appointment, client, coverage, encounter, planItem } =
  PRACTICE_RECORD_TYPES;

/** Whoever has not come for three years is not called any more. */
const REACH_DAYS = 1095;
/** What was missed, used up or ran out longer ago than this is not called for. */
const RECENT_DAYS = 90;

/** The days a rule of steps counts from what was done. */
type Steps = {
  readonly steps: readonly number[];
  /** After the last step, again every so many days; null for never. */
  readonly every: number | null;
};

/**
 * The days a rule calls on, counted from what was done: the latest that has come and the next.
 * An older one that nobody answered gives way, so a vaccine's yearly call does not pile up.
 */
const stepsAround = (
  { steps, every }: Steps,
  from: string,
  today: string
): readonly { readonly nth: string; readonly on: string }[] => {
  const days = steps.map((step, index) => ({
    nth: `s${String(index + 1)}`,
    on: addDays(from, step),
  }));
  if (every !== null) {
    const start = steps.at(-1) ?? 0;
    for (let time = 1; ; time += 1) {
      const on = addDays(from, start + every * time);
      days.push({ nth: `r${String(time)}`, on });
      if (on > today) break;
    }
  }
  const come = days.filter(({ on }) => on <= today).slice(-1);
  return [...come, ...days.filter(({ on }) => on > today).slice(0, 1)];
};

/** An hour given this many days before a call falls due is the call's answer. */
const BOOKED_AHEAD = 7;

/**
 * Whether a file (`x` its id's column) has a time from a day on (`from`, an SQL text): nobody is
 * called for a time they have. A group's session is its members' too.
 */
const coming = (x: string, from: string): string =>
  `(EXISTS (SELECT 1 FROM practice_appointment n
      JOIN scheduling_appointment m ON m.id = n.source_id AND m.status IN ('booked','arrived')
      WHERE n.client_id = ${x} AND n.deleted_at IS NULL AND m.starts_at >= ${from})
    OR EXISTS (SELECT 1 FROM practice_client_group_member g
      JOIN practice_appointment n ON n.group_id = g.group_id AND n.deleted_at IS NULL
      JOIN scheduling_session m ON m.id = n.source_id AND m.status = 'planned'
      WHERE g.client_id = ${x} AND g.deleted_at IS NULL AND g.left_on IS NULL
        AND m.starts_at >= ${from}))`;

/** Whom each kind of rule finds; of one file when it is named, else of all of them. */
type Find = (
  rule: FollowupRule,
  today: string,
  client: string | null
) => FollowupCandidate[];

type Text = (ref: TextRef) => string;

const dotted = (on: string): string => on.split("-").reverse().join(".");

const createFinds = (
  { db }: Pick<DataContext, "db">,
  text: Text
): Readonly<Record<StepKind | ValueKind, Find>> => {
  /** Rows of a question that has a `/* of column *\/` where one file is asked for. */
  const all = <Row>(
    sql: string,
    params: Readonly<Record<string, number | string>>,
    file: string | null
  ): Row[] =>
    db
      .prepare(
        sql.replaceAll(/\/\* of (\S+) \*\//gu, (_, column: string) =>
          file === null ? "" : `AND ${column} = @file`
        )
      )
      .all({ ...params, ...(file === null ? {} : { file }) } as never) as Row[];
  const fileOf = (id: string) => ({ type: client, id });
  const measure = ({ params }: FollowupRule): number =>
    params["value"] as number;
  const reach = (today: string): string => addDays(today, -REACH_DAYS);
  type Visit = {
    readonly id: string;
    readonly client: string;
    readonly staff: string;
    readonly on: string;
  };
  /** A candidate for each step of a rule since each visit. */
  const stepped = (
    { params }: FollowupRule,
    today: string,
    visits: readonly (Visit & {
      readonly key: string;
      readonly name: string;
    })[]
  ): FollowupCandidate[] =>
    visits.flatMap((visit) =>
      stepsAround(params as unknown as Steps, visit.on, today).map(
        ({ nth, on }) => ({
          subject: fileOf(visit.client),
          anchor: { type: encounter, id: visit.id },
          variant: `${visit.key}|${nth}`,
          dueOn: on,
          detail: visit.name,
          assigneeStaffId: visit.staff,
        })
      )
    );
  /** The newest closed encounter of each file that has a column written. */
  const newest = (condition: string): string =>
    `(SELECT * FROM (SELECT e.*, ROW_NUMBER() OVER (
          PARTITION BY client_id ORDER BY started_at DESC, id DESC) AS nth
        FROM practice_encounter e WHERE status = 'closed' AND deleted_at IS NULL
          AND seen_on >= @reach ${condition} /* of client_id */) WHERE nth = 1)`;

  return {
    control: (rule, today, file) =>
      all<Visit>(
        `SELECT v.id AS id, v.client_id AS client, v.staff_id AS staff, v.next_control_on AS "on"
         FROM ${newest("AND next_control_on IS NOT NULL")} v
         -- Whoever came once the day was near had their control.
         WHERE NOT EXISTS (SELECT 1 FROM practice_encounter l WHERE l.client_id = v.client_id
             AND l.status = 'closed' AND l.deleted_at IS NULL AND l.id <> v.id
             AND l.started_at > v.started_at
             AND l.seen_on >= date(v.next_control_on, @before))
           AND NOT ${coming("v.client_id", "max(@today, date(v.next_control_on, @ahead))")}`,
        {
          today,
          reach: reach(today),
          before: `-${String(measure(rule))} days`,
          ahead: `-${String(measure(rule) + BOOKED_AHEAD)} days`,
        },
        file
      ).map((row) => ({
        subject: fileOf(row.client),
        anchor: { type: encounter, id: row.id },
        dueOn: addDays(row.on, -measure(rule)),
        detail: `${text({ term: "control.day" })} ${dotted(row.on)}`,
        assigneeStaffId: row.staff,
      })),
    plan_item_postponed: (rule, today, file) =>
      all<Visit & { name: string; reason: string }>(
        `SELECT i.id AS id, p.client_id AS client, p.staff_id AS staff, i.remind_on AS "on",
           q.name AS name, i.reason AS reason
         FROM practice_plan_item i JOIN practice_plan p ON p.id = i.plan_id
           AND p.deleted_at IS NULL AND p.status <> 'superseded'
         JOIN practice_service s ON s.id = i.service_id JOIN product_product q ON q.id = s.product_id
         WHERE i.deleted_at IS NULL AND i.status IN ('declined','postponed')
           AND i.remind_on >= @reach /* of p.client_id */`,
        { reach: reach(today) },
        file
      ).map((row) => ({
        subject: fileOf(row.client),
        anchor: { type: planItem, id: row.id },
        dueOn: addDays(row.on, -measure(rule)),
        detail: `${row.name} · ${row.reason}`,
        assigneeStaffId: row.staff,
      })),
    no_visit: (rule, today, file) =>
      all<Visit>(
        `SELECT v.id AS id, v.client_id AS client, v.staff_id AS staff, v.seen_on AS "on"
         FROM ${newest("")} v
         WHERE v.seen_on <= @since AND NOT EXISTS (
             SELECT 1 FROM practice_encounter l WHERE l.client_id = v.client_id
               AND l.status = 'closed' AND l.deleted_at IS NULL AND l.next_control_on >= @today)
           AND NOT ${coming("v.client_id", "@today")}`,
        { today, reach: reach(today), since: addDays(today, -measure(rule)) },
        file
      ).map((row) => ({
        subject: fileOf(row.client),
        anchor: { type: encounter, id: row.id },
        dueOn: addDays(row.on, measure(rule)),
        detail: `Son gelişi ${dotted(row.on)}`,
        assigneeStaffId: row.staff,
      })),
    document_expiry: (rule, today, file) =>
      all<Omit<Visit, "staff"> & { type: string; name: string }>(
        `SELECT '${coverage}' AS type, c.id AS id, c.client_id AS client, c.valid_to AS "on",
           k.name || CASE c.policy_no WHEN '' THEN '' ELSE ' ' || c.policy_no END AS name
         FROM practice_coverage c JOIN party_account a ON a.id = c.institution_account_id
         JOIN party_contact k ON k.id = a.contact_id
         WHERE c.deleted_at IS NULL AND c.valid_to BETWEEN @from AND @to /* of c.client_id */
           AND NOT EXISTS (
           SELECT 1 FROM practice_coverage n WHERE n.client_id = c.client_id AND n.deleted_at IS NULL
             AND n.institution_account_id = c.institution_account_id AND n.id <> c.id
             AND (n.valid_to IS NULL OR n.valid_to > c.valid_to))
         UNION ALL
         SELECT 'attachment.document', d.id, d.entity_id, d.expires_on, d.title
         FROM attachment_document d WHERE d.entity_type = '${client}' AND d.deleted_at IS NULL
           AND d.cancelled_at IS NULL AND d.expires_on BETWEEN @from AND @to /* of d.entity_id */`,
        {
          from: addDays(today, -RECENT_DAYS),
          to: addDays(today, measure(rule)),
        },
        file
      ).map((row) => ({
        subject: fileOf(row.client),
        anchor: { type: row.type, id: row.id },
        // A paper whose day was written again is another one to ask for.
        variant: row.on,
        dueOn: addDays(row.on, -measure(rule)),
        detail: `${row.name} · ${dotted(row.on)}`,
      })),
    // A report's sessions are given anew each month: their running out is nobody's to be called for.
    entitlement_low: (rule, today, file) =>
      all<Omit<Visit, "staff"> & { left: number; name: string }>(
        `SELECT * FROM (
           SELECT k.id AS id, k.owner_id AS client, SUM(m.units) AS left, q.name AS name,
             MAX(CASE WHEN m.kind = 'consume' THEN m.occurred_on END) AS "on",
             -- One that was given up runs out for nobody.
             SUM(m.kind = 'close' AND m.reversed_by IS NULL AND m.reverses_id IS NULL) AS given_up
           FROM entitlement_package k
           JOIN entitlement_movement m ON m.package_id = k.id AND m.deleted_at IS NULL
           JOIN practice_service s ON 's' || replace(s.id, '-', '') = k.kind
           JOIN product_product q ON q.id = s.product_id
           WHERE k.owner_type = '${client}' AND k.deleted_at IS NULL /* of k.owner_id */
             AND k.source_type <> '${ENTITLEMENT_SOURCES.report}'
             AND k.starts_on <= @today AND (k.expires_on IS NULL OR k.expires_on >= @today)
           GROUP BY k.id) WHERE "on" >= @from AND left <= @low AND given_up = 0`,
        { today, from: addDays(today, -RECENT_DAYS), low: measure(rule) },
        file
      ).map((row) => ({
        subject: fileOf(row.client),
        anchor: { type: "entitlement.package", id: row.id },
        dueOn: row.on,
        detail:
          row.left <= 0
            ? `${row.name}, bitti`
            : `${row.name}, ${String(row.left)} kaldı`,
      })),
    absence: (rule, today, file) =>
      all<Omit<Visit, "staff"> & { count: number }>(
        `SELECT * FROM (
           SELECT a.client_id AS client, COUNT(*) AS count, MAX(a.id) AS id,
             substr(MAX(m.starts_at), 1, 10) AS "on"
           FROM practice_appointment a
           JOIN scheduling_appointment m ON m.id = a.source_id AND m.status = 'no_show'
           WHERE a.deleted_at IS NULL AND m.starts_at >= @from /* of a.client_id */
             AND substr(m.starts_at, 1, 10) > COALESCE(
             (SELECT MAX(e.seen_on) FROM practice_encounter e WHERE e.client_id = a.client_id
               AND e.status = 'closed' AND e.deleted_at IS NULL), '')
           GROUP BY a.client_id) t
         WHERE count >= @many AND NOT ${coming("t.client", "@today")}`,
        { today, from: addDays(today, -RECENT_DAYS), many: measure(rule) },
        file
      ).map((row) => ({
        subject: fileOf(row.client),
        anchor: { type: appointment, id: row.id },
        dueOn: row.on,
        detail: `${String(row.count)} kez gelmedi`,
      })),
    service_done: (rule, today, file) =>
      stepped(
        rule,
        today,
        all(
          `SELECT id, client, staff, "on", key, name FROM (
             SELECT e.id AS id, e.client_id AS client, e.staff_id AS staff, e.seen_on AS "on",
               s.id AS key, q.name AS name, ROW_NUMBER() OVER (
                 PARTITION BY e.client_id, s.id ORDER BY e.started_at DESC, e.id DESC) AS nth
             FROM practice_encounter e, json_each(e.services_json) d
             JOIN practice_service s ON s.id = json_extract(d.value, '$.service')
               AND s.followup_rule_id = @rule
             JOIN product_product q ON q.id = s.product_id
             WHERE e.status = 'closed' AND e.deleted_at IS NULL AND e.seen_on >= @reach
               AND e.services_json <> '[]' /* of e.client_id */)
           WHERE nth = 1`,
          { reach: reach(today), rule: rule.id },
          file
        )
      ),
    diagnosis_group: (rule, today, file) =>
      stepped(
        rule,
        today,
        all(
          `SELECT id, client, staff, "on", '' AS key, name FROM (
             SELECT e.id AS id, e.client_id AS client, e.staff_id AS staff, e.seen_on AS "on",
               d.chronic_group AS name, ROW_NUMBER() OVER (
                 PARTITION BY e.client_id ORDER BY e.started_at DESC, e.id DESC) AS nth
             FROM practice_diagnosis d JOIN practice_encounter e ON e.id = d.encounter_id
             WHERE d.deleted_at IS NULL AND d.chronic_group <> ''
               AND practice_fold(d.chronic_group) = practice_fold(@group)
               AND e.status = 'closed' AND e.deleted_at IS NULL AND e.seen_on >= @reach
               /* of e.client_id */)
           WHERE nth = 1`,
          { reach: reach(today), group: rule.params["group"] as string },
          file
        )
      ),
  };
};

/** The follow-ups of one open file (domain-reminder's), and what the engine asks of them. */
/** What closes the hours and the calls of the deceased, and opens them again with the file. */
const DECEASED = "Vefat etti.";

type PracticeFollowups = FollowupService & {
  /** Opens what the rules find of one file now, without waiting for the night. */
  readonly look: (clientId: string) => void;
  /** The same for every file: what a new day brings. */
  readonly lookAll: () => {
    readonly added: number;
    readonly reopened: number;
    readonly closed: number;
  };
};

const createFollowups = (
  data: DataContext,
  /** The sector's own reasons: nothing looks for them, the sector writes them. */
  own: readonly SectorFollowupKind[],
  text: Text
): PracticeFollowups => {
  const finds = createFinds(data, text);
  const { today } = createCompanyClock(data);
  const kinds = [...FOLLOWUP_KINDS, ...STEP_KINDS];
  const service = createFollowupService({
    context: data,
    triggers: [
      ...kinds.map(({ id }) => ({
        id,
        find: ({ rule, today: on }: { rule: FollowupRule; today: string }) =>
          finds[id](rule, on, null),
      })),
      ...[...own, MANUAL_FOLLOWUP].map(({ id }) => ({ id })),
    ],
    isSubjectActive: ({ id }) =>
      data.db
        .prepare(
          "SELECT 1 FROM practice_client WHERE id = ? AND deleted_at IS NULL AND status IN ('active','prospect')"
        )
        .get(id) !== undefined,
  });
  data.transaction(() => {
    service.rules.seed(
      FOLLOWUP_KINDS.map(({ id, label, value }) => ({
        code: id,
        name: text(label),
        trigger: id,
        params: { value },
        retryDays: 3,
      }))
    );
  });
  const look = (clientId: string): void => {
    const on = today();
    for (const rule of service.rules.list()) {
      if (!rule.isActive) continue;
      const find = finds[rule.trigger as StepKind | ValueKind];
      // What had passed and is found again opens again, as the night's look opens it.
      for (const candidate of find(rule, on, clientId))
        service.open(rule.id, candidate);
    }
  };
  const deceased = data.db.prepare(
    `SELECT DISTINCT c.id FROM practice_client c JOIN reminder_followup f
       ON f.subject_type = '${client}' AND f.subject_id = c.id AND f.deleted_at IS NULL
     WHERE c.status = 'deceased' AND f.status IN (${FOLLOWUP_LIVE_STATUSES.map((status) => `'${status}'`).join(", ")})`
  );
  const lookAll: PracticeFollowups["lookAll"] = () => {
    const { added, reopened, closed, failed } = service.scan();
    const [first] = failed;
    if (first !== undefined) throw first.error;
    // A file written deceased by an earlier version still had its calls.
    for (const { id } of deceased.all() as { id: string }[])
      service.closeSubject({ type: client, id });
    return { added, reopened, closed };
  };
  return { ...service, look, lookAll };
};

export type { PracticeFollowups };
export { BOOKED_AHEAD, createFollowups, DECEASED, stepsAround };
