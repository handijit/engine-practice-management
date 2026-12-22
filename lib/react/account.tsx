import { todayIso } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
import {
  AccountState,
  ContentCard,
  StatementTable,
} from "@handijitcom/app-kit/react";
import type {
  AccountBalance,
  StatementRange,
  StatementRow,
} from "@handijitcom/app-kit/react";
import type { ReactElement } from "react";
import { useState } from "react";

import { useEngine } from "./kit";
import type { AccountNow } from "./kit";

type StatementLine = Omit<StatementRow, "document"> & {
  readonly document: string;
  readonly documentId: string;
  readonly label: string;
};

/** The statement's first range: from the first day of last month up to today. */
const firstRange = (): StatementRange => {
  const today = todayIso();
  const [year, month] = today.split("-").map(Number) as [number, number];
  return {
    from: new Date(Date.UTC(year, month - 2, 1)).toISOString().slice(0, 10),
    to: today,
  };
};

/** An account's state as app-kit draws it. */
const balanceOf = (state: AccountNow | null): AccountBalance => ({
  balance: state?.balance ?? 0,
  dueDate: state?.dueDate ?? null,
  today: todayIso(),
});

/** Hesap: what is owed now, and every movement with its document. */
const AccountTab = ({
  account,
}: {
  readonly account: string;
}): ReactElement => {
  const { call, excel, print } = useEngine();
  const [range, setRange] = useState<StatementRange>(firstRange);
  const state = useLoad(
    () => call<AccountNow>("party.account.state", { account }),
    [account]
  );
  const statement = useLoad(
    () =>
      call<{ rows: readonly StatementLine[] }>("party.account.statement", {
        account,
        ...range,
      }),
    [account, range.from, range.to]
  );
  const item = {
    output: "account-statement",
    record: account,
    params: { from: range.from, to: range.to },
  };
  return (
    <>
      <ContentCard title="Güncel borç">
        <AccountState balance={balanceOf(state.data)} />
      </ContentCard>
      <StatementTable
        rows={(statement.data?.rows ?? []).map((line) => ({
          ...line,
          document: { label: line.label },
        }))}
        range={range}
        onRangeChange={setRange}
        onPrint={() => void print(item)}
        onExport={() => void excel(item)}
        isLoading={statement.isLoading && statement.data === null}
        error={statement.error}
        onRetry={statement.reload}
        emptyText="Bu tarihler arasında hareket yok."
      />
    </>
  );
};

export { AccountTab, balanceOf };
