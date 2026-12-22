import { todayIso } from "@handijitcom/app-kit";
import { WholeNumberInput, WriteFormDialog } from "@handijitcom/app-kit/react";
import { daysBetween } from "@handijitcom/date";
import { Field, FormGrid, FormGridItem, toast } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { Facts } from "../drawer";
import { unfilled, useEngine, useSave } from "../kit";
import { spanText } from "../visit";
import type { Visit } from "../visit";
import { CollectFor } from "./collect";
import type { Debt } from "./sale";

/** Çıkış yap: an overnight stay is over; its nights are owed, then their money is asked for. */
const LeaveDialog = ({
  visit,
  onClose,
  onDone,
}: {
  readonly visit: Visit;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call, term } = useEngine();
  // Whoever leaves on the day they came still stayed once.
  const [nights, setNights] = useState(
    String(Math.max(1, daysBetween(visit.startsAt.slice(0, 10), todayIso())))
  );
  const [debt, setDebt] = useState<Debt | null>(null);
  const save = useSave(["nights"]);
  const finished = (): void => {
    onDone();
    onClose();
  };
  if (debt !== null)
    return (
      <CollectFor
        account={debt.account}
        name={visit.who}
        suggested={debt.open}
        charges={debt.charges}
        onClose={finished}
        onCollected={finished}
      />
    );
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Çıkış yap"
      submitLabel="Çıkış yap"
      isSubmitting={save.isSaving}
      isDirty={false}
      error={save.error}
      onSubmit={async () => {
        await save.run(
          async () => {
            await call("calendar.leave", {
              appointment: visit.id,
              nights: Number(nights),
            });
            toast.success("Çıkış yapıldı.");
            // It is over: were the debt not read, it is still collected from the file.
            const owed = await call<Debt | null>("billing.stay.debt", {
              appointment: visit.id,
            }).catch(() => null);
            if (owed === null) finished();
            else setDebt(owed);
          },
          unfilled("nights", nights, "Kaç gece kaldığını yazın.")
        );
      }}
      size="compact"
      testId="leave-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <Facts
            facts={[
              { label: term("client"), value: visit.who },
              { label: term("service"), value: visit.serviceName },
              {
                label: "Ayrılan zaman",
                value: spanText(visit.startsAt, visit.endsAt),
              },
            ]}
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <Field
            label="Kaldığı gece"
            hint="Ücret bu kadar gece için yazılır."
            isRequired
            error={save.fieldError("nights")}
          >
            {(props) => (
              <WholeNumberInput
                {...props}
                value={nights}
                onChange={setNights}
              />
            )}
          </Field>
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

export { LeaveDialog };
