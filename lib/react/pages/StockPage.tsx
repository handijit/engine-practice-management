import {
  ProgramRecordDialog,
  RecordListSettings,
  useVatRateHint,
} from "@handijitcom/app-kit/program-react";
import { useNavigation } from "@handijitcom/app-kit/react";
import {
  GOODS_RECEIPT,
  LOT_STATUSES,
  USAGE,
} from "@handijitcom/engine-practice-management";
import { StatusBadge, toast } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import {
  day,
  money,
  name,
  optionsOf,
  state,
  text,
  textOf,
  useRefColumn,
} from "../columns";
import type { Column } from "../columns";
import { SaleDialog } from "../dialogs/sale";
import { DiscardDialog, UsageDialog } from "../dialogs/stock";
import type { FromStock } from "../dialogs/stock";
import { CancelDialog } from "../dialogs/cancel";
import { RowButton, useEngine } from "../kit";
import type { Row } from "../kit";
import { ListScreen, listTab } from "../list";
import type { Route, StockTab } from "../routes";
import { LOT_TONES, PAPER_TONES, PRODUCT_CARD, quantityColumn } from "../stock";
import { nameColumn, priceText, useNames } from "./records-page";
import type { NamedRow } from "./records-page";
import { SELDOM_ASKED } from "./ServicesPage";

type Shown =
  | { readonly kind: "product" }
  | { readonly kind: "usage" }
  | { readonly kind: "sale" }
  | { readonly kind: "discard"; readonly from: FromStock }
  | { readonly kind: "back"; readonly usage: string };

/** Stok: what is kept, until when it is good, what came and what was used for whom. */
const StockPage = ({
  tab = "products",
}: {
  readonly tab?: StockTab;
}): ReactElement => {
  const { call, lower, term } = useEngine();
  const navigation = useNavigation<Route>();
  const refColumn = useRefColumn();
  const vatHint = useVatRateHint();
  const groupOf = useNames("catalog.group");
  const [shown, setShown] = useState<Shown | null>(null);
  const [revision, setRevision] = useState(0);
  const close = (): void => setShown(null);
  const done = (): void => {
    close();
    setRevision((round) => round + 1);
  };
  const openProduct = ({ id }: Row): void =>
    navigation.navigate({ view: "product", id });
  const add = {
    label: `Yeni ${lower("product")}`,
    onClick: () => setShown({ kind: "product" }),
  };
  const receive = {
    label: "Mal kabul yaz",
    isNew: true,
    onClick: () => navigation.navigate({ view: "receive-goods" }),
  };
  const products: readonly Column[] = [
    name(),
    quantityColumn("on_hand", "Stok"),
    {
      key: "sale_price",
      label: "Satış fiyatı (KDV dahil)",
      isMoney: true,
      render: (row) => priceText(row["sale_price"]),
    },
    quantityColumn("critical", "Kritik seviye"),
    day("next_expiry", "En yakın SKT"),
    {
      key: "group",
      label: "Tür",
      render: (row) => groupOf(row["group"]) || "–",
    },
    {
      key: "active",
      label: "Durum",
      readOnly: "page",
      render: (row) =>
        row["active"] === false ? (
          <StatusBadge tone="neutral">Kullanılmıyor</StatusBadge>
        ) : row["is_critical"] === true ? (
          <StatusBadge tone="danger">Kritik</StatusBadge>
        ) : (
          <StatusBadge tone="success">Kullanımda</StatusBadge>
        ),
    },
  ];
  const actions = (render: (row: Row) => ReactElement | null): Column => ({
    key: "actions",
    srLabel: "İşlemler",
    isAlwaysVisible: true,
    render,
  });
  return (
    <>
      <ListScreen
        title="Stok"
        activeId={tab}
        revision={revision}
        routeOf={(id) => ({ view: "stock", tab: id as StockTab })}
        testId="stock"
        moreActions={[
          {
            id: "sale",
            label: `${term("product")} sat`,
            isWrite: true,
            onSelect: () => setShown({ kind: "sale" }),
          },
          {
            id: "count",
            label: "Sayım yap",
            isWrite: true,
            onSelect: () => navigation.navigate({ view: "stock-count" }),
          },
        ]}
        tabs={[
          listTab({
            id: "products",
            label: term("product.plural"),
            source: "catalog.product",
            noun: lower("product"),
            placeholder: "Ad, kod ya da barkod",
            add,
            columns: products,
            onOpen: openProduct,
          }),
          listTab({
            id: "critical",
            label: "Azalanlar",
            source: "catalog.product",
            filters: { critical: true },
            noun: lower("product"),
            empty: "Kritik seviyenin altına inen ürün yok.",
            placeholder: "Ad, kod ya da barkod",
            add: receive,
            columns: products,
            onOpen: openProduct,
          }),
          listTab({
            id: "lots",
            label: term("lot.plural"),
            source: "stock.lot",
            noun: lower("lot"),
            empty:
              "Stokta lot yok; lotuyla tutulan ürünler mal kabulle buraya girer.",
            placeholder: "Ürün ya da lot no",
            add: receive,
            columns: [
              {
                ...refColumn("product", term("product"), "product"),
                isAlwaysVisible: true,
              },
              text("lot_no", "Lot no"),
              day("expires_on", "Son kullanma tarihi"),
              quantityColumn("on_hand", "Stok"),
              state("lot_status", LOT_STATUSES, LOT_TONES),
              actions((row) => (
                <RowButton
                  label="Stoktan düş"
                  onClick={() =>
                    setShown({
                      kind: "discard",
                      from: {
                        id: row["product"] as string,
                        name: textOf(row, "product_name") ?? "",
                        lot: row.id,
                      },
                    })
                  }
                />
              )),
            ],
          }),
          listTab({
            id: "receipts",
            label: term("goodsReceipt.plural"),
            source: "stock.receipt",
            noun: lower("goodsReceipt"),
            placeholder: "Tedarikçi ya da belge no",
            add: receive,
            onOpen: ({ id }) => navigation.navigate({ view: "goods", id }),
            columns: [
              name("Tedarikçi", "supplier"),
              text("products", term("product.plural")),
              money("total", "Tutar (KDV dahil)"),
              state(
                "receipt_status",
                optionsOf(GOODS_RECEIPT, "receipt_status"),
                PAPER_TONES
              ),
              day("received_on", "Tarih"),
              text("document_no", "Belge no"),
            ],
          }),
          listTab({
            id: "usages",
            label: term("usage.plural"),
            source: "stock.usage",
            noun: lower("usage"),
            placeholder: "Ürün, kişi ya da lot no",
            add: {
              label: "Kullanım yaz",
              isNew: true,
              onClick: () => setShown({ kind: "usage" }),
            },
            columns: [
              {
                ...refColumn("client", term("client"), "client"),
                isAlwaysVisible: true,
              },
              refColumn("product", term("product"), "product"),
              quantityColumn("quantity", "Miktar"),
              money("total", "Tutar"),
              state(
                "usage_status",
                optionsOf(USAGE, "usage_status"),
                PAPER_TONES
              ),
              day("used_on", "Tarih"),
              refColumn("staff", term("staff"), "employee"),
              text("lots", "Lot"),
              actions((row) =>
                row["usage_status"] === "live" ? (
                  <RowButton
                    label="Geri al"
                    onClick={() => setShown({ kind: "back", usage: row.id })}
                  />
                ) : null
              ),
            ],
          }),
          {
            id: "groups",
            label: term("productGroup.plural"),
            panel: (
              <RecordListSettings<NamedRow>
                record="product_group"
                label={term("productGroup.plural")}
                addLabel={`Yeni ${lower("productGroup")}`}
                emptyMessage={`Henüz ${lower("productGroup")} yok.`}
                columns={[
                  nameColumn,
                  {
                    key: "products",
                    label: term("product"),
                    isNumeric: true,
                    render: (row) => String(row["products"]),
                  },
                ]}
              />
            ),
          },
        ]}
      />
      {shown === null ? null : shown.kind === "product" ? (
        <ProgramRecordDialog
          record="product"
          fields={[...PRODUCT_CARD, "critical"]}
          more={SELDOM_ASKED}
          {...(vatHint === undefined ? {} : { hints: { vat_rate: vatHint } })}
          title={add.label}
          onClose={close}
          onSaved={openProduct as (row: { id: string }) => void}
        />
      ) : shown.kind === "usage" ? (
        <UsageDialog onClose={close} onDone={done} />
      ) : shown.kind === "sale" ? (
        <SaleDialog onClose={close} onDone={done} />
      ) : shown.kind === "discard" ? (
        <DiscardDialog from={shown.from} onClose={close} onDone={done} />
      ) : (
        <CancelDialog
          title="Kullanım geri alınsın mı?"
          description="Ürün stoğa döner; yazılmış ücreti varsa o da geri alınır."
          submitLabel="Geri al"
          onClose={close}
          onCancel={async (said) => {
            await call("stock.consume.reverse", {
              usage: shown.usage,
              ...said,
            });
            toast.success("Kullanım geri alındı.");
            done();
          }}
        />
      )}
    </>
  );
};

export { StockPage };
