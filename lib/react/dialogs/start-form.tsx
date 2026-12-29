import { useLoad } from "@handijitcom/app-kit/program-react";
import { useNavigation, WriteFormDialog } from "@handijitcom/app-kit/react";
import { PRACTICE_RECORD_TYPES } from "@handijitcom/engine-practice-management";
import { Field, Select, Text } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { entityOf } from "../documents";
import { LIST_LIMIT, useEngine, useSave } from "../kit";
import type { Named, Page, Row } from "../kit";
import type { Route } from "../routes";

/** Form doldur: which published form; it opens on its own page, half filled until completed. */
const StartFormDialog = ({
  client,
  encounter,
  onClose,
}: {
  readonly client: Named;
  /** The encounter it is filled in at; it is the file's alone without one. */
  readonly encounter?: string;
  readonly onClose: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const [template, setTemplate] = useState<string | null>(null);
  const save = useSave(["template"]);
  const templates = useLoad(
    () =>
      call<Page<Row & Named & { readonly revision_no: number | null }>>(
        "forms.template:list",
        { limit: LIST_LIMIT }
      ),
    []
  );
  const published = (templates.data?.rows ?? []).filter(
    (row) => row.revision_no !== null && row["active"] !== false
  );
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Form doldur · ${client.name}`}
      submitLabel="Formu aç"
      isSubmitting={save.isSaving}
      isSubmitDisabled={template === null}
      submitDisabledReason="Formu seçin."
      error={save.error}
      reads={[templates]}
      onSubmit={async () => {
        await save.run(async () => {
          const response = await call<string>("forms.response.start", {
            template,
            owner:
              encounter === undefined
                ? entityOf(client.id)
                : { type: PRACTICE_RECORD_TYPES.encounter, id: encounter },
            target: entityOf(client.id),
          });
          onClose();
          navigation.navigate({ view: "form", id: response });
        });
      }}
      size="compact"
      testId="start-form-dialog"
    >
      {templates.data !== null && published.length === 0 ? (
        <Text>
          Yayınlanmış form yok. Formlar ve ölçümler sayfasında bir şablon
          hazırlayıp yayınlayın.
        </Text>
      ) : (
        <Field label="Form" isRequired error={save.fieldError("template")}>
          {({ id, ...aria }) => (
            <Select<string>
              {...aria}
              id={id}
              label="Form"
              placeholder="Seçin"
              options={published.map((row) => ({
                value: row.id,
                label: row.name,
              }))}
              value={template}
              onChange={setTemplate}
            />
          )}
        </Field>
      )}
    </WriteFormDialog>
  );
};

export { StartFormDialog };
