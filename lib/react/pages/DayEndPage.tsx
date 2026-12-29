import { formatDay } from "@handijitcom/app-kit";
import { useNavigation, useReadOnly } from "@handijitcom/app-kit/react";
import type { CashSession } from "@handijitcom/domain-treasury";
import { CashCloseWizard } from "@handijitcom/domain-treasury/react";
import type { CashClosePort } from "@handijitcom/domain-treasury/react";
import { formatMoney, toast } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { rowActions } from "../cells";
import { act, RowButton, useEngine } from "../kit";
import { ListScreen, listTab } from "../list";
import type { Route } from "../routes";

const differenceText = (difference: number | null): string =>
  difference === null || difference === 0
    ? formatMoney(0)
    : difference > 0
      ? `Fazla ${formatMoney(difference)}`
      : `Eksik ${formatMoney(-difference)}`;

/** Geçmiş gün sonları: each closed day with its paper to print again. */
const DayEndsPage = (): ReactElement => {
  const { call, print } = useEngine();
  const navigation = useNavigation<Route>();
  const [revision, setRevision] = useState(0);
  return (
    <ListScreen
      title="Geçmiş gün sonları"
      revision={revision}
      activeId="closed"
      routeOf={() => ({ view: "day-ends" })}
      testId="day-ends"
      tabs={[
        listTab<CashSession & { readonly canReopen: boolean }>({
          id: "closed",
          label: "Kapanan günler",
          source: {
            channel: "treasury.session.list",
            input: { isClosed: true },
          },
          hasSearch: false,
          cells: "final",
          noun: "gün",
          empty: "Henüz kapanmış gün yok.",
          placeholder: "",
          add: {
            label: "Gün sonu yap",
            onClick: () => navigation.navigate({ view: "day-end" }),
          },
          onOpen: ({ id }) => print({ output: "cash-close", record: id }),
          columns: [
            {
              key: "day",
              label: "Gün",
              isAlwaysVisible: true,
              render: (row) => formatDay(row.closingDate as string),
            },
            {
              key: "expected",
              label: "Kasada olması gereken",
              isMoney: true,
              render: (row) => formatMoney(row.expected ?? 0),
            },
            {
              key: "counted",
              label: "Sayılan",
              isMoney: true,
              render: (row) => formatMoney(row.counted ?? 0),
            },
            {
              key: "difference",
              label: "Fark",
              isMoney: true,
              render: (row) => differenceText(row.difference),
            },
            { key: "note", label: "Not", render: (row) => row.note ?? "–" },
            {
              ...rowActions,
              render: ({ canReopen, id }) =>
                canReopen && (
                  <RowButton
                    label="Geri al"
                    onClick={() =>
                      act(async () => {
                        await call("treasury.session.reopen", { session: id });
                        toast.success(
                          "Gün sonu geri alındı. Parayı sayıp yeniden kapatın."
                        );
                        setRevision((now) => now + 1);
                      })
                    }
                  />
                ),
            },
          ],
        }),
      ]}
    />
  );
};

/** Gün sonu: the till counted once, the difference explained, the day closed. */
const DayEndWizard = (): ReactElement => {
  const { call, print } = useEngine();
  const navigation = useNavigation<Route>();
  return (
    <CashCloseWizard
      port={{
        read: () =>
          call<Awaited<ReturnType<CashClosePort["read"]>>>(
            "treasury.session.read"
          ),
        // Asking for the till opens its day.
        open: () => Promise.resolve(),
        close: (counts, yes) =>
          call("treasury.session.close", {
            ...yes,
            counts: counts.map(({ comparisons, counted, note, sessionId }) => ({
              comparisons,
              counted,
              note,
              sessionId,
            })),
          }),
        print: ([session]) =>
          print({ output: "cash-close", record: session as string }),
      }}
      onDone={() => navigation.navigate({ view: "billing", tab: "cash" })}
    />
  );
};

/** Asking for the till opens its day, so a read-only program shows the closed ones. */
const DayEndPage = (): ReactElement =>
  useReadOnly() === null ? <DayEndWizard /> : <DayEndsPage />;

export { DayEndPage, DayEndsPage };
