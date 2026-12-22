import type {
  DisposalMethod,
  DisposalTarget,
  RetentionRule,
  RetentionUnit,
} from "@handijitcom/domain-privacy";
import {
  practiceError,
  PRACTICE_RECORD_TYPES,
  RETENTION_RULE,
} from "@handijitcom/engine-practice-management";
import type { RecordService, RecordServiceRow } from "@handijitcom/engine-kit";
import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import { id, nothing } from "../input";
import type { PracticeWorld } from "../world";

/** The period of a file runs from its last visit; without one, from the day it was opened. */
const ANCHOR = "last_visit";

const asRow = (rule: RetentionRule): RecordServiceRow =>
  ({
    id: rule.id,
    version: rule.version,
    subject: rule.subject,
    period: rule.period,
    unit: rule.unit,
    from_year_end: rule.countFrom === "year_end",
    disposal_method: rule.method,
    legal_basis: rule.legalBasis,
    active: rule.active,
  }) as unknown as RecordServiceRow;

/** The practice's own periods, one for each kind of record. None is there until it writes one. */
const ruleRecord = ({
  privacy: { retention },
}: PracticeWorld): RecordService => ({
  get: (ruleId) => {
    const rule = retention.list().find((each) => each.id === ruleId);
    return rule === undefined ? null : asRow(rule);
  },
  list: () => {
    const rows = retention.list().map(asRow);
    return { rows, total: rows.length };
  },
  save: ({ version, values }, previous) => {
    const value = (field: string): unknown =>
      Object.hasOwn(values, field) ? values[field] : previous?.[field];
    const subject = value("subject") as string;
    if (previous !== null && subject !== previous["subject"])
      throw practiceError(
        "INVALID",
        "Kuralın kayıt türü değişmez; öteki tür için yeni bir kural ekleyin.",
        "subject"
      );
    if (previous === null && retention.get(subject) !== null)
      throw practiceError(
        "CONFLICT",
        "Bu kayıt türünün kuralı var; onu değiştirin.",
        "subject"
      );
    return retention.save({
      subject,
      anchor: ANCHOR,
      period: value("period") as number,
      unit: value("unit") as RetentionUnit,
      countFrom: value("from_year_end") === true ? "year_end" : "anchor",
      method: value("disposal_method") as DisposalMethod,
      legalBasis: value("legal_basis") as string,
      active: value("active") !== false,
      ...(previous === null ? {} : { version: version as number }),
    }).id;
  },
  remove: ({ version }, previous) => {
    retention.remove(previous["subject"] as string, version);
  },
});

const target = z.object({
  subject: z.enum([
    PRACTICE_RECORD_TYPES.contact,
    PRACTICE_RECORD_TYPES.client,
  ]),
  id,
  method: z.enum(["anonymize", "delete"]).optional(),
});
const reason = z.enum(["request", "retention"]);

/** The rows destroyed after a backup was taken, as `onRestored` names them. */
const destroyed = z.object({
  destroyed: z.array(
    z.object({
      table: z.string(),
      id: z.string(),
      anonymized: z.array(z.string()).nullable(),
    })
  ),
});

const UNCLAIMED = "unclaimed";
/**
 * What holds a file, as a person reads it. domain-privacy also counts the rows the held reason
 * leaves behind, and names their tables: a reason that can be acted on is said alone, and a gap
 * of the program's own is said without the table.
 */
const spoken = <H extends { readonly code: string; readonly message: string }>(
  holds: readonly H[]
): H[] => {
  const known = holds.filter(({ code }) => code !== UNCLAIMED);
  return known.length > 0
    ? known
    : holds.slice(0, 1).map((hold) => ({
        ...hold,
        message:
          "Bu dosyaya bağlı bir kayıt türü henüz imha edilemiyor. Han Dijit'i arayın.",
      }));
};

/**
 * `retention`: whose period is over, their destruction and its record. A destruction is started
 * at once and goes on behind the answer: what was cut short is finished at the next opening.
 */
const retentionModule = (world: PracticeWorld): OperationTable => {
  const { bridge, data, operations, privacy } = world;
  const { disposal } = privacy;

  /** Goes on after the answer; a failure leaves the run unfinished, which the status says. */
  const behind = (work: () => Promise<unknown>): void => {
    queueMicrotask(() => {
      work().catch(() => undefined);
    });
  };
  if (disposal.status().unfinished > 0) behind(disposal.resumeAll);

  const personOf = data.db.prepare(
    `SELECT c.name AS name, f.id AS client, f.file_no AS file_no
     FROM party_contact c LEFT JOIN practice_client f ON f.contact_id = c.id
       AND f.kind = 'person' AND f.deleted_at IS NULL WHERE c.id = ?`
  );
  const fileOf = data.db.prepare(
    `SELECT display_name AS name, id AS client, file_no AS file_no
     FROM practice_client WHERE id = ?`
  );
  /** Whom a destruction is about, while they are still known. */
  const named = ({ subject, id: recordId }: DisposalTarget) =>
    (subject === PRACTICE_RECORD_TYPES.contact ? personOf : fileOf).get(
      recordId
    ) as
      | { name: string; client: string | null; file_no: string | null }
      | undefined;

  const start = (
    items: readonly DisposalTarget[],
    why: z.infer<typeof reason>
  ): string => {
    const run = disposal.start({ items, reason: why });
    behind(() => disposal.resume(run));
    return run;
  };

  return {
    ...bridge(RETENTION_RULE, ruleRecord(world)),
    ...operationTable(operations, "retention", {
      "retention.status": operation({
        input: nothing,
        run: () => ({
          ...disposal.status(),
          hasRule: privacy.retention.list().some(({ active }) => active),
        }),
      }),
      "retention.due.list": operation({
        input: z.object({
          limit: z.number().int().min(1).max(500).default(200),
        }),
        run: ({ limit }) => {
          const { items, more } = disposal.due({ limit });
          return {
            rows: items.map((item) => ({ ...item, ...named(item) })),
            hasMore: more,
          };
        },
      }),
      "retention.dispose.plan": operation({
        input: target.extend({ reason: reason.default("request") }),
        run: (asked) => {
          const item = asked as DisposalTarget;
          const plan = disposal.plan({ ...item, reason: asked.reason });
          return {
            ...plan,
            holds: spoken(plan.holds),
            name: named(item)?.name ?? null,
          };
        },
      }),
      "retention.dispose": operation({
        input: z.object({
          items: z.array(target).min(1, "En az bir kayıt seçin.").max(500),
          reason,
        }),
        write: true,
        run: ({ items, reason: why }) => ({
          run: start(items as DisposalTarget[], why),
        }),
      }),
      "retention.resume": operation({
        input: nothing,
        write: true,
        run: () => {
          behind(disposal.resumeAll);
          return { unfinished: disposal.status().unfinished };
        },
      }),
      "retention.runs": operation({
        input: z.object({
          limit: z.number().int().min(1).max(200).default(50),
          offset: z.number().int().min(0).default(0),
        }),
        run: (page) => ({ rows: disposal.runs(page) }),
      }),
      "retention.run.get": operation({
        input: z.object({ id }),
        run: ({ id: runId }) => {
          const run = disposal.get(runId);
          if (run === null)
            throw practiceError("NOT_FOUND", "İmha tutanağı bulunamadı.");
          return run;
        },
      }),
      /** An older backup still has the people destroyed after it: they are destroyed again. */
      "retention.repeat": operation({
        input: destroyed,
        write: true,
        run: ({ destroyed: rows }) => {
          const people = data.db.prepare(
            `SELECT EXISTS (SELECT 1 FROM practice_client f WHERE f.contact_id = c.id
               AND f.kind = 'person') AS has_file
             FROM party_contact c WHERE c.id = ? AND c.deleted_at IS NULL`
          );
          const animals = data.db.prepare(
            "SELECT 1 FROM practice_client WHERE id = ? AND kind = 'animal' AND deleted_at IS NULL"
          );
          const found = rows.flatMap(({ table, id: recordId, anonymized }) => {
            const method: DisposalMethod =
              anonymized === null ? "delete" : "anonymize";
            if (table === "party_contact") {
              const person = people.get(recordId) as
                { has_file: number } | undefined;
              return person === undefined
                ? []
                : [
                    {
                      // The patients first: a relative goes with the file that names them.
                      order: person.has_file === 1 ? 0 : 1,
                      item: {
                        subject: PRACTICE_RECORD_TYPES.contact as string,
                        id: recordId,
                        method,
                      },
                    },
                  ];
            }
            return table === "practice_client" &&
              animals.get(recordId) !== undefined
              ? [
                  {
                    order: 2,
                    item: {
                      subject: PRACTICE_RECORD_TYPES.client as string,
                      id: recordId,
                      method,
                    },
                  },
                ]
              : [];
          });
          found.sort((a, b) => a.order - b.order);
          return {
            run:
              found.length === 0
                ? null
                : start(
                    found.map(({ item }) => item),
                    "request"
                  ),
          };
        },
      }),
    }),
  };
};

export { retentionModule };
