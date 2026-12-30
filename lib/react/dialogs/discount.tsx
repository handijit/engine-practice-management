import type { Discount } from "@handijitcom/app-kit";
import {
  DiscountField,
  discountCell,
  WriteFormDialog,
} from "@handijitcom/app-kit/react";
import type { Kurus, Pct2 } from "@handijitcom/decimal";
import { Field, FormGrid, FormGridItem, formatMoney } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { money } from "../columns";
import type { Column } from "../columns";
import { useSave } from "../kit";
import type { Row } from "../kit";

const HINT = "250 yazarsanız tutar, %10 yazarsanız oran olur.";

/** What a list's row says of its discount: a share where one was said, else the amount. */
const discountOfRow = (row: Row): Discount | null =>
  typeof row["discount_rate"] === "number"
    ? { rate: row["discount_rate"] as Pct2 }
    : typeof row["discount"] === "number" && row["discount"] > 0
      ? { amount: row["discount"] as Kurus }
      : null;

/** İskonto, written where it stands; a refusal is said at the cell. */
const discountColumn = (
  onSave: (row: Row, discount: Discount | null) => Promise<void>,
  canEdit: (row: Row) => boolean
): Column => ({
  ...money("discount", "İskonto"),
  render: (row) =>
    typeof row["discount"] === "number" && row["discount"] > 0
      ? formatMoney(row["discount"])
      : "–",
  edit: discountCell<Row>({ value: discountOfRow, onSave, canEdit }),
});

/** İskonto of a whole paper, in the one form it is written everywhere. */
const DiscountInput = ({
  error,
  hint = HINT,
  value,
  onChange,
}: {
  readonly error: string | undefined;
  readonly hint?: string;
  readonly value: Discount | null;
  readonly onChange: (discount: Discount | null) => void;
}): ReactElement => (
  <Field label="İskonto" hint={hint} error={error}>
    {(props) => <DiscountField {...props} value={value} onChange={onChange} />}
  </Field>
);

/** İskonto uygula: off the whole of a work or a plan. */
const DiscountDialog = ({
  title,
  total,
  value,
  onClose,
  onSave,
}: {
  readonly title: string;
  /** What it costs before the discount. */
  readonly total: number;
  readonly value: Discount | null;
  readonly onClose: () => void;
  readonly onSave: (discount: Discount | null) => Promise<void>;
}): ReactElement => {
  const [discount, setDiscount] = useState(value);
  const save = useSave(["discount", "amount"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`İskonto · ${title}`}
      submitLabel="Kaydet"
      isSubmitting={save.isSaving}
      isDirty={JSON.stringify(discount) !== JSON.stringify(value)}
      error={save.error}
      onSubmit={async () => {
        if (await save.run(() => onSave(discount))) onClose();
      }}
      size="compact"
      testId="discount-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <DiscountInput
            hint={`${HINT} İskontosuz tutar ${formatMoney(total)}.`}
            error={save.fieldError("discount") ?? save.fieldError("amount")}
            value={discount}
            onChange={setDiscount}
          />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

export { DiscountDialog, DiscountInput, discountColumn, discountOfRow };
