import { todayIso } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
import {
  AccountState,
  ContentCard,
  StatementTable,
  WriteButton,
} from "@handijitcom/app-kit/react";
import type {
  AccountBalance,
  StatementRange,
  StatementRow,
} from "@handijitcom/app-kit/react";
import { formatMoney, Text, UIVariant } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { ChargeAddDialog, ChargeDrawer } from "./dialogs/charge";
import { CollectFor, DepositDialog, PayOutDialog } from "./dialogs/collect";
import { InstalmentDrawer, InstalmentPlanDialog } from "./dialogs/instalments";
import { PaymentDrawer } from "./dialogs/payment";
import { useHolder } from "./holder";
import { useEngine } from "./kit";
import type { AccountNow, Named } from "./kit";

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
  overdueAmount: state?.overdueAmount ?? 0,
  today: todayIso(),
});

type MoneyAct = "charge" | "collect" | "deposit" | "payOut" | "plan";
type Shown =
  | { [Kind in MoneyAct]: { readonly kind: Kind } }[MoneyAct]
  | {
      readonly kind: "document";
      readonly document: string;
      readonly id: string;
    };

/** Hesap: what is owed now, the money's acts, and every movement with its document. */
const AccountTab = ({
  account,
}: {
  readonly account: string;
}): ReactElement => {
  const { call, excel, print } = useEngine();
  const { holder, load: holding } = useHolder(account);
  const [shown, setShown] = useState<Shown | null>(null);
  const [range, setRange] = useState<StatementRange>(firstRange);
  const state = useLoad(
    () => call<AccountNow>("party.account.state", { account }),
    [account]
  );
  const statement = useLoad(
    () =>
      call<{
        readonly opening: number;
        readonly rows: readonly StatementLine[];
      }>("party.account.statement", {
        account,
        ...range,
      }),
    [account, range.from, range.to]
  );
  const close = (): void => setShown(null);
  const changed = (): void => {
    state.reload();
    statement.reload();
  };
  const done = (): void => {
    close();
    changed();
  };
  const owed = Math.max(0, state.data?.balance ?? 0);
  /** What stands on the account as theirs. */
  const theirs = Math.max(0, -(state.data?.balance ?? 0));
  const isSupplier = holder?.isSupplier === true;
  const name = holder?.name ?? "";
  // An owner of several animals says whose work it is; a lone file is known.
  const file = holder?.files.length === 1 ? (holder.files[0] ?? null) : null;
  const button = (label: string, kind: MoneyAct) => (
    <WriteButton
      type="button"
      isNew={kind === "charge"}
      // What is collected is what is owed now, not before the last payment.
      reads={[state, holding]}
      variant={UIVariant.SECONDARY}
      onClick={() => setShown({ kind })}
    >
      {label}
    </WriteButton>
  );
  /** The documents that open beside the statement. */
  const opens = ({ document, documentId }: StatementLine) =>
    document === "charge" ||
    document === "collection" ||
    document === "instalmentPlan"
      ? () => setShown({ kind: "document", document, id: documentId })
      : undefined;
  const item = {
    output: "account-statement",
    record: account,
    params: { from: range.from, to: range.to },
  };
  return (
    <>
      <ContentCard
        title={isSupplier && theirs > 0 ? "Bizim borcumuz" : "Güncel borç"}
      >
        <div className="hd-practice-stack">
          {isSupplier && theirs > 0 ? (
            <Text>{`${name} için ödenecek ${formatMoney(theirs)}`}</Text>
          ) : (
            <AccountState balance={balanceOf(state.data)} />
          )}
          {holder !== null && (
            <div className="hd-practice-actions">
              {owed > 0 && button("Tahsil et", "collect")}
              {theirs > 0 &&
                button(isSupplier ? "Ödeme yap" : "Para geri ver", "payOut")}
              {holder.files.length > 0 && button("Ücret yaz", "charge")}
              {holder.files.length > 0 && button("Kapora al", "deposit")}
              {owed > 0 && file !== null && button("Ödeme planı yap", "plan")}
            </div>
          )}
        </div>
      </ContentCard>
      <StatementTable
        rows={(statement.data?.rows ?? []).map((line) => ({
          ...line,
          document: {
            label: line.label,
            ...(opens(line) === undefined
              ? {}
              : { onOpen: opens(line) as () => void }),
          },
        }))}
        opening={statement.data?.opening}
        range={range}
        isSupplier={isSupplier}
        onRangeChange={setRange}
        onPrint={() => print(item)}
        onExport={() => excel(item)}
        isLoading={statement.isLoading && statement.data === null}
        error={statement.error}
        onRetry={statement.reload}
        emptyText="Bu tarihler arasında hareket yok."
      />
      {shown === null ? null : shown.kind === "collect" ? (
        <CollectFor
          account={account}
          name={name}
          suggested={state.data?.payNow ?? owed}
          onClose={close}
          onCollected={done}
        />
      ) : shown.kind === "payOut" ? (
        <PayOutDialog
          account={account}
          name={name}
          owed={theirs}
          isSupplier={isSupplier}
          onClose={close}
          onDone={done}
        />
      ) : shown.kind === "charge" ? (
        <ChargeAddDialog client={file} onClose={close} onDone={done} />
      ) : shown.kind === "deposit" ? (
        <DepositDialog client={file} onClose={close} onTaken={done} />
      ) : shown.kind === "plan" ? (
        <InstalmentPlanDialog
          client={file as Named}
          onClose={close}
          onDone={done}
        />
      ) : shown.document === "charge" ? (
        <ChargeDrawer id={shown.id} onClose={close} onChanged={changed} />
      ) : shown.document === "collection" ? (
        <PaymentDrawer id={shown.id} onClose={close} onChanged={changed} />
      ) : (
        <InstalmentDrawer
          id={shown.id}
          name={name}
          onClose={close}
          onChanged={changed}
        />
      )}
    </>
  );
};

export { AccountTab, balanceOf };
