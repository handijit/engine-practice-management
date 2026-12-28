import { todayIso } from "@handijitcom/app-kit";
import { WholeNumberInput, WriteFormDialog } from "@handijitcom/app-kit/react";
import {
  Checkbox,
  ChipGroup,
  DateField,
  Field,
  FormGrid,
  FormGridItem,
  formatMoney,
  Input,
  ReadOnlyValue,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import {
  MoneyField,
  RecordChoice,
  unfilled,
  useEngine,
  useLoadOf,
  useSave,
} from "../kit";
import type { Named, Row } from "../kit";

/** Paket sat: its sessions are the file's own at once; its price is asked for by a day. */
const PackageSaleDialog = ({
  client,
  onClose,
  onDone,
}: {
  readonly client: Named;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call, term } = useEngine();
  const [chosen, setChosen] = useState<Named | null>(null);
  const [price, setPrice] = useState<number | null>(null);
  const [dueOn, setDueOn] = useState("");
  const save = useSave(["package", "price", "dueOn"]);
  const load = useLoadOf(
    () =>
      chosen === null
        ? Promise.resolve(null)
        : call<Row>("services.package:get", chosen.id),
    chosen?.id ?? ""
  );
  const card = load.data;
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`${term("package")} sat · ${client.name}`}
      submitLabel={`${term("package")} sat`}
      isSubmitting={save.isSaving}
      isDirty={chosen !== null}
      error={save.error}
      reads={[load]}
      onSubmit={async () => {
        const isDone = await save.run(
          () =>
            call("plans.package.sell", {
              client: client.id,
              package: chosen?.id,
              dueOn: dueOn || null,
              ...(price === null ? {} : { price }),
            }),
          unfilled("package", chosen?.id ?? "", "Hangi paket olduğunu seçin.")
        );
        if (isDone) onDone();
      }}
      size="standard"
      testId="package-sale"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <RecordChoice
            channel="services.package"
            isPriced
            filters={{ active: true }}
            label={term("package")}
            placeholder="Ad"
            value={chosen}
            onChange={(next) => {
              setChosen(next);
              // The price agreed on was the other package's.
              setPrice(null);
            }}
            error={save.fieldError("package")}
            isRequired
          />
        </FormGridItem>
        {card !== null && (
          <>
            <FormGridItem span={6}>
              <ReadOnlyValue label="Seans" value={String(card["sessions"])} />
            </FormGridItem>
            <FormGridItem span={6}>
              <ReadOnlyValue
                label="Liste fiyatı"
                value={formatMoney(
                  Math.round((card["sale_price"] as number) / 100)
                )}
              />
            </FormGridItem>
          </>
        )}
        <FormGridItem span={6}>
          <MoneyField
            label="Satış fiyatı (KDV dahil)"
            value={price}
            onChange={setPrice}
            hint="Boş bırakılırsa liste fiyatı yazılır."
            error={save.fieldError("price")}
          />
        </FormGridItem>
        <FormGridItem span={6}>
          <Field
            label="Ödeme tarihi"
            hint="Boş bırakılırsa bugün."
            error={save.fieldError("dueOn")}
          >
            {(props) => (
              <DateField
                {...props}
                min={todayIso()}
                value={dueOn}
                onChange={(event) => setDueOn(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Hak yükle: sessions given by a report or an institution's approval, not bought. */
const GrantDialog = ({
  client,
  onClose,
  onDone,
}: {
  readonly client: Named;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call, term } = useEngine();
  const [service, setService] = useState<Named | null>(null);
  const [source, setSource] = useState<"approval" | "report">("report");
  const [amount, setAmount] = useState("");
  const [isMonthly, setMonthly] = useState(false);
  const [from, setFrom] = useState(todayIso());
  const [to, setTo] = useState("");
  const [note, setNote] = useState("");
  const save = useSave(["service", "amount", "from", "to", "note"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Hak yükle · ${client.name}`}
      submitLabel="Hakkı yükle"
      isSubmitting={save.isSaving}
      isDirty={service !== null || amount !== ""}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(
          () =>
            call("plans.entitlement.grant", {
              client: client.id,
              service: service?.id,
              source,
              amount: Number(amount),
              monthly: isMonthly,
              from,
              to: to || null,
              note,
            }),
          [
            ...unfilled("service", service?.id ?? "", "Hizmeti seçin."),
            ...unfilled("amount", amount, "Adet yazın."),
            ...unfilled("from", from, "Başlangıcı seçin."),
          ]
        );
        if (isDone) onDone();
      }}
      size="standard"
      testId="grant-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <RecordChoice
            channel="services.service"
            isPriced
            label={term("service")}
            placeholder="Ad ya da kod"
            value={service}
            onChange={setService}
            error={save.fieldError("service")}
            isRequired
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <Field label="Neye göre">
            {({ id }) => (
              <ChipGroup<"approval" | "report">
                id={id}
                label="Neye göre"
                options={[
                  { value: "report", label: "Rapor" },
                  { value: "approval", label: "Kurum onayı" },
                ]}
                value={source}
                onChange={(next) => {
                  if (next !== null) setSource(next);
                }}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={6}>
          <Field label="Adet" isRequired error={save.fieldError("amount")}>
            {(props) => (
              <WholeNumberInput
                {...props}
                value={amount}
                onChange={setAmount}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={6}>
          <Checkbox
            label="Her ay bu kadar"
            hint="Kalan, sonraki aya geçmez."
            checked={isMonthly}
            onChange={(event) => setMonthly(event.target.checked)}
          />
        </FormGridItem>
        <FormGridItem span={6}>
          <Field label="Başlangıç" isRequired error={save.fieldError("from")}>
            {(props) => (
              <DateField
                {...props}
                value={from}
                onChange={(event) => setFrom(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={6}>
          <Field label="Bitiş" error={save.fieldError("to")}>
            {(props) => (
              <DateField
                {...props}
                min={from}
                value={to}
                onChange={(event) => setTo(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={12}>
          <Field label="Rapor ya da onay no" error={save.fieldError("note")}>
            {(props) => (
              <Input
                {...props}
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

export { GrantDialog, PackageSaleDialog };
