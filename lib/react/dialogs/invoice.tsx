import { formatDay } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
import { useNavigation, WriteFormDialog } from "@handijitcom/app-kit/react";
import {
  Checkbox,
  Field,
  FormGrid,
  FormGridItem,
  formatMoney,
  Select,
  Text,
  Textarea,
  toast,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { unfilled, useEngine, useSave } from "../kit";
import type { Named } from "../kit";
import type { Route } from "../routes";

type Waiting = {
  readonly charge: string;
  readonly on: string;
  readonly what: string;
  readonly amount: number;
};

const toggled = (
  list: readonly string[],
  id: string,
  isIn: boolean
): readonly string[] =>
  isIn ? [...list, id] : list.filter((each) => each !== id);

/** Fatura hazırla: which charges of whose go on the draft; the draft opens on its page. */
const InvoiceDraftDialog = ({
  accounts,
  charges: given,
  onClose,
}: {
  /** Who may be invoiced: the one who pays, and the institution that pays a part. */
  readonly accounts: readonly Named[];
  readonly charges: readonly string[];
  readonly onClose: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const [account, setAccount] = useState(accounts[0]?.id ?? "");
  const [chosen, setChosen] = useState(given);
  const save = useSave(["account", "charges"]);
  const waiting = useLoad(
    () => call<readonly Waiting[]>("billing.invoice.waiting", { account }),
    [account]
  );
  const rows = waiting.data ?? [];
  const picked = rows.filter(({ charge }) => chosen.includes(charge));
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Fatura hazırla"
      description={
        picked.length === 0
          ? "Faturaya girecek ücretleri seçin."
          : `${String(picked.length)} ücret, toplam ${formatMoney(picked.reduce((sum, { amount }) => sum + amount, 0))}.`
      }
      submitLabel="Taslağı hazırla"
      isSubmitting={save.isSaving}
      isDirty={chosen !== given}
      error={save.error}
      onSubmit={async () => {
        await save.run(async () => {
          const { id } = await call<{ id: string }>("billing.invoice.draft", {
            account,
            charges: picked.map(({ charge }) => charge),
          });
          navigation.navigate({ view: "invoice", id });
        }, [
          ...(picked.length === 0
            ? [{ field: "charges", message: "Faturaya girecek ücreti seçin." }]
            : []),
        ]);
      }}
      size="standard"
      testId="invoice-draft-dialog"
    >
      <FormGrid>
        {accounts.length > 1 && (
          <FormGridItem span={6}>
            <Field label="Kime" error={save.fieldError("account")}>
              {(props) => (
                <Select<string>
                  {...props}
                  label="Kime"
                  options={accounts.map(({ id, name }) => ({
                    value: id,
                    label: name,
                  }))}
                  value={account}
                  onChange={setAccount}
                />
              )}
            </Field>
          </FormGridItem>
        )}
        <FormGridItem span={12}>
          {waiting.data !== null && rows.length === 0 ? (
            <Text>Faturası kesilmemiş ücret yok.</Text>
          ) : (
            rows.map((row) => (
              <Checkbox
                key={row.charge}
                label={`${row.what} · ${formatDay(row.on)} · ${formatMoney(row.amount)}`}
                checked={chosen.includes(row.charge)}
                onChange={(event) =>
                  setChosen(toggled(chosen, row.charge, event.target.checked))
                }
              />
            ))
          )}
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Faturayı iade et: whole, or some of its lines; it is a paper of its own. */
const InvoiceReturnDialog = ({
  invoice,
  onClose,
  onDone,
}: {
  readonly invoice: string;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [left, setLeft] = useState<readonly string[]>([]);
  const [reason, setReason] = useState("");
  const save = useSave(["charges", "reason"]);
  const open = useLoad(
    () =>
      call<{ readonly returnable: readonly Omit<Waiting, "on">[] }>(
        "billing.invoice.open",
        { invoice }
      ),
    [invoice]
  );
  const rows = open.data?.returnable ?? [];
  const back = rows.filter(({ charge }) => !left.includes(charge));
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Faturayı iade et"
      description="İade faturası kesilir ve iade edilen ücretlerin borcu kalkar."
      submitLabel="İade faturasını kes"
      isSubmitting={save.isSaving}
      isDirty={reason !== "" || left.length > 0}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(
          () =>
            call("billing.invoice.return", {
              invoice,
              charges:
                left.length === 0 ? null : back.map(({ charge }) => charge),
              reason,
            }),
          [
            ...(back.length === 0
              ? [{ field: "charges", message: "İade edilecek satırı seçin." }]
              : []),
            ...unfilled("reason", reason, "Nedenini yazın."),
          ]
        );
        if (!isDone) return;
        toast.success("İade faturası kesildi.");
        onDone();
      }}
      size="standard"
      testId="invoice-return-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          {rows.map((row) => (
            <Checkbox
              key={row.charge}
              label={`${row.what} · ${formatMoney(row.amount)}`}
              checked={!left.includes(row.charge)}
              onChange={(event) =>
                setLeft(toggled(left, row.charge, !event.target.checked))
              }
            />
          ))}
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

export { InvoiceDraftDialog, InvoiceReturnDialog };
