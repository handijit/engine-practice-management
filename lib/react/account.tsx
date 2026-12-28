import { formatDay, todayIso } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
import {
  AccountState,
  ContentCard,
  StatementTable,
  TableCard,
  WriteButton,
} from "@handijitcom/app-kit/react";
import type {
  AccountBalance,
  StatementRange,
  StatementRow,
} from "@handijitcom/app-kit/react";
import {
  Alert,
  DataTable,
  formatMoney,
  Text,
  toast,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { closed } from "./cells";
import { ChargeAddDialog, ChargeDrawer } from "./dialogs/charge";
import { CollectFor, DepositDialog, PayOutDialog } from "./dialogs/collect";
import { DebtDrawer } from "./dialogs/debt";
import { InstalmentDrawer, InstalmentPlanDialog } from "./dialogs/instalments";
import { PackageSaleDialog } from "./dialogs/package-sale";
import { PaymentDrawer } from "./dialogs/payment";
import { useHolder } from "./holder";
import { act, useEngine } from "./kit";
import type { AccountNow, Named } from "./kit";

type StatementLine = Omit<StatementRow, "document"> & {
  readonly document: string;
  readonly documentId: string;
  readonly label: string;
};
type Instalment = {
  readonly id: string;
  readonly plan: string;
  readonly label: string;
  readonly dueOn: string;
  readonly amount: number;
  readonly paid: number;
  readonly open: number;
};

/** Every movement there is: whoever wants fewer days chooses them. */
const ALL_TIME: StatementRange = { from: "", to: "" };
/** The ends that were chosen; one left out is open. */
const chosenDays = ({ from, to }: StatementRange): Partial<StatementRange> => ({
  ...(from === "" ? {} : { from }),
  ...(to === "" ? {} : { to }),
});

/** An account's state as app-kit draws it. */
const balanceOf = (state: AccountNow | null): AccountBalance => ({
  balance: state?.balance ?? 0,
  dueDate: state?.dueDate ?? null,
  overdueAmount: state?.overdueAmount ?? 0,
  today: todayIso(),
});

type MoneyAct =
  "charge" | "collect" | "deposit" | "package" | "payOut" | "plan";
type Shown =
  | { [Kind in MoneyAct]: { readonly kind: Kind } }[MoneyAct]
  | {
      readonly kind: "document";
      readonly document: string;
      readonly id: string;
    };

/** What the file owes on the account of its last owner or payer, and the way to bring it here. */
const LeftBehind = ({
  client,
  onMoved,
}: {
  readonly client: Named;
  readonly onMoved: () => void;
}): ReactElement | null => {
  const { call } = useEngine();
  const load = useLoad(
    () =>
      call<{ readonly amount: number; readonly names: readonly string[] }>(
        "billing.charge.left",
        { client: client.id }
      ),
    [client.id]
  );
  const left = load.data;
  if (left === null || left.amount === 0) return null;
  return (
    <Alert tone="warning" title="Borcu önceki hesapta kaldı">
      <div className="hd-practice-stack">
        <Text>{`${client.name} için ${left.names.join(", ")} adına ${formatMoney(left.amount)} borç duruyor.`}</Text>
        <div className="hd-practice-actions">
          <WriteButton
            type="button"
            variant={UIVariant.SECONDARY}
            reads={[load]}
            onClick={() =>
              act(async () => {
                await call("billing.charge.follow", { client: client.id });
                toast.success("Borç bu hesaba geçti.");
                load.reload();
                onMoved();
              })
            }
          >
            Borcu bu hesaba geçir
          </WriteButton>
        </div>
      </div>
    </Alert>
  );
};

/** Hesap: what is owed now, the money's acts, and every movement with its document. */
const AccountTab = ({
  account,
  client = null,
}: {
  readonly account: string;
  /** The file it was opened from. */
  readonly client?: Named | null;
}): ReactElement => {
  const { call, excel, print, profile, term } = useEngine();
  const hasPackages = profile.isModuleOn("plans");
  const { holder, load: holding } = useHolder(account);
  const [shown, setShown] = useState<Shown | null>(null);
  const [range, setRange] = useState<StatementRange>(ALL_TIME);
  const state = useLoad(
    () => call<AccountNow>("party.account.state", { account }),
    [account]
  );
  const statement = useLoad(
    () =>
      call<{
        readonly opening: number;
        readonly rows: readonly StatementLine[];
        readonly instalments: readonly Instalment[];
      }>("party.account.statement", {
        account,
        ...chosenDays(range),
      }),
    [account, range.from, range.to]
  );
  const instalments = statement.data?.instalments ?? [];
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
    document === "debt" ||
    document === "instalmentPlan"
      ? () => setShown({ kind: "document", document, id: documentId })
      : undefined;
  const item = {
    output: "account-statement",
    record: account,
    params: chosenDays(range),
  };
  return (
    <>
      {client !== null && (
        <LeftBehind key={account} client={client} onMoved={changed} />
      )}
      <ContentCard
        title={
          isSupplier && theirs > 0
            ? "Bizim borcumuz"
            : client !== null && name !== "" && name !== client.name
              ? `${name} adına hesap`
              : "Güncel borç"
        }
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
              {hasPackages &&
                file !== null &&
                button(`${term("package")} sat`, "package")}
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
        // Without a first day there is nothing before it.
        opening={range.from === "" ? undefined : statement.data?.opening}
        range={range}
        isSupplier={isSupplier}
        onRangeChange={setRange}
        onPrint={() => print(item)}
        onExport={() => excel(item)}
        isLoading={statement.isLoading && statement.data === null}
        error={statement.error}
        onRetry={statement.reload}
        emptyText={
          range.from === "" && range.to === ""
            ? "Henüz hareket yok."
            : "Bu tarihler arasında hareket yok."
        }
      />
      {instalments.length > 0 && (
        <TableCard
          title="Taksitler"
          footer={
            <Text variant="caption">
              Yukarıdaki borcun ödeme günleridir; bu tutarlar borca ayrıca
              eklenmez.
            </Text>
          }
        >
          <DataTable<Instalment>
            label="Taksitler"
            rows={[...instalments]}
            getRowKey={({ id }) => id}
            onRowActivate={({ plan }) =>
              setShown({
                kind: "document",
                document: "instalmentPlan",
                id: plan,
              })
            }
            columns={closed("final", [
              {
                key: "label",
                label: "Taksit",
                isAlwaysVisible: true,
                render: ({ label }) => label,
              },
              {
                key: "dueOn",
                label: "Ödeme günü",
                isAlwaysVisible: true,
                render: ({ dueOn }) => formatDay(dueOn),
              },
              {
                key: "amount",
                label: "Tutar",
                isMoney: true,
                render: ({ amount }) => formatMoney(amount),
              },
              {
                key: "paid",
                label: "Ödenen",
                isMoney: true,
                render: ({ paid }) => (paid === 0 ? "–" : formatMoney(paid)),
              },
              {
                key: "open",
                label: "Kalan",
                isAlwaysVisible: true,
                isMoney: true,
                render: ({ open }) => formatMoney(open),
              },
            ])}
          />
        </TableCard>
      )}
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
      ) : shown.kind === "package" ? (
        <PackageSaleDialog
          client={file as Named}
          onClose={close}
          onDone={() => {
            toast.success(`${term("package")} satıldı.`);
            done();
          }}
        />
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
      ) : shown.document === "debt" ? (
        <DebtDrawer
          id={shown.id}
          name={name}
          onClose={close}
          onChanged={changed}
        />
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
