import { WriteFormDialog } from "@handijitcom/app-kit/react";
import {
  Button,
  DataTable,
  FormGrid,
  FormGridItem,
  formatMoney,
  MoneyInput,
  QuantityInput,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { RecordChoice, unfilled, useAdding, useEngine, useSave } from "../kit";
import type { Named, Row } from "../kit";
import { QTY } from "../stock";
import { CollectFor } from "./collect";

type Line = {
  readonly product: string;
  readonly name: string;
  readonly quantity: number | null;
  /** Kuruş with VAT, for one. */
  readonly price: number | null;
};
type Debt = {
  readonly account: string;
  readonly open: number;
  readonly charges: readonly {
    readonly charge: string;
    readonly amount: number;
  }[];
};

const totalOf = ({ price, quantity }: Line): number =>
  Math.round(((quantity ?? 0) * (price ?? 0)) / QTY);

/** What a line lacks, in the user's words; null when they can all be written. */
const problemOf = (lines: readonly Line[]): string | null => {
  if (lines.length === 0) return "Satılan ürünü ekleyin.";
  for (const { name, price, quantity } of lines) {
    if (quantity === null || quantity === 0)
      return `“${name}” için miktarı yazın.`;
    if (price === null) return `“${name}” için fiyatı yazın.`;
  }
  return null;
};

/** Ürün sat: what is sold at the desk leaves the stock and is owed; then its money is asked for. */
const SaleDialog = ({
  onClose,
  onDone,
}: {
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call, lower, term } = useEngine();
  const [client, setClient] = useState<Named | null>(null);
  const [lines, setLines] = useState<readonly Line[]>([]);
  const [added, setAdded] = useState(0);
  const [debt, setDebt] = useState<Debt | null>(null);
  const save = useSave(["client", "lines"]);
  const adding = useAdding();
  const change = (product: string, patch: Partial<Line>): void =>
    setLines(
      lines.map((line) =>
        line.product === product ? { ...line, ...patch } : line
      )
    );
  const add = async (chosen: Named): Promise<void> => {
    const row = await call<Row & Named>("catalog.product:get", chosen.id);
    const price = row["sale_price"];
    setAdded((count) => count + 1);
    // The same thing read twice is two of it.
    setLines((now) =>
      now.some(({ product }) => product === row.id)
        ? now.map((line) =>
            line.product === row.id
              ? { ...line, quantity: (line.quantity ?? 0) + QTY }
              : line
          )
        : [
            ...now,
            {
              product: row.id,
              name: row.name,
              quantity: QTY,
              price: typeof price === "number" ? Math.round(price / 100) : null,
            },
          ]
    );
  };
  if (debt !== null)
    return (
      <CollectFor
        account={debt.account}
        name={client?.name ?? ""}
        suggested={debt.open}
        charges={debt.charges}
        onClose={onDone}
        onCollected={onDone}
      />
    );
  const problem = problemOf(lines);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`${term("product")} sat`}
      submitLabel="Satışı yaz"
      isSubmitting={save.isSaving}
      isDirty={client !== null || lines.length > 0}
      error={save.error ?? save.fieldError("lines")}
      reads={[adding.read]}
      footerNote={`Toplam ${formatMoney(lines.reduce((sum, line) => sum + totalOf(line), 0))}`}
      onSubmit={async () => {
        await save.run(async () => {
          const { usages } = await call<{ usages: string[] }>("stock.sell", {
            client: client?.id,
            lines: lines.map(({ price, product, quantity }) => ({
              product,
              quantity,
              price,
            })),
          });
          // It is sold: were the debt not read, it is still collected from the file.
          const owed = await call<Debt | null>("billing.usage.debt", {
            usages,
          }).catch(() => null);
          if (owed === null) onDone();
          else setDebt(owed);
        }, [
          ...unfilled("client", client?.id ?? "", "Kimin aldığını seçin."),
          ...(problem === null ? [] : [{ field: "lines", message: problem }]),
        ]);
      }}
      size="standard"
      testId="sale-dialog"
    >
      <FormGrid>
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
        <FormGridItem span={12}>
          <RecordChoice
            key={added}
            channel="catalog.product"
            filters={{ active: true }}
            label={`${term("product")} ekle`}
            value={null}
            placeholder="Ad ya da barkod"
            onChange={(chosen) => {
              if (chosen !== null) void adding.add(() => add(chosen));
            }}
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <DataTable<Line>
            label={term("product.plural")}
            rows={[...lines]}
            getRowKey={(line) => line.product}
            emptyMessage={`Barkodu okutun ya da ${lower("product.acc")} arayıp seçin.`}
            columns={[
              {
                key: "name",
                label: term("product"),
                isAlwaysVisible: true,
                render: (line) => line.name,
              },
              {
                key: "quantity",
                label: "Miktar",
                isAlwaysVisible: true,
                render: (line) => (
                  <QuantityInput
                    aria-label={`${line.name}, miktar`}
                    unitDigits={4}
                    value={line.quantity}
                    onChange={(quantity) => change(line.product, { quantity })}
                  />
                ),
              },
              {
                key: "price",
                label: "Fiyat (KDV dahil)",
                isAlwaysVisible: true,
                render: (line) => (
                  <MoneyInput
                    aria-label={`${line.name}, fiyat`}
                    minorDigits={2}
                    currency="TL"
                    value={line.price}
                    onChange={(price) => change(line.product, { price })}
                  />
                ),
              },
              {
                key: "actions",
                srLabel: "İşlemler",
                isAlwaysVisible: true,
                render: (line) => (
                  <Button
                    type="button"
                    variant={UIVariant.GHOST}
                    size={UISize.XSMALL}
                    onClick={() =>
                      setLines(
                        lines.filter(({ product }) => product !== line.product)
                      )
                    }
                  >
                    Çıkar
                  </Button>
                ),
              },
            ]}
          />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

export type { Debt };
export { SaleDialog };
