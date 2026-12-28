import { clientNameSql } from "@handijitcom/engine-practice-management";
import { uniqueKey } from "@handijitcom/data";
import { createStore } from "@handijitcom/data/sqlite";
import type { DataContext } from "@handijitcom/data/sqlite";
import {
  activeFields,
  customFieldProblemsOf,
  customValuesPatch,
  isCustomFieldError,
  parseCustomValues,
  validateCustomValues,
} from "@handijitcom/domain-custom-field";
import type {
  CustomFieldDefinition,
  CustomFieldId,
  CustomFieldInput,
} from "@handijitcom/domain-custom-field";
import { reindexCustomValues } from "@handijitcom/domain-custom-field/sqlite";
import type { ResponseId, TemplateId } from "@handijitcom/domain-dynamic-form";
import {
  formOps,
  formTemplateService,
} from "@handijitcom/domain-dynamic-form/sqlite";
import {
  DIAGNOSIS_CODE,
  FORM_KINDS,
  FORM_TEMPLATE,
  MEASURE_TYPE,
  OUTPUT_NAMES,
  practiceError,
  PRACTICE_RECORD_TYPES,
  SCALE_SUMMARY,
} from "@handijitcom/engine-practice-management";
import { EngineError } from "@handijitcom/engine-kit";
import type { RecordService, RecordServiceRow } from "@handijitcom/engine-kit";
import {
  operation,
  operationTable,
  tableRecord,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { sortKeyTr } from "@handijitcom/tr";
import { z } from "zod";

import { needFile } from "../client";
import { checkScores, scoresOf } from "../form-scores";
import type { ScoreRule } from "../form-scores";
import { answers, day, id } from "../input";
import { createMeasurements } from "../measurements";
import { PRACTICE_TABLE } from "../schema";
import { everyRow } from "../every-row";
import type { PracticeWorld } from "../world";

const SCORE = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 });

/** A branch's id as the code domain-dynamic-form keeps the owner's kind with, and back. */
const kindOfBranch = (branch: string): string =>
  `b_${branch.replaceAll("-", "_")}`;
const branchOfKind = (kind: unknown): string | null =>
  typeof kind === "string" && kind.startsWith("b_")
    ? kind.slice(2).replaceAll("_", "-")
    : null;

const templateRecord = ({
  services: { forms },
}: PracticeWorld): RecordService => {
  const service = formTemplateService(forms, {
    targetType: PRACTICE_RECORD_TYPES.client,
    ownerKindField: "discipline",
    kinds: FORM_KINDS.map(({ value }) => value),
  });
  const asRow = (row: RecordServiceRow): RecordServiceRow => ({
    ...row,
    discipline: branchOfKind(row["discipline"]),
  });
  const asKept = <T extends Readonly<Record<string, unknown>>>(values: T): T =>
    typeof values["discipline"] === "string"
      ? { ...values, discipline: kindOfBranch(values["discipline"]) }
      : values;
  return {
    ...service,
    list: (query) => {
      const page = service.list(query);
      return { ...page, rows: page.rows.map(asRow) };
    },
    get: (templateId) => {
      const row = service.get(templateId);
      return row === null ? null : asRow(row);
    },
    save: (item, previous) =>
      service.save(
        { ...item, values: asKept(item.values) },
        previous === null ? null : asKept(previous)
      ),
  };
};

/** The folded key of a code, refused when another live row of the list has it. */
const freeKey = (
  data: DataContext,
  table: "diagnosis_code" | "measure_type",
  code: string,
  previous: RecordServiceRow | null,
  system?: string
): string => {
  const key = uniqueKey(code);
  const other = createStore(data, PRACTICE_TABLE[table]).list({
    where: `code_key = ? AND id <> ?${system === undefined ? "" : " AND code_system = ?"}`,
    params: [
      key,
      previous?.id ?? "",
      ...(system === undefined ? [] : [system]),
    ],
    limit: 1,
  });
  if (other.length > 0)
    throw practiceError("CONFLICT", `${code} kodu listede var.`, "code");
  return key;
};

/** What is measured. Its formula reads the other types, so all of them are checked together. */
const measureRecord = (world: PracticeWorld): RecordService => {
  const { data } = world;
  const measurements = createMeasurements(world);
  const checkFormulas = (code: string): void => {
    const compiled = measurements.compile();
    if (compiled.ok) return;
    const own = compiled.issues.find(({ formula }) => formula === code);
    const [first] = compiled.issues;
    const issue = own ?? (first as (typeof compiled.issues)[number]);
    throw practiceError(
      "INVALID",
      own === undefined
        ? `${issue.formula} ölçümünün formülü bunu okuyor: ${issue.message}`
        : issue.message,
      own === undefined ? "code" : "formula"
    );
  };
  const record = tableRecord(data, {
    table: PRACTICE_TABLE.measure_type,
    select: `t.name AS name, t.code AS code, t.kind AS measure_kind, NULLIF(t.unit, '') AS unit,
      t.min_value AS min_value, t.max_value AS max_value, t.ref_low AS ref_low,
      t.ref_high AS ref_high, NULLIF(t.formula, '') AS formula, t.qualifier_json AS qualifiers`,
    // The computed ones last, in the order they were made: each after what it reads, so that an
    // exported list is read back from the top.
    sorts: {
      code: "t.code_key",
      name: `t.formula <> '', CASE WHEN t.formula <> '' THEN t.created_at ELSE '' END, t.name_sort`,
    },
    read: (row) => ({
      qualifiers: (JSON.parse(row["qualifiers"] as string) as string[]).map(
        (name) => ({ name })
      ),
    }),
    filters: { kind: "t.kind" },
    write: ({ value, previous }) => ({
      kind: value("measure_kind"),
      code: value("code"),
      code_key: freeKey(
        data,
        "measure_type",
        value("code") as string,
        previous
      ),
      name: value("name"),
      name_sort: sortKeyTr(value("name") as string),
      unit: value("unit") ?? "",
      min_value: value("min_value"),
      max_value: value("max_value"),
      ref_low: value("ref_low"),
      ref_high: value("ref_high"),
      formula: value("formula") ?? "",
      qualifier_json: JSON.stringify(
        ((value("qualifiers") ?? []) as { name: string }[]).map(
          ({ name }) => name
        )
      ),
    }),
    saved: (_id, { value }) => {
      checkFormulas(value("code") as string);
    },
    canRemove: ({ id: typeId }) => {
      if (
        data.db
          .prepare(
            "SELECT 1 FROM practice_measurement WHERE measure_type_id = ? AND deleted_at IS NULL LIMIT 1"
          )
          .get(typeId) !== undefined
      )
        throw practiceError(
          "BLOCKED",
          "Bu tiple girilmiş ölçümler var; tip silinmez."
        );
    },
  });
  return {
    ...record,
    remove: (item, previous) => {
      record.remove(item, previous);
      checkFormulas("");
    },
  };
};

const codeRecord = ({ data }: PracticeWorld): RecordService =>
  tableRecord(data, {
    table: PRACTICE_TABLE.diagnosis_code,
    select: `t.code AS code, t.text AS text, t.code_system AS code_system,
      NULLIF(t.chronic_group, '') AS chronic_group`,
    name: "t.code_key",
    keys: { code: "code_key" },
    sorts: { text: "t.text COLLATE NOCASE" },
    write: ({ value, previous }) => ({
      code: value("code"),
      code_key: freeKey(
        data,
        "diagnosis_code",
        value("code") as string,
        previous,
        value("code_system") as string
      ),
      text: value("text"),
      code_system: value("code_system"),
      chronic_group: value("chronic_group") ?? "",
    }),
  });

/** The version of what is there already; without it someone else wrote the row meanwhile. */
const changed = (version: number | null | undefined): number => {
  if (version === null || version === undefined)
    throw practiceError(
      "CONFLICT",
      "Bu kayıt siz bakarken değişti; sayfayı yenileyip yeniden deneyin."
    );
  return version;
};

type Problem = ReturnType<typeof customFieldProblemsOf>[number];

/** The definition's refusals under the editor's own field names. */
const asEngineError = <T>(work: () => T): T => {
  try {
    return work();
  } catch (error) {
    if (!isCustomFieldError(error)) throw error;
    const problems = customFieldProblemsOf(error);
    throw new EngineError((problems[0] as Problem).message, error.code, {
      fields: problems.map(({ path, message }) => ({ field: path, message })),
    });
  }
};

const versioned = z.object({ id, version: z.number().int().min(1) });
const entity = z.enum(["animal", "client"]);

/** `forms`: templates and answers, scores, what is measured, code lists, the user's own fields. */
const formsModule = (world: PracticeWorld): OperationTable => {
  const { bridge, clock, data, hooks, operations, outputs, program, services } =
    world;
  const { customFields, forms } = services;
  const measurements = createMeasurements(world);
  const profiles = createStore(data, PRACTICE_TABLE.form_profile);
  const files = createStore(data, PRACTICE_TABLE.client);
  const records = {
    ...bridge(FORM_TEMPLATE, templateRecord(world)),
    ...bridge(MEASURE_TYPE, measureRecord(world)),
    ...bridge(DIAGNOSIS_CODE, codeRecord(world)),
  };

  const targetOf = (clientId: string) => ({
    type: PRACTICE_RECORD_TYPES.client,
    id: clientId,
  });
  const profileOf = (templateId: string) => {
    const [row] = profiles.list({
      where: "template_id = ?",
      params: [templateId],
      limit: 1,
    });
    return {
      row,
      requiredAtClose: row?.["required_at_close"] === 1,
      scores: JSON.parse(
        (row?.["scores_json"] ?? "[]") as string
      ) as readonly ScoreRule[],
    };
  };
  const responseOf = (responseId: string) => {
    const response = forms.responses.get(responseId as ResponseId);
    if (response === null)
      throw practiceError("NOT_FOUND", "Form bulunamadı; silinmiş olabilir.");
    return response;
  };

  /** The completed scales of a file, the newest first, each with what it adds up to. */
  const scalesOf = (clientId: string) =>
    everyRow((page) =>
      forms.responses.list({ target: targetOf(clientId), ...page })
    )
      .filter(({ completedAt }) => completedAt !== null)
      .flatMap((row) => {
        const rules = profileOf(row.templateId).scores;
        return rules.length === 0
          ? []
          : [
              {
                id: row.id as string,
                template: row.templateId as string,
                name: row.templateName,
                at: row.filledAt,
                scores: scoresOf(rules, responseOf(row.id)),
              },
            ];
      });
  outputs.register({
    code: "scale-summary",
    layouts: { A4: SCALE_SUMMARY },
    title: () => OUTPUT_NAMES["scale-summary"] as string,
    data: (clientId, company) => {
      const file = needFile(world, clientId);
      const filled = scalesOf(file.id);
      if (filled.length === 0)
        throw practiceError("NOT_FOUND", "Doldurulmuş puanlı form yok.");
      return {
        company,
        document: { title: OUTPUT_NAMES["scale-summary"], subtitle: "" },
        clientLabel: program.term("client").toLocaleUpperCase("tr"),
        person: file.display_name,
        fileNo: file.file_no,
        scales: [...new Set(filled.map(({ template }) => template))].map(
          (template) => {
            const of = filled.filter((each) => each.template === template);
            return {
              name: of[0]?.name,
              rows: of.flatMap(({ at, scores }) =>
                scores.map(({ name, value }) => ({
                  on: at,
                  score: name,
                  value: value === null ? "–" : SCORE.format(value / 100),
                }))
              ),
            };
          }
        ),
      };
    },
  });

  hooks.fileUses.push(
    (clientId) =>
      forms.responses.list({ target: targetOf(clientId), limit: 1 }).length > 0
  );
  hooks.timeline.push(
    {
      kind: "form",
      label: "Form",
      find: (clientId, { before, limit }) =>
        (
          data.db
            .prepare(
              `SELECT r.id AS id, r.filled_at AS at, v.name AS title, r.completed_at AS completed
               FROM dynamicform_response r JOIN dynamicform_revision v ON v.id = r.revision_id
               WHERE r.target_type = ? AND r.target_id = ? AND r.filled_at < ?
                 AND r.deleted_at IS NULL ORDER BY r.filled_at DESC, r.id DESC LIMIT ?`
            )
            .all(PRACTICE_RECORD_TYPES.client, clientId, before, limit) as {
            id: string;
            at: string;
            title: string;
            completed: string | null;
          }[]
        ).map(({ completed, ...entry }) => ({
          kind: "form",
          ...entry,
          detail: completed === null ? "open" : "completed",
        })),
    },
    {
      kind: "measurement",
      label: "Ölçüm",
      find: (clientId, { before, limit }) =>
        (
          data.db
            .prepare(
              // One line a day: what was measured on it.
              `SELECT MIN(m.id) AS id, MIN(m.created_at) AS at,
                 GROUP_CONCAT(DISTINCT t.name ORDER BY t.name) AS title
               FROM practice_measurement m JOIN practice_measure_type t ON t.id = m.measure_type_id
               WHERE m.client_id = ? AND m.deleted_at IS NULL GROUP BY m.measured_on
               HAVING MIN(m.created_at) < ? ORDER BY 2 DESC LIMIT ?`
            )
            .all(clientId, before, limit) as {
            id: string;
            at: string;
            title: string;
          }[]
        ).map(({ title, ...entry }) => ({
          kind: "measurement",
          ...entry,
          title: title.replaceAll(",", ", "),
          detail: "",
        })),
    }
  );

  /** The user's own fields of people's or animals' files, as `practice_client` keeps them. */
  const entityOf = (of: z.infer<typeof entity>): string => `practice.${of}`;
  const fieldsOf = (of: z.infer<typeof entity>): CustomFieldDefinition[] =>
    customFields.list({ entity: entityOf(of) });
  const reindexed = ({
    field,
    reindex,
  }: ReturnType<typeof customFields.archive>) => {
    if (reindex) {
      // People and animals share the table, each with fields of their own.
      const kind = field.entity === entityOf("animal") ? "animal" : "person";
      reindexCustomValues(
        {
          ...files,
          list: (query) =>
            files.list({
              ...query,
              where: `${query?.where as string} AND kind = '${kind}'`,
            }),
        },
        customFields.list({ entity: field.entity })
      );
    }
    return field;
  };
  hooks.clientSummary.push((clientId) => {
    const file = files.require(clientId);
    return {
      custom: {
        // The file's own version, which a save of the values names.
        version: file["version"],
        fields: fieldsOf(file["kind"] === "animal" ? "animal" : "client"),
        values: parseCustomValues(file["custom_json"] as string),
      },
    };
  });

  return {
    ...records,
    ...formOps(operations, forms, {
      targetType: PRACTICE_RECORD_TYPES.client,
      now: clock.now,
    }),
    ...operationTable(operations, "forms", {
      "party.custom.save": operation({
        input: z.object({
          client: id,
          version: z.number().int().min(1),
          values: z.record(z.string(), z.unknown()),
        }),
        undo: "Özel alanlar değişti",
        run: ({ client, version, values }) => {
          const file = needFile(world, client);
          const fields = fieldsOf(file.kind === "animal" ? "animal" : "client");
          const checked = validateCustomValues(activeFields(fields), values, {
            previous: parseCustomValues(
              files.require(client)["custom_json"] as string
            ),
          });
          if (!checked.ok)
            throw new EngineError(
              Object.values(checked.errors)[0] as string,
              "INVALID",
              {
                fields: Object.entries(checked.errors).map(
                  ([field, message]) => ({ field, message })
                ),
              }
            );
          const row = files.update(
            client,
            version,
            customValuesPatch(fields, checked.values)
          );
          return { version: row["version"], values: checked.values };
        },
      }),
      "forms.response.list": operation({
        input: z.object({
          client: id,
          template: id.optional(),
          limit: z.number().int().min(1).max(1000).default(100),
          offset: z.number().int().min(0).default(0),
        }),
        run: ({ client, template, limit, offset }) => {
          const target = targetOf(needFile(world, client).id);
          return {
            rows: forms.responses.list({
              target,
              limit,
              offset,
              ...(template === undefined
                ? {}
                : { templateId: template as TemplateId }),
            }),
            ...(data.db
              .prepare(
                `SELECT COUNT(*) AS total FROM dynamicform_response
                   WHERE target_type = ? AND target_id = ? AND deleted_at IS NULL
                     AND template_id = COALESCE(?, template_id)`
              )
              .get(target.type, target.id, template ?? null) as {
              total: number;
            }),
          };
        },
      }),
      /** The forms left half filled, the newest first: Bugün's waiting work. */
      "forms.response.open": operation({
        input: z.object({ limit: z.number().int().min(1).max(200) }),
        run: ({ limit }) => {
          const from = `FROM dynamicform_response r
            JOIN dynamicform_template t ON t.id = r.template_id
            JOIN practice_client c ON c.id = r.target_id AND c.deleted_at IS NULL
            WHERE r.completed_at IS NULL AND r.deleted_at IS NULL
              AND r.target_type = 'practice.client'`;
          return {
            rows: data.db
              .prepare(
                `SELECT r.id AS id, t.name AS name, c.id AS client,
                  ${clientNameSql("c")} AS client_name ${from}
                 ORDER BY r.filled_at DESC, r.id DESC LIMIT ?`
              )
              .all(limit),
            total: (
              data.db.prepare(`SELECT COUNT(*) AS n ${from}`).get() as {
                n: number;
              }
            ).n,
          };
        },
      }),
      "forms.response.get": operation({
        input: z.object({ id }),
        run: ({ id: responseId }) => {
          const response = responseOf(responseId);
          return {
            response,
            scores: scoresOf(profileOf(response.templateId).scores, response),
          };
        },
      }),
      "forms.response.complete": operation({
        input: versioned,
        undo: "Form tamamlandı",
        run: ({ id: responseId, version }) => ({
          version: forms.responses.complete(responseOf(responseId).id, version)
            .version,
        }),
      }),
      /** A completed form is corrected with its reason; the journal keeps both. */
      "forms.response.reopen": operation({
        input: versioned.extend({
          reason: z.string().trim().min(1, "Nedenini yazın.").max(500),
        }),
        undo: "Form yeniden açıldı",
        run: ({ id: responseId, version, reason }) => ({
          version: forms.responses.reopen(
            responseOf(responseId).id,
            version,
            reason
          ).version,
        }),
      }),
      "forms.response.remove": operation({
        input: versioned,
        undo: "Form silindi",
        run: ({ id: responseId, version }) => {
          forms.responses.remove(responseOf(responseId).id, version);
          return { id: responseId };
        },
      }),
      "forms.score": operation({
        input: z.object({ response: id }),
        run: ({ response: responseId }) => {
          const response = responseOf(responseId);
          return {
            scores: scoresOf(profileOf(response.templateId).scores, response),
          };
        },
      }),
      "forms.scores": operation({
        input: z.object({ client: id }),
        run: ({ client }) => ({ rows: scalesOf(needFile(world, client).id) }),
      }),
      "forms.profile.get": operation({
        input: z.object({ template: id }),
        run: ({ template }) => {
          const { requiredAtClose, row, scores } = profileOf(template);
          return {
            version: (row?.["version"] ?? null) as number | null,
            requiredAtClose,
            scores,
          };
        },
      }),
      "forms.profile.save": operation({
        input: z.object({
          template: id,
          version: z.number().int().min(1).nullable(),
          requiredAtClose: z.boolean(),
          scores: z
            .array(
              z.object({
                name: z.string().trim().min(1, "Puanın adını yazın.").max(80),
                formula: z.string().trim().min(1, "Formülü yazın.").max(2000),
              })
            )
            .max(30),
        }),
        undo: "Form ayarı değişti",
        run: ({ template, version, requiredAtClose, scores }) => {
          const detail = forms.templates.get(template as TemplateId);
          if (detail === null)
            throw practiceError("NOT_FOUND", "Form şablonu bulunamadı.");
          checkScores(scores, detail.fields);
          const { row } = profileOf(template);
          const values = {
            template_id: template,
            required_at_close: requiredAtClose,
            scores_json: JSON.stringify(scores),
          };
          const saved =
            row === undefined
              ? profiles.insert(values)
              : profiles.update(row["id"] as string, changed(version), values);
          return { version: saved["version"] };
        },
      }),
      "forms.measure.list": operation({
        input: z.object({ client: id }),
        run: ({ client }) => ({
          rows: (
            data.db
              .prepare(
                `SELECT m.id AS id, m.version AS version, m.measure_type_id AS type,
                   t.name AS name, t.kind AS kind, t.code AS code, t.unit AS unit, m.qualifier AS qualifier,
                   m.value AS value, m.measured_on AS measured_on,
                   m.ref_low AS ref_low, m.ref_high AS ref_high,
                   t.formula <> '' AS is_computed
                 FROM practice_measurement m
                 JOIN practice_measure_type t ON t.id = m.measure_type_id
                 WHERE m.client_id = ? AND m.deleted_at IS NULL
                 ORDER BY m.measured_on DESC, t.name_sort, m.qualifier, m.created_at DESC, m.id`
              )
              .all(needFile(world, client).id) as Record<string, unknown>[]
          ).map((row) => ({
            ...row,
            is_computed: row["is_computed"] === 1,
          })),
          /** Whether the practice keeps laboratory results at all. */
          hasLab:
            data.db
              .prepare(
                "SELECT 1 FROM practice_measure_type WHERE kind = 'lab' AND deleted_at IS NULL LIMIT 1"
              )
              .get() !== undefined,
        }),
      }),
      "forms.measure.save": operation({
        input: z.object({
          client: id,
          on: day,
          items: z
            .array(
              z.object({
                id: id.optional(),
                version: z.number().int().min(1).optional(),
                type: id,
                qualifier: z.string().trim().max(60).default(""),
                value: z.number().int(),
                refLow: z.number().int().nullable().optional(),
                refHigh: z.number().int().nullable().optional(),
              })
            )
            .min(1, "En az bir ölçüm yazın.")
            .max(200),
          accept: answers,
        }),
        undo: "Ölçüm yazıldı",
        run: ({ accept, ...input }) => ({
          ids: measurements.save({
            ...input,
            items: measurements.check(input, accept),
          }),
        }),
      }),
      "forms.measure.remove": operation({
        input: versioned,
        undo: "Ölçüm silindi",
        run: ({ id: rowId, version }) => {
          measurements.remove(rowId, version);
          return { id: rowId };
        },
      }),
      "forms.custom-field.list": operation({
        input: z.object({
          entity,
          includeArchived: z.boolean().default(false),
        }),
        run: ({ entity: of, includeArchived }) => ({
          fields: customFields.list({ entity: entityOf(of), includeArchived }),
        }),
      }),
      "forms.custom-field.save": operation({
        input: z.object({
          entity,
          id: id.nullable().default(null),
          version: z.number().int().min(1).optional(),
          // The definition itself is checked by domain-custom-field.
          field: z.record(z.string(), z.unknown()),
        }),
        write: true,
        run: ({ entity: of, id: fieldId, version, field }) =>
          asEngineError(() => ({
            field: reindexed(
              fieldId === null
                ? customFields.create({
                    ...field,
                    entity: entityOf(of),
                  } as CustomFieldInput)
                : customFields.update(
                    fieldId as CustomFieldId,
                    changed(version),
                    field
                  )
            ),
          })),
      }),
      "forms.custom-field.reorder": operation({
        input: z.object({ entity, ids: z.array(id) }),
        write: true,
        run: ({ entity: of, ids }) =>
          asEngineError(() => ({
            fields: customFields.reorder(
              entityOf(of),
              ids as unknown as CustomFieldId[]
            ),
          })),
      }),
      "forms.custom-field.archive": operation({
        input: versioned,
        write: true,
        run: ({ id: fieldId, version }) =>
          asEngineError(() => ({
            field: reindexed(
              customFields.archive(fieldId as CustomFieldId, version)
            ),
          })),
      }),
      "forms.custom-field.restore": operation({
        input: versioned,
        write: true,
        run: ({ id: fieldId, version }) =>
          asEngineError(() => ({
            field: reindexed(
              customFields.restore(fieldId as CustomFieldId, version)
            ),
          })),
      }),
    }),
  };
};

export { formsModule };
