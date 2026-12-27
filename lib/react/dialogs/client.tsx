import { useLoad } from "@handijitcom/app-kit/program-react";
import {
  DuplicateNotice,
  useNavigation,
  WriteFormDialog,
} from "@handijitcom/app-kit/react";
import { CustomFieldInputs } from "@handijitcom/domain-custom-field/react";
import type {
  CustomFieldDefinition,
  CustomFieldValues,
} from "@handijitcom/domain-custom-field";
import {
  Alert,
  formatPhone,
  FormGrid,
  FormGridItem,
  toast,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { RecordChoice, useEngine, useSave } from "../kit";
import type { Named } from "../kit";
import { searchTextOf, subjectOf } from "../menu";
import type { Route } from "../routes";

type Duplicate = {
  readonly id: string;
  readonly version: number;
  readonly name: string;
  readonly phone: string | null;
  readonly file_no: string;
};

/**
 * Aynı kişiyi birleştir: the other file's papers, forms, account and relatives come to this one
 * and it goes away; it cannot be taken apart again. What it had agreed to is asked anew.
 */
const MergeDialog = ({
  keep,
  onClose,
  onMerged,
}: {
  readonly keep: Named & { readonly phone: string | null };
  readonly onClose: () => void;
  readonly onMerged: () => void;
}): ReactElement => {
  const { call, lower, profile } = useEngine();
  const navigation = useNavigation<Route>();
  const [other, setOther] = useState<Named | null>(null);
  const save = useSave(["merge"]);
  const subject = subjectOf(profile);
  const isAnimal = subject === "animal";
  const found = useLoad(
    () =>
      isAnimal
        ? Promise.resolve([])
        : call<readonly Duplicate[]>("party.duplicates.find", {
            name: keep.name,
            ...(keep.phone === null ? {} : { phone: keep.phone }),
            exclude: keep.id,
          }),
    [keep.id]
  );
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`${keep.name} ile birleştir`}
      description="Seçilen dosyanın belgeleri, formları, ölçümleri, borç ve ödemeleri, yakınları bu dosyaya geçer; o dosya kalkar. Yanlış dosyayı seçtiyseniz, bu dosyaya yeni kayıt yazılana kadar “Birleştirmeyi geri al” ile dönersiniz."
      submitLabel="Birleştir"
      isSubmitting={save.isSaving}
      isSubmitDisabled={other === null}
      submitDisabledReason="Birleştirilecek dosyayı seçin."
      error={save.error}
      reads={[found]}
      onSubmit={async () => {
        if (other === null) return;
        const isDone = await save.run(async () => {
          const { version } = await call<{ version: number }>(
            `party.${subject}:get`,
            other.id
          );
          await call("party.duplicates.merge", {
            keep: keep.id,
            merge: other.id,
            version,
          });
        });
        if (!isDone) return;
        toast.success("İki dosya birleştirildi.");
        onMerged();
      }}
      size="standard"
      testId="merge-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <DuplicateNotice
            title="Aynı kişi olabilecek dosyalar"
            candidates={(found.data ?? []).map((row) => ({
              id: row.id,
              label: row.name,
              detail:
                row.phone === null
                  ? row.file_no
                  : `${row.file_no} · ${formatPhone(row.phone)}`,
            }))}
            onOpen={(id) => navigation.navigate({ view: "client", id })}
            onUse={(id) => {
              const row = found.data?.find((each) => each.id === id);
              if (row !== undefined) setOther({ id, name: row.name });
            }}
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <RecordChoice
            channel={`party.${subject}`}
            label={`Birleştirilecek ${lower("dossier")}`}
            value={other}
            onChange={setOther}
            exclude={keep.id}
            placeholder={searchTextOf(profile)}
            error={save.fieldError("merge")}
            isRequired
          />
        </FormGridItem>
        {!isAnimal && (
          <FormGridItem span={12}>
            <Alert tone="info" variant="inline">
              İki dosyada aynı konuda ayrı kararlar varsa rıza yeniden sorulur;
              eski karar kendiliğinden geçerli olmaz.
            </Alert>
          </FormGridItem>
        )}
      </FormGrid>
    </WriteFormDialog>
  );
};

/** The program's own fields of a file, as Formlar ve ölçümler › Dosya alanları defines them. */
type Custom = {
  readonly version: number;
  readonly fields: readonly CustomFieldDefinition[];
  readonly values: CustomFieldValues;
};

const CustomFieldsDialog = ({
  client,
  custom,
  onClose,
  onSaved,
}: {
  readonly client: Named;
  readonly custom: Custom;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [values, setValues] = useState(custom.values);
  const keys = custom.fields.map(({ key }) => key);
  const save = useSave(keys);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Ek bilgiler · ${client.name}`}
      submitLabel="Kaydet"
      isSubmitting={save.isSaving}
      isDirty={values !== custom.values}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(() =>
          call("party.custom.save", {
            client: client.id,
            version: custom.version,
            values,
          })
        );
        if (isDone) onSaved();
      }}
      size="standard"
      testId="custom-fields-dialog"
    >
      <CustomFieldInputs
        fields={custom.fields}
        values={values}
        onChange={setValues}
        errors={Object.fromEntries(
          keys.flatMap((key) => {
            const problem = save.fieldError(key);
            return problem === undefined ? [] : [[key, problem]];
          })
        )}
      />
    </WriteFormDialog>
  );
};

export type { Custom };
export { CustomFieldsDialog, MergeDialog };
