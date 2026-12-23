import { WriteFormDialog } from "@handijitcom/app-kit/react";
import { ChipGroup, Field, FormGrid, FormGridItem } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { useEngine, useSave } from "../kit";

/** Gelmedi: why, in the practice's words; it may stay unsaid. */
const AbsenceDialog = ({
  appointment,
  client,
  onClose,
  onDone,
}: {
  readonly appointment: string;
  /** Who of a group; null for one person's appointment. */
  readonly client: string | null;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call, profile } = useEngine();
  const [reason, setReason] = useState<string | null>(null);
  const save = useSave(["reason"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Gelmedi"
      submitLabel="Gelmedi yaz"
      isSubmitting={save.isSaving}
      isDirty={reason !== null}
      error={save.error}
      size="compact"
      testId="absence-dialog"
      onSubmit={async () => {
        const isDone = await save.run(() =>
          call("calendar.noShow", {
            appointment,
            reason: reason ?? "",
            ...(client === null ? {} : { client }),
          })
        );
        if (isDone) onDone();
      }}
    >
      <FormGrid>
        <FormGridItem span={12}>
          <Field
            label="Neden"
            hint="Bilmiyorsanız seçmeden kaydedin."
            error={save.fieldError("reason")}
          >
            {({ id }) => (
              <ChipGroup<string>
                id={id}
                label="Neden"
                options={profile.lists.absenceReasons.map((word) => ({
                  value: word,
                  label: word,
                }))}
                value={reason}
                onChange={setReason}
              />
            )}
          </Field>
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

export { AbsenceDialog };
