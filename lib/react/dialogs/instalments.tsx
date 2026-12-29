import { formatDay, ProgramRefusalError, todayIso } from "@handijitcom/app-kit";
import {
  readAll,
  ReasonDialog,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import { WholeNumberInput, WriteFormDialog } from "@handijitcom/app-kit/react";
import type { PaymentMethod } from "@handijitcom/app-kit/react";
import {
  Checkbox,
  DataTable,
  DateField,
  Field,
  FormGrid,
  FormGridItem,
  formatMoney,
  StatusBadge,
  Text,
  toast,
} from "@handijitcom/ui";
import type { StatusTone } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { closed } from "../cells";
import { DetailDrawer, Facts } from "../drawer";
import {
  ListProblem,
  MoneyField,
  unfilled,
  useEngine,
  useLoadOf,
  useSave,
} from "../kit";
import type { Named, Row } from "../kit";
import { CollectFor, METHOD_OF, MethodField } from "./collect";

type Line = {
  readonly id: string;
  readonly label: string;
  readonly dueOn: string;
  readonly amount: number;
  readonly open: number;
};
/** `billing.plan.open`. */
type Plan = {
  readonly id: string;
  readonly account: string;
  readonly date: string;
  readonly note: string | null;
  readonly isCancelled: boolean;
  readonly total: number;
  readonly paid: number;
  readonly open: number;
  readonly lines: readonly Line[];
};

const lineState = ({ dueOn, open }: Line): [string, StatusTone] =>
  open === 0
    ? ["Ödendi", "success"]
    : dueOn < todayIso()
      ? ["Gecikti", "danger"]
      : ["Ödenecek", "info"];

/** Ödeme planı: its instalments, the next one to collect. */
const InstalmentDrawer = ({
  id,
  name,
  onClose,
  onChanged,
}: {
  readonly id: string;
  /** Who pays. */
  readonly name: string;
  readonly onClose: () => void;
  readonly onChanged: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [shown, setShown] = useState<"cancel" | "collect" | null>(null);
  const load = useLoad(
    () => call<Plan>("billing.plan.open", { plan: id }),
    [id]
  );
  const plan = load.data;
  const next = plan?.lines.find(({ open }) => open > 0);
  const close = (): void => setShown(null);
  const done = (): void => {
    close();
    load.reload();
    onChanged();
  };
  return (
    <>
      <DetailDrawer
        title={`Ödeme planı · ${name}`}
        load={load}
        onClose={onClose}
        primary={
          plan === null || plan.isCancelled || next === undefined
            ? undefined
            : { label: "Tahsil et", onClick: () => setShown("collect") }
        }
        acts={
          plan === null || plan.isCancelled
            ? []
            : [
                {
                  label: "Ödeme planını iptal et",
                  isDanger: true,
                  onClick: () => setShown("cancel"),
                },
              ]
        }
        testId="instalment-drawer"
      >
        {(row) => (
          <>
            <Facts
              facts={[
                { label: "Toplam", value: formatMoney(row.total) },
                {
                  label: "Kalan",
                  value: row.isCancelled
                    ? "İptal edildi"
                    : formatMoney(row.open),
                },
                { label: "Yapıldığı gün", value: formatDay(row.date) },
                row.note === null || row.note === ""
                  ? null
                  : { label: "Açıklama", value: row.note, isWide: true },
              ]}
            />
            <DataTable<Line>
              label="Taksitler"
              rows={[...row.lines]}
              getRowKey={(line) => line.id}
              columns={closed("final", [
                {
                  key: "label",
                  label: "Taksit",
                  isAlwaysVisible: true,
                  render: (line) => line.label,
                },
                {
                  key: "due",
                  label: "Ödeme tarihi",
                  render: (line) => formatDay(line.dueOn),
                },
                {
                  key: "amount",
                  label: "Tutar",
                  isMoney: true,
                  render: (line) => formatMoney(line.amount),
                },
                {
                  key: "state",
                  label: "Durum",
                  render: (line) => {
                    const [label, tone] = lineState(line);
                    return <StatusBadge tone={tone}>{label}</StatusBadge>;
                  },
                },
              ])}
            />
          </>
        )}
      </DetailDrawer>
      {plan !== null && shown === "collect" && (
        <CollectFor
          account={plan.account}
          name={name}
          suggested={next?.open ?? 0}
          onClose={close}
          onCollected={done}
        />
      )}
      {shown === "cancel" && (
        <ReasonDialog
          title="Ödeme planını iptal et"
          description={[
            "Taksitler kalkar. Yapılmış işlerin borcu bir bütün olarak geri gelir; henüz yapılmamış işler borçtan düşer.",
            ...((plan?.paid ?? 0) > 0
              ? [
                  `Ödenen ${formatMoney(plan?.paid ?? 0)} hesabında kalır ve borcunu kapatır; artanı Hesap sekmesinden geri verilir.`,
                ]
              : []),
          ].join(" ")}
          submitLabel="İptal et"
          onSubmit={async (reason) => {
            await call("billing.plan.cancel", { plan: id, reason });
            toast.success("Ödeme planı iptal edildi.");
            onChanged();
            onClose();
          }}
          onClose={close}
        />
      )}
    </>
  );
};

type ChargeRow = Row & {
  readonly what: string;
  readonly date: string;
  readonly open: number;
};
const MONTH = 30;

/** Ödeme planı yap: what is owed, or a plan's accepted items, in instalments. */
const InstalmentPlanDialog = ({
  client,
  planItems = [],
  onClose,
  onDone,
}: {
  readonly client: Named;
  /** The accepted items of a care plan: charged when the instalments are agreed. */
  readonly planItems?: readonly string[];
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [left, setLeft] = useState<readonly string[]>([]);
  const [downPayment, setDownPayment] = useState<number | null>(null);
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [count, setCount] = useState("3");
  const [firstDue, setFirstDue] = useState(() =>
    new Date(Date.parse(`${todayIso()}T00:00:00Z`) + MONTH * 86_400_000)
      .toISOString()
      .slice(0, 10)
  );
  const save = useSave(["charges", "count", "downPayment", "firstDue"]);
  const owed = useLoad(
    () =>
      planItems.length > 0
        ? Promise.resolve([])
        : readAll<ChargeRow>(call, "billing.charge:list", {
            filters: { client: [client.id], status: ["open"] },
          }),
    [client.id]
  );
  // What only an institution owes is in nobody's instalments.
  const rows = (owed.data ?? []).filter(({ open }) => open > 0);
  const charges = rows.flatMap((row) => (left.includes(row.id) ? [] : row.id));
  const terms = {
    client: client.id,
    charges,
    planItems,
    downPayment: downPayment ?? 0,
    count: Number(count),
    firstDue,
  };
  const isAsked =
    charges.length + planItems.length > 0 && terms.count > 0 && firstDue !== "";
  const preview = useLoadOf(
    () =>
      isAsked
        ? call<{
            readonly total: number;
            readonly lines: readonly Omit<Line, "id" | "open">[];
          }>("billing.plan.preview", terms).catch((cause: unknown) => {
            // Terms that cannot be are no failed read: the save says it, on its field.
            if (
              cause instanceof ProgramRefusalError &&
              cause.code === "INVALID"
            )
              return null;
            throw cause;
          })
        : Promise.resolve(null),
    JSON.stringify(terms)
  );
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Ödeme planı yap · ${client.name}`}
      submitLabel="Ödeme planını yap"
      isSubmitting={save.isSaving}
      isDirty={left.length > 0 || downPayment !== null || count !== "3"}
      error={save.error}
      reads={[owed, preview]}
      onSubmit={async () => {
        const isDone = await save.run(
          () =>
            call("billing.plan.create", {
              ...terms,
              method: terms.downPayment === 0 ? null : METHOD_OF[method],
            }),
          [
            ...(charges.length + planItems.length === 0
              ? [
                  {
                    field: "charges",
                    message: "Ödeme planına girecek borcu seçin.",
                  },
                ]
              : []),
            ...unfilled("count", count, "Taksit sayısını yazın."),
            ...unfilled("firstDue", firstDue, "İlk ödeme tarihini seçin."),
          ]
        );
        if (!isDone) return;
        toast.success("Ödeme planı yapıldı.");
        onDone();
      }}
      size="standard"
      testId="instalment-plan-dialog"
    >
      <FormGrid>
        {planItems.length === 0 && (
          <FormGridItem span={12}>
            {owed.data !== null && rows.length === 0 ? (
              <Text>Ödenmemiş ücret yok.</Text>
            ) : (
              rows.map((row) => (
                <Checkbox
                  key={row.id}
                  label={`${row.what} · ${formatDay(row.date)} · ${formatMoney(row.open)}`}
                  checked={!left.includes(row.id)}
                  onChange={(event) =>
                    setLeft(
                      event.target.checked
                        ? left.filter((each) => each !== row.id)
                        : [...left, row.id]
                    )
                  }
                />
              ))
            )}
            <ListProblem text={save.fieldError("charges")} />
          </FormGridItem>
        )}
        <FormGridItem span={6}>
          <MoneyField
            label="Peşinat"
            value={downPayment}
            onChange={setDownPayment}
            error={save.fieldError("downPayment")}
          />
        </FormGridItem>
        {terms.downPayment > 0 && (
          <FormGridItem span={6}>
            <MethodField
              label="Peşinatın ödeme şekli"
              value={method}
              onChange={setMethod}
            />
          </FormGridItem>
        )}
        <FormGridItem span={6}>
          <Field
            label="Taksit sayısı"
            isRequired
            error={save.fieldError("count")}
          >
            {(props) => (
              <WholeNumberInput {...props} value={count} onChange={setCount} />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={6}>
          <Field
            label="İlk ödeme tarihi"
            isRequired
            error={save.fieldError("firstDue")}
          >
            {(props) => (
              <DateField
                {...props}
                min={todayIso()}
                value={firstDue}
                onChange={(event) => setFirstDue(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
        {preview.data !== null && (
          <FormGridItem span={12}>
            <DataTable<Omit<Line, "id" | "open">>
              label="Taksitler"
              rows={[...preview.data.lines]}
              getRowKey={(line) => line.label}
              columns={closed("computed", [
                {
                  key: "label",
                  label: "Taksit",
                  isAlwaysVisible: true,
                  render: (line) => line.label,
                },
                {
                  key: "due",
                  label: "Ödeme tarihi",
                  render: (line) => formatDay(line.dueOn),
                },
                {
                  key: "amount",
                  label: "Tutar",
                  isMoney: true,
                  render: (line) => formatMoney(line.amount),
                },
              ])}
            />
          </FormGridItem>
        )}
      </FormGrid>
    </WriteFormDialog>
  );
};

export { InstalmentDrawer, InstalmentPlanDialog };
