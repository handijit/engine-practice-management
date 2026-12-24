import { newId } from "@handijitcom/data";
import { hasFile } from "@handijitcom/domain-attachment";
import type {
  ConsentRecord,
  Representative,
} from "@handijitcom/domain-privacy";
import {
  CONSENT_NOTICE,
  CONSENT_RECORD,
  HEALTH_DATA_CODE,
  NOTICE_CODE,
  practiceError,
  RELATION,
} from "@handijitcom/engine-practice-management";
import type {
  FilterValue,
  RecordService,
  RecordServiceRow,
} from "@handijitcom/engine-kit";
import {
  allOf,
  inClause,
  operation,
  operationTable,
  readPage,
  searchClause,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import { needFile } from "../client";
import type { ClientFile } from "../client";
import { dayOf } from "../files";
import { id } from "../input";
import { representationOf } from "../privacy";
import type { PracticeWorld } from "../world";

const WRITTEN_ONCE =
  "Rıza kaydı değişmez ve silinmez; yeni bir kayıt ekleyin ya da rızayı geri çekin.";

const refuse = (message: string) => (): never => {
  throw practiceError("WRONG_STATUS", message);
};

/** The topics' wordings: a save with another text publishes the topic's next version. */
const noticeRecord = ({
  clock,
  data,
  privacy,
}: PracticeWorld): RecordService => {
  const from = `privacy_notice n JOIN privacy_notice_revision r ON r.id =
    (SELECT x.id FROM privacy_notice_revision x WHERE x.notice_id = n.id
      ORDER BY x.revision DESC LIMIT 1)`;
  const select = `n.id AS id, n.version AS version, n.created_at AS created_at,
    n.updated_at AS updated_at, n.deleted_at AS deleted_at, n.title AS title,
    n.kind AS notice_kind, n.code AS code, r.text AS text,
    r.effective_on AS effective_on, r.revision AS revision`;
  const get = (noticeId: string): RecordServiceRow | null =>
    (data.db
      .prepare(`SELECT ${select} FROM ${from} WHERE n.id = ?`)
      .get(noticeId) as RecordServiceRow | undefined) ?? null;
  return {
    get,
    list: ({ search, filters, sort, offset, limit }) =>
      readPage<RecordServiceRow>(data.db, {
        select,
        from,
        where: allOf([
          searchClause("practice_fold(n.title)", search),
          inClause("n.kind", (filters["kind"] ?? []) as FilterValue),
        ]),
        orderBy: `n.kind DESC, n.title ${sort.direction === "desc" ? "DESC" : "ASC"}, n.id`,
        offset,
        limit,
      }),
    save: ({ values }, previous) => {
      const value = (field: string): unknown =>
        Object.hasOwn(values, field) ? values[field] : previous?.[field];
      const kind = value("notice_kind") as "notice" | "consent";
      if (previous !== null && kind !== previous["notice_kind"])
        throw practiceError(
          "INVALID",
          "Metnin türü değişmez; yeni bir metin ekleyin.",
          "notice_kind"
        );
      const code =
        previous === null
          ? ((values["code"] ?? `metin-${newId()}`) as string)
          : (previous["code"] as string);
      if (previous === null && privacy.notices.get(code) !== null)
        throw practiceError(
          "CONFLICT",
          "Bu konunun yayınlanmış bir metni var; onu açıp değiştirin.",
          "title"
        );
      return privacy.notices.publish(value("text") as string, {
        code,
        kind,
        title: value("title") as string,
        // A changed text is in force from today unless another day is written.
        effectiveOn: (values["effective_on"] ?? clock.today()) as string,
      }).notice.id;
    },
    remove: refuse(
      "Yayınlanan metin silinmez; kime hangi sürümün verildiği kayıtta kalır."
    ),
    restore: refuse("Yayınlanan metin silinmez."),
  };
};

/** The decisions, newest first. Ledger rows: a new one follows, none changes. */
const consentRecord = (world: PracticeWorld): RecordService => {
  const { data, privacy, services } = world;
  const from = `privacy_consent p
    JOIN practice_client f ON f.id = (SELECT x.id FROM practice_client x
      WHERE x.contact_id = p.contact_id AND x.deleted_at IS NULL
      ORDER BY x.kind DESC, x.created_at, x.id LIMIT 1)
    JOIN privacy_notice n ON n.id = p.notice_id
    JOIN privacy_notice_revision r ON r.id = p.revision_id
    LEFT JOIN party_contact g ON g.id = p.given_by_contact_id`;
  const isLast = `NOT EXISTS (SELECT 1 FROM privacy_consent l
    WHERE l.contact_id = p.contact_id AND l.notice_id = p.notice_id
      AND (l.decided_at, l.id) > (p.decided_at, p.id))`;
  const select = `p.id AS id, p.version AS version, p.created_at AS created_at,
    p.updated_at AS updated_at, p.deleted_at AS deleted_at, f.id AS client,
    n.id AS notice, n.title AS topic, p.decision AS state, p.channel AS given_channel,
    p.decided_at AS decided_at, p.note AS note, r.revision AS revision,
    COALESCE(g.name, p.given_by_name) AS given_by_name,
    (p.decision IN ('acknowledged', 'given') AND ${isLast} AND r.revision =
      (SELECT MAX(x.revision) FROM privacy_notice_revision x WHERE x.notice_id = n.id))
      AS is_standing`;
  const asRow = (raw: RecordServiceRow): RecordServiceRow => ({
    ...raw,
    decision:
      raw["state"] === "given" || raw["state"] === "refused"
        ? raw["state"]
        : null,
    is_standing: raw["is_standing"] === 1,
    given_on: dayOf(raw["decided_at"]),
    given_by: null,
    document: null,
  });
  const clientClause = (value: FilterValue) => {
    const inner = inClause("x.id", value);
    return inner.sql === ""
      ? inner
      : {
          sql: `p.contact_id IN (SELECT x.contact_id FROM practice_client x WHERE ${inner.sql})`,
          params: inner.params,
        };
  };
  return {
    get: (consentId) => {
      const raw = data.db
        .prepare(`SELECT ${select} FROM ${from} WHERE p.id = ?`)
        .get(consentId) as RecordServiceRow | undefined;
      return raw === undefined ? null : asRow(raw);
    },
    list: ({ search, filters, sort, offset, limit }) => {
      const page = readPage<RecordServiceRow>(data.db, {
        select,
        from,
        where: allOf([
          searchClause("f.search", search),
          clientClause((filters["client"] ?? []) as FilterValue),
          inClause("n.id", (filters["notice"] ?? []) as FilterValue),
          inClause("p.decision", (filters["state"] ?? []) as FilterValue),
        ]),
        orderBy: `p.decided_at ${sort.direction === "asc" ? "ASC" : "DESC"}, p.id DESC`,
        offset,
        limit,
      });
      return { rows: page.rows.map(asRow), total: page.total };
    },
    save: ({ values }, previous) => {
      if (previous !== null) refuse(WRITTEN_ONCE)();
      const file = needFile(world, values["client"] as string);
      const notice = privacy.notices.get(values["notice"] as string);
      if (notice?.current === null || notice === null)
        throw practiceError(
          "INVALID",
          "Yayınlanmış bir metin seçin.",
          "notice"
        );
      const channel = values["given_channel"] as
        "paper" | "signature" | "verbal";
      const document =
        typeof values["document"] === "string"
          ? services.attachments.getDocument(values["document"])
          : null;
      if (
        document !== null &&
        !(
          document.entityType === "practice.client" &&
          document.entityId === file.id
        )
      )
        throw practiceError(
          "INVALID",
          "Belge bu dosyaya ait değil.",
          "document"
        );
      // Written down without its file, a paper says nothing of a signature yet.
      if (channel === "paper" && (document === null || !hasFile(document)))
        throw practiceError(
          "INVALID",
          "Islak imzalı kâğıdın taranmış hâlini ekleyin.",
          "document"
        );
      const isConsent = notice.kind !== "notice";
      if (isConsent && (values["decision"] ?? null) === null)
        throw practiceError(
          "INVALID",
          "Rıza verildi mi, verilmedi mi, seçin.",
          "decision"
        );
      const today = world.clock.today();
      const day = (values["given_on"] ?? today) as string;
      if (day > today)
        throw practiceError("INVALID", "İleri bir gün yazılamaz.", "given_on");
      return privacy.consents.record({
        contactId: file.contact_id,
        revisionId: notice.current.id,
        channel,
        ...(isConsent
          ? { decision: values["decision"] as "given" | "refused" }
          : {}),
        // A decision of today says its hour, so that two of one day keep their order.
        ...(day === today ? {} : { at: day }),
        givenBy: giverOf(world, values["given_by"]),
        evidenceHash: document?.current?.hash ?? null,
        note: (values["note"] ?? null) as string | null,
      }).id;
    },
    remove: refuse(WRITTEN_ONCE),
    restore: refuse(WRITTEN_ONCE),
  };
};

/** The relative who answered, with the bond as the paper says it. */
const giverOf = (
  { program, record }: PracticeWorld,
  relationId: unknown
): Partial<Representative> | null => {
  if (typeof relationId !== "string") return null;
  const relation = record(RELATION.id).get(relationId);
  if (relation === null)
    throw practiceError(
      "NOT_FOUND",
      `${program.term("relation")} bulunamadı.`,
      "given_by"
    );
  return {
    contactId: relation["related_id"] as string,
    relation: relation["relation_kind"] as string,
  };
};

/** A topic as the file's Rıza tab shows it. */
type TopicState = {
  readonly notice: string;
  readonly code: string;
  readonly kind: "notice" | "consent";
  readonly title: string;
  /** Whether every person must have it: the notice, and the health data's consent. */
  readonly isRequired: boolean;
  readonly isValid: boolean;
  /** The answer is on the wording in force. */
  readonly isCurrent: boolean;
  readonly latest: ConsentRecord | null;
};

/** `consent`: what was told, what was agreed to, by whom, and what was taken back. */
const consentModule = (world: PracticeWorld): OperationTable => {
  const { bridge, clock, data, hooks, operations, privacy, program, settings } =
    world;
  const records = {
    ...bridge(CONSENT_NOTICE, noticeRecord(world)),
    ...bridge(CONSENT_RECORD, consentRecord(world)),
  };

  const isRequired = (code: string): boolean =>
    code === NOTICE_CODE ||
    (code === HEALTH_DATA_CODE &&
      settings.read("consent.healthProfession") === false);
  const topicsOf = (contactId: string): TopicState[] =>
    privacy.notices.list().map((notice) => {
      const state = privacy.consents.state(contactId, notice.code);
      return {
        notice: notice.id,
        code: notice.code,
        kind: notice.kind,
        title: notice.title,
        isRequired: isRequired(notice.code),
        isValid: state?.valid === true,
        isCurrent: state?.current === true,
        latest: state?.latest ?? null,
      };
    });

  const personOnly = data.db.prepare(
    `SELECT 1 FROM practice_client f JOIN privacy_consent p ON p.contact_id = f.contact_id
      WHERE f.id = ? AND f.kind = 'person' LIMIT 1`
  );
  hooks.fileUses.push((clientId) => personOnly.get(clientId) !== undefined);
  hooks.timeline.push({
    kind: "consent",
    label: "Rıza",
    find: (clientId, { before, limit }) =>
      (
        data.db
          .prepare(
            `SELECT p.id AS id, p.decided_at AS at, n.title AS title, p.decision AS decision
             FROM practice_client f JOIN privacy_consent p ON p.contact_id = f.contact_id
             JOIN privacy_notice n ON n.id = p.notice_id
             WHERE f.id = ? AND p.decided_at < ? ORDER BY p.decided_at DESC, p.id DESC LIMIT ?`
          )
          .all(clientId, before, limit) as {
          id: string;
          at: string;
          title: string;
          decision: string;
        }[]
      ).map(({ id: entryId, at, title, decision }) => ({
        kind: "consent",
        id: entryId,
        at,
        title,
        detail: decision,
      })),
  });
  hooks.clientSummary.push((clientId) => {
    const missing = topicsOf(needFile(world, clientId).contact_id).filter(
      (topic) => topic.isRequired && !(topic.isValid && topic.isCurrent)
    );
    return {
      consentMissing: missing.map(({ title }) => title),
      // Nothing was published yet: the practice has no text to give.
      hasNoticeText: privacy.notices.get(NOTICE_CODE) !== null,
    };
  });

  return {
    ...records,
    ...operationTable(operations, "consent", {
      /** The ready texts not published yet, for a new text to start from. */
      "consent.draft.list": operation({
        input: z.object({}).optional(),
        run: () => ({
          drafts: program.consentTexts.filter(
            ({ code }) => privacy.notices.get(code) === null
          ),
        }),
      }),
      "consent.state": operation({
        input: z.object({ client: id }),
        run: ({ client }) => {
          const file = needFile(world, client);
          return {
            /** An animal's owner answers, by themselves. */
            ...(file.kind === "animal"
              ? { mustBeRepresented: false, representatives: [] }
              : representatives(world, file)),
            topics: topicsOf(file.contact_id),
          };
        },
      }),
      "consent.check": operation({
        input: z.object({ client: id, topic: z.string().min(1) }),
        run: ({ client, topic }) => {
          const state = privacy.consents.state(
            needFile(world, client).contact_id,
            topic
          );
          return {
            isValid: state?.valid === true,
            isCurrent: state?.current === true,
            latest: state?.latest ?? null,
          };
        },
      }),
      "consent.withdraw": operation({
        input: z.object({
          client: id,
          notice: id,
          channel: z.enum(["signature", "paper", "verbal"]),
          givenBy: id.nullable().default(null),
          note: z.string().trim().max(500).nullable().default(null),
        }),
        write: true,
        run: ({ client, notice, channel, givenBy, note }) => {
          const { contact_id } = needFile(world, client);
          const record = privacy.consents.withdraw({
            contactId: contact_id,
            notice,
            channel,
            givenBy: giverOf(world, givenBy),
            note,
          });
          hooks.events.emit({
            type: "practice.consent.withdrawn",
            contactId: contact_id,
            topic: record.code,
          });
          return { id: record.id, on: clock.today() };
        },
      }),
    }),
  };
};

/** Whether a person answers through a relative, and which of them may. */
const representatives = (
  { clock, record, services }: PracticeWorld,
  { id: clientId, contact_id }: ClientFile
) => {
  const { required, contactIds } = representationOf(
    services,
    contact_id,
    clock.today()
  );
  return {
    mustBeRepresented: required,
    representatives: record(RELATION.id)
      .list({
        search: "",
        filters: { client: [clientId] },
        sort: { field: "name", direction: "asc" },
        offset: 0,
        limit: 100,
      })
      .rows.filter((relation) =>
        contactIds.includes(relation["related_id"] as string)
      )
      .map((relation) => ({
        relation: relation.id,
        name: relation["name"],
        kind: relation["relation_kind"],
      })),
  };
};

export { consentModule };
