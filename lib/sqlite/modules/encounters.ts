import { clientSearchSql } from "@handijitcom/engine-practice-management";
import {
  operation,
  operationTable,
  rangeClause,
  tableRecord,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  ENCOUNTER,
  ENCOUNTER_STATUSES,
  practiceError,
} from "@handijitcom/engine-practice-management";
import { z } from "zod";

import { CHARGE_TYPE } from "../charges";
import { cancelling, whyOf } from "../cancelled-money";
import type { CancelWork } from "../cancelled-money";
import { needFile, weightOf } from "../client";
import { ENCOUNTER_TYPE } from "../encounters";
import type { PracticeEncounters } from "../encounters";
import { wallCell } from "../files";
import { day, discountInput, id, reason } from "../input";
import { PRACTICE_TABLE } from "../schema";
import { namesOf, staffNameOf } from "../names";
import { undoable } from "../undoable";
import type { PracticeWorld } from "../world";

const wallTime = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Gün ve saat seçin.");
const long = z.string().max(20_000);
const short = z.string().trim().max(200);

/** What was done and used, as the closing step says it. */
const CLOSING = {
  services: z
    .array(
      z.object({
        service: id,
        quantity: z.number().int().min(1).max(999).default(1),
        price: z
          .number()
          .int()
          .min(0)
          .max(100_000_000_000)
          .nullable()
          .optional(),
        planItem: id.nullable().optional(),
      })
    )
    .max(50)
    .default([]),
  supplies: z
    .array(
      z.object({
        product: id,
        quantity: z.number().int().min(1, "Miktar yazın."),
        lot: id.nullable().optional(),
        price: z
          .number()
          .int()
          .min(0)
          .max(100_000_000_000)
          .nullable()
          .optional(),
      })
    )
    .max(100)
    .optional(),
  nextControlOn: day.nullable().optional(),
  /** Off all that is charged now; left out, what was taken off before it was opened again stays. */
  discount: discountInput.optional(),
};
/** Which encounter ends: one already open, or the one an appointment or an admission is ended with. */
const ENDING = {
  encounter: id.optional(),
  appointment: id.optional(),
  reception: id.optional(),
  staff: id.nullable().optional(),
};

const DIAGNOSES = `(SELECT group_concat(text, ', ') FROM (SELECT CASE d.code WHEN '' THEN d.text
    ELSE d.code || ' ' || d.text END AS text FROM practice_diagnosis d
  WHERE d.encounter_id = t.id AND d.deleted_at IS NULL ORDER BY d.rank, d.created_at, d.id))`;

const SERVICES = `(SELECT group_concat(p.name, ', ' ORDER BY j.key) FROM json_each(t.services_json) j
  JOIN product_product p ON p.id = j.value ->> 'service')`;

/** What was charged for it and what is still owed of that; nothing where nothing was charged. */
const CHARGES_OF = `practice_charge x WHERE x.source_type = 'practice.encounter'
  AND x.source_id = t.id AND x.status = 'live' AND x.deleted_at IS NULL`;
const TOTAL = `(SELECT SUM(x.total) FROM ${CHARGES_OF})`;
const OPEN = `(SELECT SUM(COALESCE((SELECT SUM(o.open_amount) FROM party_movement m
    JOIN party_open_item o ON o.movement_id = m.id
    WHERE m.source_type = '${CHARGE_TYPE}' AND m.source_id = x.id AND m.side = 'debit'), 0))
  FROM ${CHARGES_OF})`;

/** The encounters as a list shows them, without the private note. */
const encounterRecord = ({ data }: PracticeWorld): RecordService => {
  const refuse = (): never => {
    throw practiceError("WRONG_STATUS", "Görüşme kendi sayfasından yazılır.");
  };
  return {
    ...tableRecord(data, {
      table: PRACTICE_TABLE.encounter,
      joins: "JOIN practice_client c ON c.id = t.client_id",
      select: `t.seen_on AS date, t.started_at AS started_at, ${SERVICES} AS services,
        t.client_id AS client,
        t.staff_id AS staff, t.kind AS encounter_kind, ${TOTAL} AS total, ${OPEN} AS open,
        ${DIAGNOSES} AS diagnoses,
        NULLIF(t.shareable_summary, '') AS summary, t.next_control_on AS next_control_on,
        t.status AS encounter_status${namesOf({ client: "t.client_id", staff: "t.staff_id" })}`,
      search: clientSearchSql("c"),
      name: "t.started_at",
      sorts: { date: "t.started_at" },
      filters: {
        client: "t.client_id",
        staff: "t.staff_id",
        status: "t.status",
        date: (value) => rangeClause("t.seen_on", value),
      },
      write: refuse,
    }),
    remove: refuse,
    restore: refuse,
  };
};

/** The encounter that ends: opened here for whoever is ended from the calendar or the desk. */
const endingOf = (
  { program }: Pick<PracticeWorld, "program">,
  encounters: Pick<PracticeEncounters, "open">,
  {
    encounter,
    ...from
  }: {
    readonly encounter?: string | undefined;
    readonly appointment?: string | undefined;
    readonly reception?: string | undefined;
    readonly staff?: string | null | undefined;
  }
): string => {
  if (encounter !== undefined) return encounter;
  if (from.appointment === undefined && from.reception === undefined)
    throw practiceError("INVALID", "Neyin bittiği anlaşılmadı.");
  return encounters.open({
    ...from,
    kind: program.lists.encounterKinds[0] as string,
  })[0] as string;
};

/** `encounters`: what was seen, said and done, and its lock a day after it is closed. */
const encountersModule = (
  world: PracticeWorld,
  encounters: PracticeEncounters,
  cancelWork: CancelWork
): OperationTable => {
  const { bridge, clock, data, hooks, operations, program, services } = world;
  const all = <Row>(sql: string, ...params: (string | number)[]): Row[] =>
    data.db.prepare(sql).all(...params) as Row[];
  const nameOfStaff = (staffId: string): string =>
    staffNameOf(world, staffId) as string;

  const nameOfService = (serviceId: string): string =>
    (
      data.db
        .prepare("SELECT name FROM product_product WHERE id = ?")
        .get(serviceId) as { name: string }
    ).name;
  const visitOf = data.db.prepare(
    // The nights of a stay are charged when it ends, not by what was done during it.
    `SELECT t.service_id AS service, p.name AS serviceName, t.plan_item_id AS planItem
     FROM practice_appointment t JOIN product_product p ON p.id = t.service_id
     WHERE t.id = ? AND t.kind <> 'overnight'`
  );

  const partsOf = (encounterId: string) => ({
    diagnoses: all(
      `SELECT id, code_system AS system, code, text, rank, chronic_group AS chronicGroup
       FROM practice_diagnosis WHERE encounter_id = ? AND deleted_at IS NULL
       ORDER BY rank, created_at, id`,
      encounterId
    ),
    medications: all(
      `SELECT id, name, dose, usage, duration
       FROM practice_medication WHERE encounter_id = ? AND deleted_at IS NULL
       ORDER BY created_at, id`,
      encounterId
    ),
    measurements: all(
      `SELECT m.id AS id, m.version AS version, m.measure_type_id AS type, t.name AS name,
         t.unit AS unit, m.qualifier AS qualifier, m.value AS value, m.ref_low AS ref_low,
         m.ref_high AS ref_high
       FROM practice_measurement m JOIN practice_measure_type t ON t.id = m.measure_type_id
       WHERE m.encounter_id = ? AND m.deleted_at IS NULL ORDER BY t.name_sort, m.qualifier, m.id`,
      encounterId
    ),
    addenda: all<{ staff: string }>(
      `SELECT id, text, reason, staff_id AS staff, created_at AS at
       FROM practice_encounter_addendum WHERE encounter_id = ? ORDER BY created_at, id`,
      encounterId
    ).map((row) => ({ ...row, staffName: nameOfStaff(row.staff) })),
  });

  hooks.timeline.push({
    kind: "encounter",
    get label() {
      return program.term("encounter");
    },
    find: (clientId, { before, limit }) =>
      all<{ id: string; at: string; kind: string; diagnoses: string | null }>(
        `SELECT t.id AS id, t.started_at AS at, t.kind AS kind, ${DIAGNOSES} AS diagnoses
         FROM practice_encounter t WHERE t.client_id = ? AND t.started_at < ?
           AND t.status <> 'cancelled' AND t.deleted_at IS NULL
         ORDER BY t.started_at DESC, t.id DESC LIMIT ?`,
        clientId,
        before,
        limit
      ).map(({ kind, diagnoses, ...entry }) => ({
        ...entry,
        kind: "encounter",
        title: kind,
        detail: diagnoses ?? "",
      })),
  });
  hooks.clientSummary.push((clientId) => ({
    openEncounters: all(
      `SELECT id, kind, started_at AS startedAt FROM practice_encounter
       WHERE client_id = ? AND status = 'open' AND deleted_at IS NULL ORDER BY started_at DESC`,
      clientId
    ),
    nextControlOn:
      all<{ on: string }>(
        `SELECT next_control_on AS "on" FROM practice_encounter
         WHERE client_id = ? AND status = 'closed' AND deleted_at IS NULL
           AND next_control_on >= ? ORDER BY started_at DESC LIMIT 1`,
        clientId,
        clock.today()
      )[0]?.on ?? null,
  }));
  hooks.disposalHolds.push((clientId) =>
    all(
      "SELECT 1 FROM practice_encounter WHERE client_id = ? AND status = 'open' AND deleted_at IS NULL LIMIT 1",
      clientId
    ).length === 0
      ? null
      : `Kapanmamış ${program.term("encounter").toLocaleLowerCase("tr")} var.`
  );
  // What a person asks of their file is theirs; the private note is the professional's own.
  const hasDiagnoses = program.isModuleOn("diagnoses");
  hooks.dossier.push((clientId) => [
    {
      name: program.term("encounter.plural"),
      columns: [
        { header: "Tarih", kind: "datetime" },
        { header: "Tür" },
        { header: program.term("staff"), width: 24 },
        { header: program.term("complaint"), width: 40 },
        { header: program.term("findings"), width: 50 },
        ...(hasDiagnoses
          ? [{ header: program.term("diagnosisCode"), width: 40 }]
          : []),
        { header: "Özet", width: 50 },
      ],
      rows: all<{
        at: string;
        kind: string;
        staff: string;
        complaint: string;
        findings: string;
        diagnoses: string | null;
        summary: string;
      }>(
        `SELECT t.started_at AS at, t.kind AS kind, t.staff_id AS staff, t.complaint AS complaint,
           t.findings AS findings, ${DIAGNOSES} AS diagnoses, t.shareable_summary AS summary
         FROM practice_encounter t WHERE t.client_id = ? AND t.status <> 'cancelled'
           AND t.deleted_at IS NULL ORDER BY t.started_at`,
        clientId
      ).map((row) => [
        wallCell(row.at),
        row.kind,
        nameOfStaff(row.staff),
        row.complaint,
        row.findings,
        ...(hasDiagnoses ? [row.diagnoses] : []),
        row.summary,
      ]),
    },
    ...(program.hasMedicines
      ? [
          {
            name: "İlaçlar",
            columns: [
              { header: "Tarih", kind: "date" as const },
              { header: "İlaç", width: 30 },
              { header: "Doz" },
              { header: "Kullanım", width: 30 },
              { header: "Süre" },
            ],
            rows: all<{
              on: string;
              name: string;
              dose: string;
              usage: string;
              duration: string;
            }>(
              `SELECT t.seen_on AS "on", m.name AS name, m.dose AS dose, m.usage AS usage,
           m.duration AS duration
         FROM practice_medication m JOIN practice_encounter t ON t.id = m.encounter_id
         WHERE t.client_id = ? AND t.status <> 'cancelled' AND m.deleted_at IS NULL
         ORDER BY t.started_at, m.created_at`,
              clientId
            ).map((row) => [
              new Date(`${row.on}T00:00:00Z`),
              row.name,
              row.dose,
              row.usage,
              row.duration,
            ]),
          },
        ]
      : []),
  ]);

  return {
    ...bridge(ENCOUNTER, encounterRecord(world)),
    ...operationTable(operations, "encounters", {
      "encounters.get": operation({
        input: z.object({ encounter: id }),
        run: ({ encounter }) => {
          const row = encounters.need(encounter);
          const file = needFile(world, row.client_id);
          return {
            id: row.id,
            version: row.version,
            client: row.client_id,
            clientName: file.display_name,
            alert: file.alert_note,
            group: row.group_id,
            staff: row.staff_id,
            staffName: nameOfStaff(row.staff_id),
            appointment: row.appointment_id,
            kind: row.kind,
            discipline: row.discipline,
            startedAt: row.started_at,
            day: row.seen_on,
            closedAt: row.closed_at,
            lockedAt: row.locked_at,
            isLocked: row.locked_at !== null && row.locked_at <= clock.now(),
            complaint: row.complaint,
            findings: row.findings,
            privateNote: row.private_note,
            summary: row.shareable_summary,
            nextControlOn: row.next_control_on,
            /** What an animal weighed that day: it stands beside the doses, nothing more. */
            weight: file.kind === "animal" ? weightOf(world, row) : null,
            services: encounters.servicesOf(row).map((done) => ({
              ...done,
              serviceName: nameOfService(done.service),
            })),
            /** What the appointment was given for: the closing step starts from it. */
            visit:
              row.appointment_id === null
                ? null
                : visitOf.get(row.appointment_id),
            /** The others of the group's session. */
            others:
              row.appointment_id === null
                ? []
                : all(
                    `SELECT t.id AS id, c.display_name AS name, t.status AS status
                     FROM practice_encounter t JOIN practice_client c ON c.id = t.client_id
                     WHERE t.appointment_id = ? AND t.id <> ? AND t.status <> 'cancelled'
                       AND t.deleted_at IS NULL ORDER BY c.display_name_sort, t.id`,
                    row.appointment_id,
                    row.id
                  ),
            status: row.status,
            statusLabel: (
              ENCOUNTER_STATUSES.find(({ value }) => value === row.status) as {
                label: string;
              }
            ).label,
            responses: services.forms.responses.list({
              owner: { type: ENCOUNTER_TYPE, id: row.id },
              limit: 100,
            }),
            ...partsOf(row.id),
          };
        },
      }),
      "encounters.open": operation({
        input: z.object({
          client: id.nullable().optional(),
          staff: id.nullable().optional(),
          kind: short.min(1, "Türünü seçin."),
          discipline: short.optional(),
          appointment: id.nullable().optional(),
          reception: id.nullable().optional(),
          startedAt: z.iso.datetime().optional(),
        }),
        undo: "Görüşme açıldı",
        run: (what) => ({ ids: encounters.open(what) }),
      }),
      "encounters.save": operation({
        input: z.object({
          encounter: id,
          version: z.number().int().min(1),
          kind: short.min(1, "Türünü seçin.").optional(),
          discipline: short.optional(),
          complaint: long.optional(),
          findings: long.optional(),
          privateNote: long.optional(),
          summary: long.optional(),
          nextControlOn: day.nullable().optional(),
          diagnoses: z
            .array(
              z.object({
                system: z.enum(["free", "icd10"]).default("free"),
                code: short.default(""),
                text: short.min(1, "Tanıyı yazın."),
                rank: z.enum(["primary", "secondary"]).default("primary"),
                chronicGroup: short.default(""),
              })
            )
            .max(30)
            .optional(),
          medications: z
            .array(
              z.object({
                name: short.min(1, "İlacın adını yazın."),
                dose: short.default(""),
                usage: short.default(""),
                duration: short.default(""),
              })
            )
            .max(50)
            .optional(),
          measurements: z
            .array(
              z.object({
                id: id.optional(),
                version: z.number().int().min(1).optional(),
                type: id,
                qualifier: short.default(""),
                value: z.number().int(),
              })
            )
            .max(200)
            .optional(),
        }),
        undo: "Görüşme kaydedildi",
        run: ({ encounter, version, ...what }) => ({
          version: encounters.save(encounter, version, what),
        }),
      }),
      "encounters.shared.save": operation({
        input: z.object({ encounter: id, findings: long }),
        undo: "Ortak not kaydedildi",
        run: ({ encounter, findings }) => {
          encounters.saveShared(encounter, findings);
          return { id: encounter };
        },
      }),
      "encounters.close": operation({
        input: z.object({
          ...ENDING,
          ...CLOSING,
          next: z
            .object({
              service: id,
              startsAt: wallTime,
              staff: id.nullable().optional(),
              resources: z.array(id).max(10).optional(),
              planItem: id.nullable().optional(),
              note: z.string().max(1000).optional(),
              override: z.string().trim().min(1).max(300).nullable().optional(),
            })
            .nullable()
            .optional(),
        }),
        write: true,
        run: ({ appointment, encounter, reception, staff, ...what }) => {
          const ended = endingOf(world, encounters, {
            appointment,
            encounter,
            reception,
            staff,
          });
          return { encounter: ended, ...encounters.close(ended, what) };
        },
      }),
      "encounters.reopen": operation({
        input: z.object({ encounter: id, reason }),
        write: true,
        run: ({ encounter, reason: why }) => {
          encounters.reopen(encounter, why);
          return { id: encounter };
        },
      }),
      "encounters.cancel": operation({
        input: z.object({ encounter: id, ...cancelling }),
        write: true,
        run: ({ encounter, ...said }) => {
          const { client_id: client, status } = encounters.need(encounter);
          return undoable(
            operations,
            "Görüşme iptal edildi",
            status === "closed",
            () =>
              cancelWork(needFile(world, client).account_id, said, () => {
                encounters.cancel(encounter, whyOf(said));
                return { id: encounter };
              })
          );
        },
      }),
      "encounters.restore": operation({
        input: z.object({ encounter: id }),
        undo: "Görüşme iptali geri alındı",
        run: ({ encounter }) => {
          encounters.restore(encounter);
          return { id: encounter };
        },
      }),
      "encounters.addendum": operation({
        input: z.object({
          encounter: id,
          staff: id,
          text: long.trim().min(1, "Notu yazın."),
          reason: z
            .string()
            .trim()
            .min(3, "Nedenini yazın (en az üç harf).")
            .max(300),
        }),
        write: true,
        run: (what) => ({ id: encounters.addendum(what) }),
      }),
    }),
  };
};

export { CLOSING, ENDING, endingOf, encountersModule };
