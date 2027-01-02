import { formatDay } from "@handijitcom/app-kit";
import { ListCount, useMoreList } from "@handijitcom/app-kit/program-react";
import {
  LeaveQuestion,
  ListPage,
  useNavigation,
  WriteFormDialog,
} from "@handijitcom/app-kit/react";
import { DataTable, QuantityInput, toast, TotalsList } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useEffect, useState } from "react";

import { useEngine, useSave } from "../kit";
import type { Named } from "../kit";
import type { Route } from "../routes";
import { quantityText } from "../stock";

/** A product, or a lot of one that is kept by its lots. */
type CountLine = Named & {
  readonly product: string;
  readonly lot: string | null;
  readonly lotNo: string | null;
  readonly expiresOn: string | null;
  readonly held: number;
};
type Counted = Readonly<
  Record<string, { readonly line: CountLine; readonly quantity: number }>
>;

/** Sayım: what is counted is written beside what the program knows; the rest is left alone. */
const StockCountPage = (): ReactElement => {
  const { call, lower, term } = useEngine();
  const navigation = useNavigation<Route>();
  const [search, setSearch] = useState("");
  const [counted, setCounted] = useState<Counted>({});
  const [isSaving, setSaving] = useState(false);
  const [isWritten, setWritten] = useState(false);
  const save = useSave();
  const list = useMoreList<CountLine>("stock.count.sheet", { search });
  useEffect(() => {
    if (isWritten) navigation.navigate({ view: "stock" });
  }, [isWritten, navigation]);
  const lines = Object.values(counted);
  const put = (line: CountLine, quantity: number | null): void =>
    setCounted((now) => {
      const others = Object.fromEntries(
        Object.entries(now).filter(([id]) => id !== line.id)
      );
      return quantity === null
        ? others
        : { ...others, [line.id]: { line, quantity } };
    });
  return (
    <>
      <LeaveQuestion isDirty={!isWritten && lines.length > 0} />
      <ListPage
        title="Sayım"
        testId="stock-count"
        primaryAction={{
          label: "Sayımı kaydet",
          isWrite: true,
          onClick: () => {
            if (lines.length === 0)
              toast.info("Önce saydığınız ürünlerin miktarını yazın.");
            else setSaving(true);
          },
        }}
        search={{
          value: search,
          onChange: setSearch,
          placeholder: "Ad, kod ya da barkod",
        }}
        footer={{
          count: <ListCount list={list} />,
          hint: `${String(lines.length)} satır sayıldı`,
        }}
        isLoading={list.isLoading && list.data === null}
        error={list.error}
        onRetry={list.reload}
        isEmpty={list.data?.rows.length === 0}
        isFiltered={search !== ""}
        onClearFilter={() => setSearch("")}
        empty={{ title: `Sayılacak ${lower("product")} yok.` }}
      >
        <DataTable<CountLine>
          label="Sayım"
          rows={[...(list.data?.rows ?? [])]}
          getRowKey={(row) => row.id}
          columns={[
            {
              key: "name",
              isWrapped: true,
              label: term("product"),
              isAlwaysVisible: true,
              render: (row) => row.name,
            },
            { key: "lot", label: "Lot no", render: (row) => row.lotNo ?? "–" },
            {
              key: "expires",
              label: "Son kullanma tarihi",
              render: (row) =>
                row.expiresOn === null ? "–" : formatDay(row.expiresOn),
            },
            {
              key: "held",
              readOnly: "computed",
              label: "Stok",
              isNumeric: true,
              render: (row) => quantityText(row.held),
            },
            {
              key: "counted",
              label: "Sayılan",
              isAlwaysVisible: true,
              render: (row) => (
                <QuantityInput
                  aria-label={[row.name, row.lotNo, "sayılan"]
                    .filter(Boolean)
                    .join(", ")}
                  unitDigits={4}
                  value={counted[row.id]?.quantity ?? null}
                  onChange={(quantity) => put(row, quantity)}
                />
              ),
            },
            {
              key: "difference",
              readOnly: "computed",
              label: "Fark",
              isNumeric: true,
              isAlwaysVisible: true,
              render: (row) => {
                const now = counted[row.id];
                return now === undefined
                  ? "–"
                  : quantityText(now.quantity - row.held);
              },
            },
          ]}
        />
      </ListPage>
      {isSaving && (
        <WriteFormDialog
          isOpen
          isDirty={false}
          onClose={() => setSaving(false)}
          title="Sayım kaydedilsin mi?"
          description="Stoğu farklı çıkan ürünler sayılan miktara getirilir; saymadıklarınız değişmez."
          submitLabel="Sayımı kaydet"
          isSubmitting={save.isSaving}
          error={save.error}
          onSubmit={async () => {
            await save.run(async () => {
              const { differences } = await call<{
                differences: readonly unknown[];
              }>("stock.count", {
                lines: lines.map(({ line, quantity }) => ({
                  product: line.product,
                  lot: line.lot,
                  counted: quantity,
                })),
              });
              toast.success(
                differences.length === 0
                  ? "Sayım kaydedildi; fark yok."
                  : `Sayım kaydedildi; ${String(differences.length)} satırın stoğu düzeltildi.`
              );
              setSaving(false);
              setWritten(true);
            });
          }}
          size="compact"
          testId="count-dialog"
        >
          <TotalsList
            items={[
              { term: "Sayılan satır", description: String(lines.length) },
              {
                term: "Farklı çıkan",
                description: String(
                  lines.filter(({ line, quantity }) => quantity !== line.held)
                    .length
                ),
              },
            ]}
          />
        </WriteFormDialog>
      )}
    </>
  );
};

export { StockCountPage };
