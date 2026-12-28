import { readAll, useLoad } from "@handijitcom/app-kit/program-react";
import { PatternState, WriteFormDialog } from "@handijitcom/app-kit/react";
import { FormGrid, FormGridItem, toast } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { MoneyField, useEngine, useSave } from "../kit";
import type { Named, Row } from "../kit";

type PricedRow = Row & Named;

/** The card keeps ten thousandths of a lira; the screens speak in kuruş. */
const kurusOf = (row: PricedRow): number | null =>
  typeof row["sale_price"] === "number"
    ? Math.round(row["sale_price"] / 100)
    : null;

/**
 * Fiyatlarınızı yazın: every service with the price the program came with, before any of them is
 * owed by anybody. The first start asks it, and it is answered by saving it, changed or not.
 */
const PricesDialog = ({
  onClose,
  onDone,
}: {
  readonly onClose: () => void;
  readonly onDone: () => Promise<void>;
}): ReactElement => {
  const { call } = useEngine();
  const services = useLoad(
    () => readAll<PricedRow>(call, "services.service:list"),
    []
  );
  const [prices, setPrices] = useState<Readonly<Record<string, number | null>>>(
    {}
  );
  const save = useSave([]);
  const rows = (services.data ?? []).filter((row) => row["active"] !== false);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Fiyatlarınız böyle mi?"
      description="Listedeki fiyatlar örnektir. İş bitince borca bunlar yazılır; kendi fiyatlarınızı yazıp kaydedin."
      submitLabel="Fiyatlarım bunlar"
      isSubmitting={save.isSaving}
      isDirty={Object.keys(prices).length > 0}
      error={save.error}
      reads={[services]}
      size="standard"
      testId="prices-dialog"
      onSubmit={async () => {
        await save.run(async () => {
          for (const row of rows) {
            const price = prices[row.id];
            if (price === undefined || price === kurusOf(row)) continue;
            await call("services.service:save", {
              id: row.id,
              version: row["version"],
              sale_price: price === null ? null : price * 100,
            });
          }
          await onDone();
          toast.success("Fiyatlar kaydedildi.");
        });
      }}
    >
      <PatternState
        isLoading={services.isLoading && services.data === null}
        error={services.error}
        onRetry={services.reload}
        skeletonRows={6}
      >
        <FormGrid>
          {rows.map((row) => {
            const typed = prices[row.id];
            return (
              <FormGridItem span={6} key={row.id}>
                <MoneyField
                  label={row.name}
                  value={typed === undefined ? kurusOf(row) : typed}
                  onChange={(value) =>
                    setPrices((before) => ({ ...before, [row.id]: value }))
                  }
                />
              </FormGridItem>
            );
          })}
        </FormGrid>
      </PatternState>
    </WriteFormDialog>
  );
};

export { PricesDialog };
