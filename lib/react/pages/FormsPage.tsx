import {
  RecordListSettings,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  PatternState,
  useNavigation,
  useReadOnly,
} from "@handijitcom/app-kit/react";
import type { CustomFieldDefinition } from "@handijitcom/domain-custom-field";
import { CustomFieldEditor } from "@handijitcom/domain-custom-field/react";
import {
  FORM_KINDS,
  MEASURE_KINDS,
} from "@handijitcom/engine-practice-management";
import { formatNumber } from "@handijitcom/ui";
import type { ReactElement } from "react";

import { labelOf, useEngine } from "../kit";
import type { Row } from "../kit";
import { subjectOf } from "../menu";
import type { FormsTab, Route } from "../routes";
import { useSlots } from "../slots";
import { nameColumn, RecordsPage } from "./records-page";
import type { NamedRow } from "./records-page";
import { NewTemplateDialog } from "./TemplatePage";

const numberOr = (value: unknown): string =>
  typeof value === "number" ? formatNumber(value / 10_000, 4) : "…";

/** The practice's own fields on the file, in domain-custom-field's editor. */
const FileFields = (): ReactElement => {
  const { call, profile } = useEngine();
  const isReadOnly = useReadOnly() !== null;
  const entity = subjectOf(profile);
  const load = useLoad(
    () =>
      call<{ fields: readonly CustomFieldDefinition[] }>(
        "forms.custom-field.list",
        { entity, includeArchived: true }
      ),
    [entity]
  );
  const write = async (action: string, input: object): Promise<void> => {
    await call(`forms.custom-field.${action}`, input);
    load.reload();
  };
  return (
    <ContentCard>
      <PatternState
        isLoading={load.data === null}
        error={load.error}
        onRetry={load.reload}
        skeletonRows={2}
      >
        <CustomFieldEditor
          entity={entity}
          fields={load.data?.fields ?? []}
          isReadOnly={isReadOnly}
          onCreate={(field) => write("save", { entity, field })}
          onUpdate={(id, version, field) =>
            write("save", { entity, id, version, field })
          }
          onReorder={(ids) => write("reorder", { entity, ids })}
          onArchive={(id, version) => write("archive", { id, version })}
          onRestore={(id, version) => write("restore", { id, version })}
        />
      </PatternState>
    </ContentCard>
  );
};

/** Formlar ve ölçümler: the forms, what is measured, the diagnoses and the file's own fields. */
const FormsPage = ({
  tab = "templates",
}: {
  readonly tab?: FormsTab;
}): ReactElement => {
  const { lower, profile, term } = useEngine();
  const navigation = useNavigation<Route>();
  const slots = useSlots();
  return (
    <RecordsPage<FormsTab>
      title="Formlar ve ölçümler"
      one={term("formTemplate")}
      channel="forms.template"
      tab={tab}
      tabs={[
        { id: "templates", label: term("formTemplate.plural") },
        {
          id: "measures",
          label: term("measureType.plural"),
          panel: (
            <RecordListSettings<NamedRow>
              record="measure_type"
              fields={[
                "name",
                "code",
                "measure_kind",
                "unit",
                "min_value",
                "max_value",
                "ref_low",
                "ref_high",
                "formula",
                "qualifiers",
              ]}
              label={term("measureType.plural")}
              addLabel={`Yeni ${lower("measureType")}`}
              emptyMessage={`Henüz ${lower("measureType")} yok.`}
              columns={[
                nameColumn,
                {
                  key: "measure_kind",
                  label: "Çeşit",
                  render: (row) => labelOf(MEASURE_KINDS, row["measure_kind"]),
                },
                {
                  key: "unit",
                  label: "Birim",
                  render: (row) => String(row["unit"] ?? "–"),
                },
                {
                  key: "range",
                  readOnly: "page",
                  label: "Referans aralığı",
                  render: (row) =>
                    row["ref_low"] === null && row["ref_high"] === null
                      ? "–"
                      : `${numberOr(row["ref_low"])} – ${numberOr(row["ref_high"])}`,
                },
                {
                  key: "formula",
                  label: "Formül",
                  render: (row) => String(row["formula"] ?? "–"),
                },
              ]}
            />
          ),
        },
        ...(profile.isModuleOn("diagnoses")
          ? [
              {
                id: "diagnoses",
                label: term("diagnosisCode.plural"),
                panel: (
                  <RecordListSettings<Row>
                    record="diagnosis_code"
                    label={term("diagnosisCode.plural")}
                    addLabel={`Yeni ${lower("diagnosisCode")}`}
                    emptyMessage="Henüz tanı yok. Elinizdeki ICD-10 listesini İçe ve dışa aktarma bölümünden alın."
                    columns={[
                      {
                        key: "code",
                        label: "Kod",
                        isAlwaysVisible: true,
                        render: (row) => String(row["code"]),
                      },
                      {
                        key: "text",
                        label: "Tanı",
                        render: (row) => String(row["text"]),
                      },
                    ]}
                  />
                ),
              },
            ]
          : []),
        { id: "fields", label: "Dosya alanları", panel: <FileFields /> },
        ...(slots.formsPageTabs ?? []),
      ]}
      routeOf={(next) => ({ view: "forms", tab: next })}
      placeholder="Ad"
      onOpen={(id) => navigation.navigate({ view: "form-template", id })}
      columns={[
        nameColumn,
        {
          key: "kind",
          label: "Tür",
          render: (row) => labelOf(FORM_KINDS, row["kind"]),
        },
        {
          key: "revision_no",
          label: "Durum",
          render: (row) =>
            typeof row["revision_no"] === "number"
              ? `Sürüm ${String(row["revision_no"])}`
              : "Taslak",
        },
      ]}
      dialog={(onClose) => <NewTemplateDialog onClose={onClose} />}
    />
  );
};

export { FormsPage };
