import { formatDay } from "@handijitcom/app-kit";
import { WriteFormDialog } from "@handijitcom/app-kit/react";
import type { FormRead } from "@handijitcom/app-kit/react";
import {
  Field,
  FormGrid,
  FormGridItem,
  Input,
  QuantityInput,
  Select,
  toast,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import {
  LIST_LIMIT,
  MoneyField,
  RecordChoice,
  unfilled,
  useEngine,
  useLoadOf,
  useSave,
} from "../kit";
import type { Named, Page, Row } from "../kit";
import { QTY, quantityText } from "../stock";

type DialogProps = {
  readonly onClose: () => void;
  readonly onDone: () => void;
};
/** A product to take from, and the lot when it is known already. */
type FromStock = Named & { readonly lot?: string };

/** The lots there are of a product, the first to expire first. */
const useLots = (
  product: string | null
): { readonly lots: readonly Row[]; readonly load: FormRead } => {
  const { call } = useEngine();
  const load = useLoadOf(
    () =>
      product === null
        ? Promise.resolve(null)
        : call<Page<Row>>("stock.lot:list", {
            filters: { product: [product] },
            limit: LIST_LIMIT,
          }),
    product ?? ""
  );
  return { lots: load.data?.rows ?? [], load };
};

const lotText = (row: Row): string =>
  [
    String(row["lot_no"]),
    typeof row["expires_on"] === "string"
      ? `SKT ${formatDay(row["expires_on"])}`
      : null,
    `stokta ${quantityText(row["on_hand"])}`,
  ]
    .filter(Boolean)
    .join(" · ");

/** The first to expire is taken unless a lot is said. */
const FIRST_LOT = "first";

const LotField = ({
  lots,
  value,
  onChange,
  error,
  isRequired = false,
}: {
  readonly lots: readonly Row[];
  readonly value: string | null;
  readonly onChange: (lot: string | null) => void;
  readonly error: string | undefined;
  readonly isRequired?: boolean;
}): ReactElement => (
  <Field label="Lot" isRequired={isRequired} error={error}>
    {({ id }) => (
      <Select<string>
        id={id}
        label="Lot"
        options={[
          ...(isRequired
            ? []
            : [{ value: FIRST_LOT, label: "Tarihi en yakın olan" }]),
          ...lots.map((row) => ({ value: row.id, label: lotText(row) })),
        ]}
        value={value ?? (isRequired ? null : FIRST_LOT)}
        onChange={(next) => onChange(next === FIRST_LOT ? null : next)}
      />
    )}
  </Field>
);

/** Stoktan düş: what broke, was lost or passed its day leaves the stock, saying why. */
const DiscardDialog = ({
  from,
  onClose,
  onDone,
}: DialogProps & { readonly from: FromStock }): ReactElement => {
  const { call } = useEngine();
  const { lots, load } = useLots(from.id);
  const [lot, setLot] = useState(from.lot ?? null);
  const [quantity, setQuantity] = useState<number | null>(null);
  const [reason, setReason] = useState("");
  const save = useSave(["lot", "quantity", "reason"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Stoktan düş · ${from.name}`}
      submitLabel="Stoktan düş"
      isSubmitting={save.isSaving}
      error={save.error}
      reads={[load]}
      onSubmit={async () => {
        const isDone = await save.run(
          () =>
            call("stock.discard", { product: from.id, lot, quantity, reason }),
          [
            ...(lots.length > 0
              ? unfilled("lot", lot ?? "", "Düşülecek lotu seçin.")
              : []),
            ...unfilled(
              "quantity",
              quantity === null || quantity === 0 ? "" : "1",
              "Miktarı yazın."
            ),
            ...unfilled("reason", reason, "Neden düşüldüğünü yazın."),
          ]
        );
        if (!isDone) return;
        toast.success("Stoktan düşüldü.");
        onDone();
      }}
      size="compact"
      testId="discard-dialog"
    >
      <FormGrid>
        {lots.length > 0 && (
          <FormGridItem span={12}>
            <LotField
              lots={lots}
              value={lot}
              onChange={setLot}
              error={save.fieldError("lot")}
              isRequired
            />
          </FormGridItem>
        )}
        <FormGridItem span={12}>
          <Field label="Miktar" isRequired error={save.fieldError("quantity")}>
            {(props) => (
              <QuantityInput
                {...props}
                unitDigits={4}
                value={quantity}
                onChange={setQuantity}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={12}>
          <Field label="Neden" isRequired error={save.fieldError("reason")}>
            {(props) => (
              <Input
                {...props}
                maxLength={200}
                value={reason}
                placeholder="Kırıldı, tarihi geçti"
                onChange={(event) => setReason(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Kullanım yaz: a product given or sold to a file outside an encounter. */
const UsageDialog = ({
  client: given = null,
  onClose,
  onDone,
}: DialogProps & { readonly client?: Named | null }): ReactElement => {
  const { call, lower, term } = useEngine();
  const [client, setClient] = useState(given);
  const [product, setProduct] = useState<Named | null>(null);
  const [lot, setLot] = useState<string | null>(null);
  const [quantity, setQuantity] = useState<number | null>(QTY);
  const [price, setPrice] = useState<number | null>(null);
  const { lots, load } = useLots(product?.id ?? null);
  const save = useSave(["client", "product", "lot", "quantity", "price"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={given === null ? "Kullanım yaz" : `Kullanım yaz · ${given.name}`}
      submitLabel="Kullanımı yaz"
      isSubmitting={save.isSaving}
      isDirty={product !== null || client !== given}
      error={save.error}
      reads={[load]}
      onSubmit={async () => {
        const isDone = await save.run(
          () =>
            call("stock.consume", {
              client: client?.id,
              product: product?.id,
              quantity,
              lot,
              price,
            }),
          [
            ...unfilled("client", client?.id ?? "", "Kime olduğunu seçin."),
            ...unfilled(
              "product",
              product?.id ?? "",
              `Kullanılan ${lower("product.acc")} seçin.`
            ),
            ...unfilled(
              "quantity",
              quantity === null || quantity === 0 ? "" : "1",
              "Miktarı yazın."
            ),
          ]
        );
        if (!isDone) return;
        toast.success("Kullanım yazıldı; stoktan düşüldü.");
        onDone();
      }}
      size="standard"
      testId="usage-dialog"
    >
      <FormGrid>
        {given === null && (
          <FormGridItem span={12}>
            <RecordChoice
              channel="party.dossier"
              label={term("client")}
              value={client}
              onChange={setClient}
              error={save.fieldError("client")}
              isRequired
            />
          </FormGridItem>
        )}
        <FormGridItem span={12}>
          <RecordChoice
            channel="catalog.product"
            label={term("product")}
            value={product}
            filters={{ active: true }}
            placeholder="Ad ya da barkod"
            onChange={(next) => {
              setProduct(next);
              setLot(null);
              setPrice(null);
            }}
            error={save.fieldError("product")}
            isRequired
          />
        </FormGridItem>
        {lots.length > 0 && (
          <FormGridItem span={12}>
            <LotField
              lots={lots}
              value={lot}
              onChange={setLot}
              error={save.fieldError("lot")}
            />
          </FormGridItem>
        )}
        <FormGridItem span={6}>
          <Field label="Miktar" isRequired error={save.fieldError("quantity")}>
            {(props) => (
              <QuantityInput
                {...props}
                unitDigits={4}
                value={quantity}
                onChange={setQuantity}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={6}>
          <MoneyField
            label="Birim fiyat (KDV dahil)"
            hint="Boşsa ücret yazılmaz."
            value={price}
            onChange={setPrice}
            error={save.fieldError("price")}
          />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

export type { FromStock };
export { DiscardDialog, UsageDialog };
