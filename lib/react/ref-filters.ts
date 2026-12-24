import type {
  AnyRecordDefinition,
  RefFilters,
} from "@handijitcom/app-kit/records";

/** The records a reference offers only while they are used; one already written keeps its name. */
const USED_ONLY: readonly string[] = [
  "employee",
  "product",
  "service",
  "skill",
];

type Reference = { readonly kind: string; readonly record?: string };

const isUsedOnly = ({ kind, record }: Reference): boolean =>
  (kind === "ref" || kind === "ref-list") &&
  record !== undefined &&
  USED_ONLY.includes(record);

/**
 * Who left and what is no longer sold is offered in no form and no cell: the references of the
 * records, the engine's and the sector's, with the filter of each.
 */
const refFiltersOf = (
  records: readonly AnyRecordDefinition[]
): Readonly<Record<string, RefFilters>> =>
  Object.fromEntries(
    records.flatMap((definition) => {
      const keys = Object.entries(definition.fields).flatMap(([name, field]) =>
        field.kind === "rows"
          ? Object.entries(field.columns).flatMap(([column, each]) =>
              isUsedOnly(each as Reference) ? [`${name}.${column}`] : []
            )
          : isUsedOnly(field as Reference)
            ? [name]
            : []
      );
      return keys.length === 0
        ? []
        : [
            [
              definition.id,
              Object.fromEntries(keys.map((key) => [key, { active: true }])),
            ],
          ];
    })
  );

export { refFiltersOf };
