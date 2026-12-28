import { CollectDialog, WriteFormDialog } from "@handijitcom/app-kit/react";
import type { PaymentMethod } from "@handijitcom/app-kit/react";
import {
  ChipGroup,
  Field,
  FormGrid,
  FormGridItem,
  formatMoney,
  Input,
  Textarea,
  toast,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { useAsked } from "../asked";
import { MoneyField, RecordChoice, unfilled, useEngine, useSave } from "../kit";
import type { Named } from "../kit";

const METHODS: readonly {
  readonly value: PaymentMethod;
  readonly label: string;
}[] = [
  { value: "cash", label: "Nakit" },
  { value: "card", label: "Kart" },
  { value: "transfer", label: "Havale" },
];
/** The way to pay as main names it. */
const METHOD_OF = {
  cash: "cash",
  card: "card",
  transfer: "wire_transfer",
} as const;

/** How it is paid, as chips: one press. */
const MethodField = ({
  value,
  onChange,
  label = "Ödeme şekli",
}: {
  readonly value: PaymentMethod;
  readonly onChange: (method: PaymentMethod) => void;
  readonly label?: string;
}): ReactElement => (
  <Field label={label}>
    {({ id }) => (
      <ChipGroup<PaymentMethod>
        id={id}
        label={label}
        options={[...METHODS]}
        value={value}
        onChange={(method) => {
          if (method !== null) onChange(method);
        }}
      />
    )}
  </Field>
);

/** Says what was taken or given, its receipt one press away. */
const useReceiptToast = (): ((text: string, payment: string) => void) => {
  const { print } = useEngine();
  return (text, payment) => {
    toast.success(text, {
      action: {
        label: "Makbuzu yazdır",
        onClick: () => void print({ output: "receipt", record: payment }),
      },
    });
  };
};

/** The money over the debts it is given for, in their order. */
const spread = <Debt extends { readonly amount: number }>(
  amount: number,
  debts: readonly Debt[]
): Debt[] => {
  let left = amount;
  return debts.flatMap((debt) => {
    const part = Math.min(left, debt.amount);
    left -= part;
    return part > 0 ? [{ ...debt, amount: part }] : [];
  });
};

/** Tahsil et: the charge it is opened from closes first, then the oldest debts. */
const CollectFor = ({
  account,
  name,
  suggested,
  charges = [],
  onClose,
  onCollected,
}: {
  readonly account: string;
  readonly name: string;
  /** What is owed. */
  readonly suggested: number;
  /** What is owed for which charge; the money closes them in this order. */
  readonly charges?: readonly {
    readonly charge: string;
    readonly amount: number;
  }[];
  readonly onClose: () => void;
  readonly onCollected: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const ask = useAsked();
  const say = useReceiptToast();
  return (
    <CollectDialog
      isOpen
      onClose={onClose}
      suggested={suggested}
      title={`Tahsil et · ${name}`}
      onCollect={async ({ amount, method }) => {
        const { id } = await ask(
          {
            account,
            amount,
            method: METHOD_OF[method],
            charges: spread(amount, charges),
          },
          (input) => call<{ id: string }>("billing.collect", input)
        );
        say(`${formatMoney(amount)} tahsil edildi.`, id);
        onCollected();
      }}
      testId="collect-dialog"
    />
  );
};

/** Kapora al: money taken before the work; the next debt uses it. */
const DepositDialog = ({
  client: given = null,
  onClose,
  onTaken,
}: {
  /** Whose; asked for when it is not known. */
  readonly client?: Named | null;
  readonly onClose: () => void;
  readonly onTaken: () => void;
}): ReactElement => {
  const { call, term } = useEngine();
  const say = useReceiptToast();
  const [client, setClient] = useState(given);
  const [amount, setAmount] = useState<number | null>(null);
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [note, setNote] = useState("");
  const save = useSave(["client", "amount"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={given === null ? "Kapora al" : `Kapora al · ${given.name}`}
      submitLabel="Kaporayı al"
      isSubmitting={save.isSaving}
      isDirty={amount !== null || client !== given || note !== ""}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(async () => {
          const { id } = await call<{ id: string }>("billing.deposit.take", {
            client: client?.id,
            amount,
            method: METHOD_OF[method],
            note,
          });
          say(`${formatMoney(amount ?? 0)} kapora alındı.`, id);
        }, [
          ...unfilled("client", client?.id ?? "", "Kimden alındığını seçin."),
          ...unfilled("amount", String(amount ?? ""), "Tutarı yazın."),
        ]);
        if (isDone) onTaken();
      }}
      size="compact"
      testId="deposit-dialog"
    >
      <FormGrid>
        {given === null && (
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
        )}
        <FormGridItem span={12}>
          <MoneyField
            label="Tutar"
            isRequired
            value={amount}
            onChange={setAmount}
            error={save.fieldError("amount")}
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <MethodField value={method} onChange={setMethod} />
        </FormGridItem>
        <FormGridItem span={12}>
          <Field
            label="Ne için"
            hint="Makbuza dosya numarası ve sıradaki randevuyla yazılır."
          >
            {(props) => (
              <Input
                {...props}
                maxLength={200}
                value={note}
                onChange={(event) => setNote(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Para iade et: what of a payment is given back; the debt it had paid opens again. */
const RefundDialog = ({
  payment,
  refundable,
  first,
  onClose,
  onRefunded,
}: {
  readonly payment: string;
  readonly refundable: number;
  /** What is offered first: what paid nothing, when some of it did not. */
  readonly first: number;
  readonly onClose: () => void;
  readonly onRefunded: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const ask = useAsked();
  const say = useReceiptToast();
  const [amount, setAmount] = useState<number | null>(first);
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [reason, setReason] = useState("");
  const save = useSave(["amount", "reason"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Para iade et"
      submitLabel="İade et"
      isSubmitting={save.isSaving}
      isDirty={reason !== "" || amount !== first}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(async () => {
          const { id } = await ask(
            { payment, amount, method: METHOD_OF[method], reason },
            (input) => call<{ id: string }>("billing.refund", input)
          );
          say(`${formatMoney(amount ?? 0)} iade edildi.`, id);
        }, [
          ...unfilled("amount", String(amount ?? ""), "Tutarı yazın."),
          ...unfilled("reason", reason, "Nedenini yazın."),
        ]);
        if (isDone) onRefunded();
      }}
      size="compact"
      testId="refund-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <MoneyField
            label="Tutar"
            isRequired
            value={amount}
            onChange={setAmount}
            hint={`En çok ${formatMoney(refundable)} iade edilir.`}
            error={save.fieldError("amount")}
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <MethodField
            label="Nasıl verilecek"
            value={method}
            onChange={setMethod}
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <Field label="Neden" isRequired error={save.fieldError("reason")}>
            {(props) => (
              <Textarea
                {...props}
                rows={2}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Para geri ver, or Ödeme yap to whom the practice owes: what stands on the account as theirs. */
const PayOutDialog = ({
  account,
  name,
  owed,
  isSupplier,
  onClose,
  onDone,
}: {
  readonly account: string;
  readonly name: string;
  /** What is theirs. */
  readonly owed: number;
  readonly isSupplier: boolean;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const ask = useAsked();
  const say = useReceiptToast();
  const [amount, setAmount] = useState<number | null>(owed);
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [note, setNote] = useState("");
  const save = useSave(["amount"]);
  const title = isSupplier ? "Ödeme yap" : "Para geri ver";
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`${title} · ${name}`}
      {...(isSupplier
        ? {}
        : {
            description:
              "Para, alındığı yerden çıkar: nakit alınan kasadan, kartla ya da havaleyle alınan bankadan.",
          })}
      submitLabel={title}
      isSubmitting={save.isSaving}
      isDirty={amount !== owed || note !== ""}
      error={save.error}
      onSubmit={async () => {
        const said = formatMoney(amount ?? 0);
        const isDone = await save.run(
          async () => {
            if (isSupplier) {
              await ask(
                { account, amount, method: METHOD_OF[method], note },
                (input) => call("treasury.pay", input)
              );
              toast.success(`${said} ödendi.`);
              return;
            }
            const { payments } = await ask({ account, amount, note }, (input) =>
              call<{ payments: readonly string[] }>(
                "billing.credit.refund",
                input
              )
            );
            say(`${said} geri verildi.`, payments[0] as string);
          },
          unfilled("amount", String(amount ?? ""), "Tutarı yazın.")
        );
        if (isDone) onDone();
      }}
      size="compact"
      testId="pay-out-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <MoneyField
            label="Tutar"
            isRequired
            value={amount}
            onChange={setAmount}
            hint={`En çok ${formatMoney(owed)}.`}
            error={save.fieldError("amount")}
          />
        </FormGridItem>
        {isSupplier && (
          <FormGridItem span={12}>
            <Field label="Ödeme şekli">
              {({ id }) => (
                <ChipGroup<PaymentMethod>
                  id={id}
                  label="Ödeme şekli"
                  options={METHODS.filter(({ value }) => value !== "card")}
                  value={method}
                  onChange={(next) => {
                    if (next !== null) setMethod(next);
                  }}
                />
              )}
            </Field>
          </FormGridItem>
        )}
        <FormGridItem span={12}>
          <Field label="Açıklama">
            {(props) => (
              <Input
                {...props}
                maxLength={200}
                value={note}
                onChange={(event) => setNote(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

export {
  CollectFor,
  DepositDialog,
  METHOD_OF,
  MethodField,
  PayOutDialog,
  RefundDialog,
  useReceiptToast,
};
