import { formatDay } from "@handijitcom/app-kit";
import { useNavigation, useReadOnly } from "@handijitcom/app-kit/react";
import type { CashSession } from "@handijitcom/domain-treasury";
import { CashCloseWizard } from "@handijitcom/domain-treasury/react";
import type { CashClosePort } from "@handijitcom/domain-treasury/react";
import { formatMoney } from "@handijitcom/ui";
import type { ReactElement } from "react";

import { useEngine } from "../kit";
import type { Page } from "../kit";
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
  return (
    <ListScreen
      title="Geçmiş gün sonları"
      activeId="closed"
      routeOf={() => ({ view: "day-ends" })}
      testId="day-ends"
      tabs={[
        listTab<CashSession>({
          id: "closed",
          label: "Kapanan günler",
          source: async ({ limit }) => {
            const { rows } = await call<Page<CashSession>>(
              "treasury.session.list",
              { limit }
            );
            const closed = rows.filter((row) => row.closingDate !== null);
            return { rows: closed, total: closed.length };
          },
          hasSearch: false,
          noun: "gün",
          empty: "Henüz kapanmış gün yok.",
          placeholder: "",
          add: {
            label: "Gün sonu yap",
            onClick: () => navigation.navigate({ view: "day-end" }),
          },
          onOpen: ({ id }) => void print({ output: "cash-close", record: id }),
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
        close: (counts) =>
          call("treasury.session.close", {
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
