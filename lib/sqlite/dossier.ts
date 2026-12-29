import type { DataTable } from "@handijitcom/data";
import { printAnswers } from "@handijitcom/domain-dynamic-form";
import {
  ANIMAL,
  CLIENT,
  CONSENT_RECORD,
  COVERAGE,
  MEASURE_TYPE,
  PRACTICE_RECORD_TYPES,
  RELATION,
} from "@handijitcom/engine-practice-management";
import { exportKind, writeCell } from "@handijitcom/engine-kit";
import type { FieldDef, RecordServiceRow } from "@handijitcom/engine-kit";

import type { PracticeAccounts } from "./account";
import { needFile } from "./client";
import { everyRow } from "./every-row";
import { dayOf } from "./files";
import type { PracticeWorld } from "./world";

type Cell = DataTable["rows"][number][number];
type Column = DataTable["columns"][number];
type Definition = {
  readonly id: string;
  readonly fields: Readonly<Record<string, FieldDef>>;
};

const two = (value: number): string => String(value).padStart(2, "0");

/** A sheet's cell as a printout says it; a day and an hour are the company's already. */
const cellInWords = (cell: Cell, kind: Column["kind"]): string => {
  if (cell === null || cell === "") return "–";
  if (cell instanceof Date) {
    const day = `${two(cell.getUTCDate())}.${two(cell.getUTCMonth() + 1)}.${String(cell.getUTCFullYear())}`;
    return kind === "datetime"
      ? `${day} ${two(cell.getUTCHours())}:${two(cell.getUTCMinutes())}`
      : day;
  }
  return typeof cell === "number"
    ? cell.toLocaleString(
        "tr-TR",
        kind === "money"
          ? { minimumFractionDigits: 2, maximumFractionDigits: 2 }
          : { maximumFractionDigits: 4 }
      )
    : String(cell);
};

type Section = {
  readonly title: string;
  readonly columns: readonly string[];
  readonly rows: readonly { readonly cells: readonly string[] }[];
};

/** What the debt says already, as a yes or a no. */
const SAID_BY_THE_DEBT = ["is_debtor", "is_overdue"];

/** The sheets as a printout's tables; an empty one is left out. */
const sectionsOf = (tables: readonly DataTable[]): Section[] =>
  tables
    .filter(({ rows }) => rows.length > 0)
    .map(({ name, columns, rows }) => ({
      title: name.toLocaleUpperCase("tr"),
      columns: columns.map(({ header }) => header),
      rows: rows.map((row) => ({
        cells: row.map((cell, index) =>
          cellInWords(cell, columns[index]?.kind)
        ),
      })),
    }));

/** Everything the file keeps about a person or an animal, a sheet for each kind of record. */
const dossierTables = (
  world: PracticeWorld,
  account: PracticeAccounts,
  clientId: string
): DataTable[] => {
  const { hooks, program, record, services } = world;
  const file = needFile(world, clientId);
  const cellOf = (field: FieldDef, value: unknown): Cell =>
    writeCell(field, value as never, {
      text: program.text,
      refText: (refId, { record: target, display }) =>
        (record(target).get(refId)?.[display] ?? null) as string | null,
    });
  /** A record's own fields as "what · value" lines; one with nothing in it has no line. */
  const lines = (
    name: string,
    { fields }: Definition,
    row: RecordServiceRow
  ): DataTable => ({
    name,
    columns: [
      { header: "Bilgi", width: 28 },
      { header: "Değer", width: 50 },
    ],
    rows: Object.entries(fields).flatMap(([field, definition]) => {
      const cell = cellOf(definition, row[field]);
      return cell === null || cell === "" || SAID_BY_THE_DEBT.includes(field)
        ? []
        : [
            [
              program.text(definition.label),
              cellInWords(cell, exportKind(definition)),
            ],
          ];
    }),
  });
  /** A list of records, a column for each field it has. */
  const table = (
    name: string,
    { id, fields }: Definition,
    left: readonly string[]
  ): DataTable => {
    const shown = Object.entries(fields).filter(
      ([field]) => !left.includes(field)
    );
    return {
      name,
      columns: shown.map(([, field]) => ({
        header: program.text(field.label),
        kind: exportKind(field),
      })),
      rows: everyRow(
        (page) =>
          record(id).list({
            search: "",
            filters: { client: [clientId] },
            sort: { field: "", direction: "desc" },
            ...page,
          }).rows
      ).map((row) =>
        shown.map(([field, definition]) => cellOf(definition, row[field]))
      ),
    };
  };
  const definition = file.kind === "animal" ? ANIMAL : CLIENT;
  const statement = account.statement(file.account_id);
  return [
    lines(
      program.term(file.kind === "animal" ? "animal" : "client"),
      definition,
      record(definition.id).get(clientId) as RecordServiceRow
    ),
    table(program.term("relation.plural"), RELATION, ["client"]),
    table(program.term("coverage.plural"), COVERAGE, ["client"]),
    table(program.term("consentRecord.plural"), CONSENT_RECORD, [
      "client",
      "notice",
      "document",
      "given_by",
    ]),
    {
      name: "Ölçümler",
      columns: [
        { header: "Gün", kind: "date" },
        { header: program.text(MEASURE_TYPE.fields["name"]?.label as string) },
        { header: "Yer ya da yön" },
        { header: "Değer", kind: "number" },
        { header: "Birim" },
      ],
      rows: (
        world.data.db
          .prepare(
            `SELECT m.measured_on AS day, t.name AS name, m.qualifier AS qualifier,
               m.value AS value, t.unit AS unit
             FROM practice_measurement m JOIN practice_measure_type t ON t.id = m.measure_type_id
             WHERE m.client_id = ? AND m.deleted_at IS NULL ORDER BY m.measured_on, t.name_sort`
          )
          .all(clientId) as {
          day: string;
          name: string;
          qualifier: string;
          value: number;
          unit: string;
        }[]
      ).map(({ day, name, qualifier, value, unit }) => [
        new Date(`${day}T00:00:00Z`),
        name,
        qualifier,
        // As the screen says it, in hundredths.
        Math.round(value / 100) / 100,
        unit,
      ]),
    },
    {
      name: "Formlar",
      columns: [
        { header: "Gün", kind: "date" },
        { header: "Form" },
        { header: "Soru", width: 34 },
        { header: "Yanıt", width: 50 },
      ],
      rows: everyRow((page) =>
        services.forms.responses.list({
          target: { type: PRACTICE_RECORD_TYPES.client, id: clientId },
          ...page,
        })
      ).flatMap(({ id, filledAt, templateName }) => {
        const { answers, revision } = services.forms.responses.get(
          id
        ) as NonNullable<ReturnType<typeof services.forms.responses.get>>;
        return printAnswers(revision.fields, answers).map(
          ({ label, value }): Cell[] => [
            new Date(`${dayOf(filledAt) as string}T00:00:00Z`),
            templateName,
            label,
            value,
          ]
        );
      }),
    },
    {
      name: "Belgeler",
      columns: [{ header: "Belge", width: 40 }, { header: "Tür" }],
      rows: services.attachments
        .listDocuments({
          entity: { type: PRACTICE_RECORD_TYPES.client, id: clientId },
        })
        .map(({ title, category }) => [title, category]),
    },
    {
      name: "Hesap",
      columns: [
        { header: "Tarih", kind: "date" },
        { header: "İşlem", width: 34 },
        { header: "Borç", kind: "money" },
        { header: "Ödenen", kind: "money" },
        { header: "Kalan", kind: "money" },
      ],
      rows: statement.rows.map(({ date, label, debit, credit, balance }) => [
        new Date(`${date}T00:00:00Z`),
        label,
        debit / 100,
        credit / 100,
        balance / 100,
      ]),
    },
    ...hooks.dossier.flatMap((more) => more(clientId)),
  ];
};

export { dossierTables, sectionsOf };
