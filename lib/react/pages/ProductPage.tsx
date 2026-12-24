import {
  ProgramRecordDialog,
  useLoad,
  usePrintouts,
  useVatRateHint,
} from "@handijitcom/app-kit/program-react";
import type { TakenVatRate } from "@handijitcom/app-kit/program-react";
import { useNavigation } from "@handijitcom/app-kit/react";
import type { StockItemView } from "@handijitcom/domain-stock";
import { StockItemPage } from "@handijitcom/domain-stock/react";
import type { StockItemApi } from "@handijitcom/domain-stock/react";
import { PRACTICE_RECORD_TYPES } from "@handijitcom/engine-practice-management";
import {
  ConfirmDialog,
  FormGridItem,
  ReadOnlyValue,
  toast,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useMemo, useState } from "react";

import { DiscardDialog } from "../dialogs/stock";
import { act, useEngine } from "../kit";
import type { Named, Row } from "../kit";
import type { Route } from "../routes";
import { PRODUCT_CARD } from "../stock";
import { useNames } from "./records-page";
import { SELDOM_ASKED } from "./ServicesPage";

/** What wrote a movement of the stock. */
type Source = {
  readonly label: string;
  readonly type: string;
  readonly id: string;
};

/** Ürün: domain-stock's page of a product, with the practice's own card and acts. */
const ProductPage = ({ id }: { readonly id: string }): ReactElement => {
  const { call } = useEngine();
  const { show } = usePrintouts();
  const groupOf = useNames("catalog.group");
  const navigation = useNavigation<Route>();
  const [revision, setRevision] = useState(0);
  const [dialog, setDialog] = useState<"card" | "discard" | "remove" | null>(
    null
  );
  const card = useLoad(
    () => call<Row & Named>("catalog.product:get", id),
    [id, revision]
  );
  const api = useMemo(
    (): StockItemApi<Source> => ({
      view: (input) => call("stock.item.view", input),
      movements: (query) => call("stock.item.movements", query),
      enter: (input) => call("stock.item.enter", input),
      settings: (input) => call("stock.item.settings", input),
      itemLabel: (input) => call("stock.item.itemLabel", input),
    }),
    [call]
  );
  const product = card.data;
  const vatHint = useVatRateHint(
    (product?.["vat"] as { sale: TakenVatRate } | undefined)?.sale
  );
  const close = (): void => setDialog(null);
  const receive = (): void =>
    navigation.navigate({ view: "receive-goods", product: id });
  const changed = (): void => {
    close();
    setRevision((round) => round + 1);
  };
  return (
    <>
      <StockItemPage<Source, StockItemView>
        product={id as never}
        api={api}
        hasShelves={false}
        back={{
          label: "Stok",
          onClick: () => navigation.navigate({ view: "stock" }),
        }}
        revision={revision}
        summary={() =>
          product === null ? null : (
            <FormGridItem span={4}>
              <ReadOnlyValue
                label="Tür"
                value={groupOf(product["group"]) || null}
              />
            </FormGridItem>
          )
        }
        actions={({ tracking }) => [
          // A lot tracked card has it as its next step.
          ...(tracking === "none"
            ? [{ id: "receive", label: "Mal kabul yaz", onSelect: receive }]
            : []),
          {
            id: "discard",
            label: "Stoktan düş",
            onSelect: () => setDialog("discard"),
          },
          {
            id: "remove",
            label: "Ürünü sil",
            isDanger: true,
            onSelect: () => setDialog("remove"),
          },
        ]}
        onEdit={() => setDialog("card")}
        onReceive={receive}
        onShowLabel={show}
        onOpenDocument={(source) => {
          const { id: from } = source;
          navigation.navigate(
            source.type === PRACTICE_RECORD_TYPES.goods
              ? { view: "goods", id: from }
              : source.type === PRACTICE_RECORD_TYPES.encounter
                ? { view: "encounter", id: from }
                : { view: "client", id: from }
          );
        }}
        testId="product"
      />
      {product === null || dialog === null ? null : dialog === "card" ? (
        <ProgramRecordDialog
          record="product"
          row={product}
          fields={[...PRODUCT_CARD, "active"]}
          more={SELDOM_ASKED}
          {...(vatHint === undefined ? {} : { hints: { vat_rate: vatHint } })}
          title={product.name}
          onClose={close}
          onSaved={changed}
        />
      ) : dialog === "discard" ? (
        <DiscardDialog from={product} onClose={close} onDone={changed} />
      ) : (
        <ConfirmDialog
          isOpen
          variant="destructive"
          title={`${product.name} silinsin mi?`}
          description="Artık kullanmadığınız ürünü silmek yerine “Kullanımda” işaretini kaldırabilirsiniz; silinen ürün geri gelmez."
          confirmLabel="Ürünü sil"
          onClose={close}
          onConfirm={() =>
            act(async () => {
              await call("catalog.product:remove", {
                id,
                version: product.version,
              });
              toast.success(`${product.name} silindi.`);
              navigation.navigate({ view: "stock" });
            })
          }
        />
      )}
    </>
  );
};

export { ProductPage };
