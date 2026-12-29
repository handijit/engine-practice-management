import { WriteFormDialog } from "@handijitcom/app-kit/react";
import type { ReactElement } from "react";

import { RecordChoice, unfilled, useEngine, useSave } from "../kit";
import type { Named } from "../kit";
import { useOpenEncounter } from "../visit-drawer";
import { useHolders, useStaff } from "./booking";

/** Görüşme aç without an appointment: who sees them is asked for. */
const OpenEncounterDialog = ({
  client,
  onClose,
}: {
  readonly client: Named;
  readonly onClose: () => void;
}): ReactElement => {
  const { term } = useEngine();
  const openEncounter = useOpenEncounter(onClose);
  const holders = useHolders();
  const [staff, setStaff] = useStaff(holders.staff, null);
  const save = useSave(["staff"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`${term("encounter")} aç · ${client.name}`}
      submitLabel={`${term("encounter")} aç`}
      isSubmitting={save.isSaving}
      isDirty={staff !== null}
      error={save.error}
      reads={[holders.load]}
      onSubmit={async () => {
        await save.run(
          () => openEncounter({ client: client.id, staff: staff?.id }),
          unfilled("staff", staff?.id ?? "", "Kiminle görüştüğünü seçin.")
        );
      }}
      size="compact"
      testId="open-encounter"
    >
      <RecordChoice
        channel="staff.employee"
        filters={{ active: true }}
        label={term("staff")}
        value={staff}
        onChange={setStaff}
        error={save.fieldError("staff")}
        isRequired
      />
    </WriteFormDialog>
  );
};

export { OpenEncounterDialog };
