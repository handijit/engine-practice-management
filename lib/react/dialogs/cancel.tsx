import { ProgramRefusalError } from "@handijitcom/app-kit";
import { WriteFormDialog } from "@handijitcom/app-kit/react";
import {
  ChipGroup,
  Field,
  FormGrid,
  FormGridItem,
  formatMoney,
  Textarea,
} from "@handijitcom/ui";
import type { ComponentProps, ReactElement, ReactNode } from "react";
import { useState } from "react";

import { useAsked } from "../asked";
import { useSave } from "../kit";

type MoneyAnswer = "give_back" | "keep";
const MONEY: readonly {
  readonly value: MoneyAnswer;
  readonly label: string;
}[] = [
  { value: "give_back", label: "Geri verdim" },
  { value: "keep", label: "Hesabında kalsın" },
];

/**
 * İptal: why, when it is worth saying, and what becomes of the money taken for it. The second is
 * asked only when there is some: the service refuses with its amount until it is answered.
 */
const CancelDialog = ({
  title,
  description,
  submitLabel = "İptal et",
  onCancel,
  onClose,
  children,
  reads,
  testId = "cancel-dialog",
}: {
  readonly title: string;
  readonly description?: string;
  readonly submitLabel?: string;
  /** Does it with what was said, and closes the dialog; a refusal stays on it. */
  readonly onCancel: (said: object) => Promise<unknown>;
  readonly onClose: () => void;
  /** What else it asks, over the reason. */
  readonly children?: ReactNode;
  /** What it is written over (`WriteFormDialog`). */
  readonly reads?: ComponentProps<typeof WriteFormDialog>["reads"];
  readonly testId?: string;
}): ReactElement => {
  const ask = useAsked();
  const [reason, setReason] = useState("");
  const [taken, setTaken] = useState<number | null>(null);
  const [money, setMoney] = useState<MoneyAnswer | null>(null);
  const save = useSave(["money"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={title}
      {...(description === undefined ? {} : { description })}
      {...(reads === undefined ? {} : { reads })}
      submitLabel={submitLabel}
      isSubmitting={save.isSaving}
      isDirty={reason !== "" || money !== null}
      error={save.error}
      onSubmit={async () => {
        await save.run(
          async () => {
            try {
              await ask(
                { reason, ...(money === null ? {} : { money }) },
                onCancel
              );
            } catch (refusal) {
              if (
                !(refusal instanceof ProgramRefusalError) ||
                refusal.details["ask"] !== "money"
              )
                throw refusal;
              setTaken(refusal.details["amount"] as number);
            }
          },
          taken !== null && money === null
            ? [{ field: "money", message: "Paranın ne olduğunu seçin." }]
            : []
        );
      }}
      size="compact"
      testId={testId}
    >
      <FormGrid>
        {children}
        {taken !== null && (
          <FormGridItem span={12}>
            <Field
              label={`${formatMoney(taken)} alındı`}
              isRequired
              hint={
                money === "give_back"
                  ? "Alındığı yerden bugünün tarihiyle çıkar."
                  : money === "keep"
                    ? "Sonraki işinden düşer; Hesap sekmesinden geri de verilir."
                    : undefined
              }
              error={save.fieldError("money")}
            >
              {({ id }) => (
                <ChipGroup<MoneyAnswer>
                  id={id}
                  label={`${formatMoney(taken)} alındı`}
                  options={[...MONEY]}
                  value={money}
                  onChange={setMoney}
                />
              )}
            </Field>
          </FormGridItem>
        )}
        <FormGridItem span={12}>
          <Field label="Neden (isteğe bağlı)">
            {(props) => (
              <Textarea
                {...props}
                rows={2}
                maxLength={300}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

export { CancelDialog };
