import { discountName, formatDay, todayIso } from "@handijitcom/app-kit";
import type { Discount } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
import {
  DiscountField,
  useNavigation,
  WholeNumberInput,
  WriteFormDialog,
} from "@handijitcom/app-kit/react";
import { EXTERNAL_KINDS } from "@handijitcom/engine-practice-management";
import {
  Checkbox,
  ChipGroup,
  DateField,
  Field,
  FormGrid,
  FormGridItem,
  formatMoney,
  Input,
  toast,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { DetailDrawer, Facts } from "../drawer";
import type { DrawerAct } from "../drawer";
import {
  MoneyField,
  RecordChoice,
  unfilled,
  useEngine,
  useOpen,
  useLoadOf,
  useSave,
} from "../kit";
import type { Named, Row } from "../kit";
import type { Route } from "../routes";
import { CancelDialog } from "./cancel";
import { CollectFor } from "./collect";
import { DiscountDialog, HINT as DISCOUNT_HINT } from "./discount";
import { InstalmentDrawer } from "./instalments";
import { InvoiceDraftDialog } from "./invoice";

type Debt = {
  readonly account: string;
  readonly isInstitution: boolean;
  readonly amount: number;
  readonly open: number;
  readonly dueOn: string | null;
};
/** `billing.charge.open`. */
type Charge = {
  readonly id: string;
  /** Null: whoever has no file, whose sale is paid already. */
  readonly client: string | null;
  readonly clientName: string;
  readonly what: string;
  readonly on: string;
  readonly quantity: number;
  readonly unitPrice: number;
  readonly discount: number;
  readonly discountSaid: Discount | null;
  readonly total: number;
  readonly institution: string | null;
  readonly institutionName: string | null;
  readonly institutionShare: number;
  readonly clientShare: number;
  readonly isCancelled: boolean;
  /** How much of a product it sold ("2 adet"); null when nothing can come back to the stock. */
  readonly sold: string | null;
  readonly externalNo: string;
  readonly paper: "esmm" | "invoice";
  readonly plan: string | null;
  readonly staffName: string | null;
  readonly debts: readonly Debt[];
  readonly invoices: readonly {
    readonly id: string;
    readonly number: string | null;
    readonly account: string;
  }[];
};
type DialogProps = {
  readonly onClose: () => void;
  readonly onDone: () => void;
};

/** Ücret yaz: a thing sold, or work charged, that no other screen writes. */
const ChargeAddDialog = ({
  client: given = null,
  onClose,
  onDone,
}: DialogProps & { readonly client?: Named | null }): ReactElement => {
  const { call, profile, term } = useEngine();
  const hasProducts = profile.isModuleOn("stock");
  const [kind, setKind] = useState<"product" | "service">("service");
  const [client, setClient] = useState(given);
  const [what, setWhat] = useState<Named | null>(null);
  const [quantity, setQuantity] = useState("1");
  const [price, setPrice] = useState<number | null>(null);
  const [on, setOn] = useState(todayIso());
  /** A price typed for one thing is not another's. */
  const choose = (chosen: Named | null): void => {
    setWhat(chosen);
    setPrice(null);
  };
  const channel = kind === "service" ? "services.service" : "catalog.product";
  const listed = useLoadOf(
    () =>
      what === null
        ? Promise.resolve(null)
        : call<Row>(`${channel}:get`, what.id),
    `${channel}|${what?.id ?? ""}`
  ).data?.["sale_price"];
  const save = useSave(["client", "product", "quantity", "price", "on"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={given === null ? "Ücret yaz" : `Ücret yaz · ${given.name}`}
      submitLabel="Ücreti yaz"
      isSubmitting={save.isSaving}
      isDirty={what !== null || client !== given}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(
          () =>
            call("billing.charge.add", {
              client: client?.id,
              product: what?.id,
              quantity: Number(quantity),
              on,
              ...(price === null ? {} : { price }),
            }),
          [
            ...unfilled("client", client?.id ?? "", "Kime yazılacağını seçin."),
            ...unfilled("product", what?.id ?? "", "Ne için olduğunu seçin."),
            ...unfilled("quantity", quantity, "Adedi yazın."),
          ]
        );
        if (!isDone) return;
        toast.success("Ücret yazıldı.");
        onDone();
      }}
      size="standard"
      testId="charge-add-dialog"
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
        {hasProducts && (
          <FormGridItem span={12}>
            <Field label="Ne için">
              {({ id }) => (
                <ChipGroup<"product" | "service">
                  id={id}
                  label="Ne için"
                  options={[
                    { value: "service", label: term("service") },
                    { value: "product", label: term("product") },
                  ]}
                  value={kind}
                  onChange={(chosen) => {
                    if (chosen === null) return;
                    setKind(chosen);
                    choose(null);
                  }}
                />
              )}
            </Field>
          </FormGridItem>
        )}
        <FormGridItem span={12}>
          <RecordChoice
            key={kind}
            channel={channel}
            isPriced
            filters={{ active: true }}
            label={term(kind)}
            placeholder="Ad ya da kod"
            value={what}
            onChange={choose}
            error={save.fieldError("product")}
            isRequired
          />
        </FormGridItem>
        <FormGridItem span={6}>
          <Field label="Adet" isRequired error={save.fieldError("quantity")}>
            {(props) => (
              <WholeNumberInput
                {...props}
                value={quantity}
                onChange={setQuantity}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={6}>
          <MoneyField
            label="Birim fiyat (KDV dahil)"
            value={price}
            onChange={setPrice}
            hint={
              what === null
                ? "Boş bırakılırsa liste fiyatı yazılır."
                : typeof listed === "number"
                  ? `Boş bırakılırsa liste fiyatı yazılır: ${formatMoney(Math.round(listed / 100))}.`
                  : "Kartında fiyat yok; buraya yazın."
            }
            error={save.fieldError("price")}
          />
        </FormGridItem>
        <FormGridItem span={6}>
          <Field label="Tarih" isRequired error={save.fieldError("on")}>
            {(props) => (
              <DateField
                {...props}
                max={todayIso()}
                value={on}
                onChange={(event) => setOn(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Fiyatı değiştir: the price and the discount of one charge. */
const PriceDialog = ({
  charge,
  onClose,
  onDone,
}: DialogProps & { readonly charge: Charge }): ReactElement => {
  const { call } = useEngine();
  const [price, setPrice] = useState<number | null>(charge.unitPrice);
  const [discount, setDiscount] = useState(charge.discountSaid);
  const save = useSave(["price", "discount"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Fiyatı değiştir"
      submitLabel="Kaydet"
      isSubmitting={save.isSaving}
      isDirty={
        price !== charge.unitPrice ||
        JSON.stringify(discount) !== JSON.stringify(charge.discountSaid)
      }
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(
          () =>
            call("billing.charge.change", {
              charge: charge.id,
              price,
              discount,
            }),
          unfilled("price", String(price ?? ""), "Fiyatı yazın.")
        );
        if (isDone) onDone();
      }}
      size="compact"
      testId="charge-price-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <MoneyField
            label="Birim fiyat (KDV dahil)"
            isRequired
            value={price}
            onChange={setPrice}
            error={save.fieldError("price")}
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <Field
            label="İskonto"
            hint={DISCOUNT_HINT}
            error={save.fieldError("discount")}
          >
            {(props) => (
              <DiscountField
                {...props}
                value={discount}
                onChange={setDiscount}
              />
            )}
          </Field>
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Ödeme tarihini değiştir. */
const DueDialog = ({
  charge,
  dueOn,
  onClose,
  onDone,
}: DialogProps & {
  readonly charge: string;
  readonly dueOn: string | null;
}): ReactElement => {
  const { call } = useEngine();
  const [day, setDay] = useState(dueOn ?? "");
  const save = useSave(["dueOn"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Ödeme tarihini değiştir"
      submitLabel="Kaydet"
      isSubmitting={save.isSaving}
      isDirty={day !== (dueOn ?? "")}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(() =>
          call("billing.charge.setDue", {
            charge,
            dueOn: day === "" ? null : day,
          })
        );
        if (isDone) onDone();
      }}
      size="compact"
      testId="charge-due-dialog"
    >
      <Field
        label="Ödeme tarihi"
        hint="Boş bırakılırsa gecikmiş sayılmaz."
        error={save.fieldError("dueOn")}
      >
        {(props) => (
          <DateField
            {...props}
            value={day}
            onChange={(event) => setDay(event.target.value)}
          />
        )}
      </Field>
    </WriteFormDialog>
  );
};

type ExternalKind = (typeof EXTERNAL_KINDS)[number]["value"];

/** Belge no yaz: the paper written outside the program for these charges. */
const ExternalDocDialog = ({
  charges,
  onClose,
  onDone,
}: DialogProps & { readonly charges: readonly string[] }): ReactElement => {
  const { call } = useEngine();
  const [kind, setKind] = useState<ExternalKind>("esmm");
  const [no, setNo] = useState("");
  const [date, setDate] = useState(todayIso());
  const save = useSave(["no", "date"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Belge no yaz"
      description="Belgeyi program kesmez; başka yerde kestiğiniz belgenin numarasını yazın."
      submitLabel="Kaydet"
      isSubmitting={save.isSaving}
      isDirty={no !== ""}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(
          () => call("billing.externalDoc.set", { charges, kind, no, date }),
          unfilled("no", no, "Belge numarasını yazın.")
        );
        if (!isDone) return;
        toast.success("Belge no yazıldı.");
        onDone();
      }}
      size="compact"
      testId="external-doc-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <Field label="Belge">
            {({ id }) => (
              <ChipGroup<ExternalKind>
                id={id}
                label="Belge"
                options={[...EXTERNAL_KINDS]}
                value={kind}
                onChange={(chosen) => {
                  if (chosen !== null) setKind(chosen);
                }}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={12}>
          <Field label="Belge no" isRequired error={save.fieldError("no")}>
            {(props) => (
              <Input
                {...props}
                value={no}
                onChange={(event) => setNo(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={12}>
          <Field label="Tarih" isRequired error={save.fieldError("date")}>
            {(props) => (
              <DateField
                {...props}
                max={todayIso()}
                value={date}
                onChange={(event) => setDate(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Ücreti iptal et: what was sold comes back to the shelf, unless it did not come back. */
const ChargeCancelDialog = ({
  charge: { id, sold },
  onClose,
  onDone,
}: DialogProps & { readonly charge: Charge }): ReactElement => {
  const { call } = useEngine();
  const [isReturned, setReturned] = useState(sold !== null);
  return (
    <CancelDialog
      title="Ücreti iptal et"
      description="Borç kalkar."
      onCancel={async (said) => {
        await call("billing.charge.cancel", {
          charge: id,
          isReturned,
          ...said,
        });
        toast.success(
          isReturned
            ? "Ücret iptal edildi; ürün stoğa döndü."
            : "Ücret iptal edildi."
        );
        onDone();
      }}
      onClose={onClose}
    >
      {sold !== null && (
        <FormGridItem span={12}>
          <Checkbox
            label={`${sold} stoğa dönsün`}
            checked={isReturned}
            onChange={(event) => setReturned(event.target.checked)}
          />
        </FormGridItem>
      )}
    </CancelDialog>
  );
};

type Shown =
  | {
      readonly kind:
        "cancel" | "discount" | "due" | "invoice" | "paper" | "plan" | "price";
    }
  | { readonly kind: "collect"; readonly debt: Debt };

/** Ücret: who owes what of it, its paper, and what may still be done with it. */
const ChargeDrawer = ({
  id,
  onClose,
  onChanged,
}: {
  readonly id: string;
  readonly onClose: () => void;
  readonly onChanged: () => void;
}): ReactElement => {
  const { call, term } = useEngine();
  const navigation = useNavigation<Route>();
  const open = useOpen();
  const [shown, setShown] = useState<Shown | null>(null);
  const load = useLoad(
    () => call<Charge>("billing.charge.open", { charge: id }),
    [id]
  );
  const charge = load.data;
  const close = (): void => setShown(null);
  const done = (): void => {
    close();
    load.reload();
    onChanged();
  };
  const own = charge?.debts.find((debt) => !debt.isInstitution);
  const theirs = charge?.debts.find((debt) => debt.isInstitution);
  const collect = (label: string, debt: Debt | undefined): DrawerAct[] =>
    debt === undefined || debt.open === 0
      ? []
      : [{ label, onClick: () => setShown({ kind: "collect", debt }) }];
  const acts: readonly DrawerAct[] =
    charge === null || charge.isCancelled
      ? []
      : [
          ...collect("Tahsil et", own),
          ...collect("Kurumdan tahsil et", theirs),
          ...(charge.plan === null
            ? []
            : [
                {
                  label: "Taksitleri aç",
                  isWrite: false,
                  onClick: () => setShown({ kind: "plan" }),
                },
              ]),
          ...(charge.externalNo !== "" || charge.invoices.length > 0
            ? []
            : charge.paper === "invoice"
              ? [
                  {
                    label: "Fatura hazırla",
                    onClick: () => setShown({ kind: "invoice" }),
                  },
                ]
              : [
                  {
                    label: "Belge no yaz",
                    onClick: () => setShown({ kind: "paper" }),
                  },
                ]),
          ...(charge.client === null ||
          charge.plan !== null ||
          charge.invoices.length > 0
            ? []
            : [
                {
                  label: "Fiyatı değiştir",
                  onClick: () => setShown({ kind: "price" }),
                },
                {
                  label: "İskonto uygula",
                  onClick: () => setShown({ kind: "discount" }),
                },
              ]),
          ...(own === undefined || own.open === 0
            ? []
            : [
                {
                  label: "Ödeme tarihini değiştir",
                  onClick: () => setShown({ kind: "due" }),
                },
              ]),
          ...(charge.plan !== null || charge.invoices.length > 0
            ? []
            : [
                {
                  label: "Ücreti iptal et",
                  isDanger: true,
                  onClick: () => setShown({ kind: "cancel" }),
                },
              ]),
        ];
  // The first of them is the next step; giving a charge up never is.
  const primary = acts[0]?.isDanger === true ? undefined : acts[0];
  return (
    <>
      <DetailDrawer
        title={charge?.what ?? term("charge")}
        load={load}
        onClose={onClose}
        primary={primary}
        acts={primary === undefined ? acts : acts.slice(1)}
        testId="charge-drawer"
      >
        {(row) => (
          <Facts
            facts={[
              {
                label: term("client"),
                value: row.clientName,
                onOpen:
                  row.client === null ? undefined : open("client", row.client),
              },
              { label: "Tarih", value: formatDay(row.on) },
              row.staffName === null
                ? null
                : { label: term("staff"), value: row.staffName },
              { label: "Adet", value: String(row.quantity) },
              { label: "Tutar", value: formatMoney(row.total) },
              row.discount === 0
                ? null
                : {
                    label: discountName(row.discountSaid),
                    value: formatMoney(row.discount),
                  },
              row.institution === null
                ? null
                : {
                    label: term("institution"),
                    value: row.institutionName as string,
                    onOpen: open("institution", row.institution),
                  },
              row.institution === null
                ? null
                : {
                    label: "Kurum payı",
                    value: formatMoney(row.institutionShare),
                  },
              row.institution === null
                ? null
                : { label: "Ödeyecek", value: formatMoney(row.clientShare) },
              {
                label: "Kalan",
                value: row.isCancelled
                  ? "İptal edildi"
                  : row.plan !== null
                    ? "Taksitle ödeniyor"
                    : own === undefined || own.open === 0
                      ? "Ödendi"
                      : formatMoney(own.open),
              },
              own === undefined || own.open === 0 || own.dueOn === null
                ? null
                : { label: "Ödeme tarihi", value: formatDay(own.dueOn) },
              theirs === undefined || theirs.open === 0
                ? null
                : { label: "Kurumdan kalan", value: formatMoney(theirs.open) },
              ...row.invoices.map((paper) => ({
                label: "Fatura",
                value: paper.number ?? "Taslak",
                onOpen: () =>
                  navigation.navigate({ view: "invoice", id: paper.id }),
              })),
              row.externalNo === ""
                ? null
                : { label: "Belge no", value: row.externalNo },
              // Why its price and its cancellation are not among the acts.
              row.isCancelled ||
              (row.plan === null && row.invoices.length === 0)
                ? null
                : {
                    label: "Değiştirmek için",
                    value:
                      row.invoices.length > 0
                        ? "Önce faturasını iptal edin; sonra fiyatı değişir ya da ücret iptal edilir."
                        : "Önce ödeme planını iptal edin; sonra fiyatı değişir ya da ücret iptal edilir.",
                    isWide: true,
                  },
            ]}
          />
        )}
      </DetailDrawer>
      {shown === null || charge === null ? null : shown.kind === "collect" ? (
        <CollectFor
          account={shown.debt.account}
          name={
            shown.debt.isInstitution
              ? (charge.institutionName as string)
              : charge.clientName
          }
          suggested={shown.debt.open}
          charges={[{ charge: id, amount: shown.debt.open }]}
          onClose={close}
          onCollected={done}
        />
      ) : shown.kind === "plan" ? (
        <InstalmentDrawer
          id={charge.plan as string}
          name={charge.clientName}
          onClose={close}
          onChanged={done}
        />
      ) : shown.kind === "invoice" ? (
        <InvoiceDraftDialog
          accounts={charge.debts.map(({ account, isInstitution }) => ({
            id: account,
            name: isInstitution
              ? (charge.institutionName ?? "Kurum")
              : charge.clientName,
          }))}
          charges={[id]}
          onClose={close}
        />
      ) : shown.kind === "paper" ? (
        <ExternalDocDialog charges={[id]} onClose={close} onDone={done} />
      ) : shown.kind === "price" ? (
        <PriceDialog charge={charge} onClose={close} onDone={done} />
      ) : shown.kind === "discount" ? (
        <DiscountDialog
          title={charge.what}
          total={charge.total + charge.discount}
          value={charge.discountSaid}
          onClose={close}
          onSave={async (discount) => {
            await call("billing.discount.set", { charges: [id], discount });
            done();
          }}
        />
      ) : shown.kind === "due" ? (
        <DueDialog
          charge={id}
          dueOn={own?.dueOn ?? null}
          onClose={close}
          onDone={done}
        />
      ) : (
        <ChargeCancelDialog charge={charge} onClose={close} onDone={done} />
      )}
    </>
  );
};

export { ChargeAddDialog, ChargeDrawer, ExternalDocDialog };
