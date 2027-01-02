import { formatDay, todayIso } from "@handijitcom/app-kit";
import {
  RecordListSettings,
  useLoad,
  useNumberSettings,
  useSettingsForm,
} from "@handijitcom/app-kit/program-react";
import { RulesPanel, useNavigation } from "@handijitcom/app-kit/react";
import type { RecordAction } from "@handijitcom/app-kit/react";
import { COMMERCIAL_DOCUMENT_TEXTS } from "@handijitcom/domain-commercial-document";
import { invoiceColumns } from "@handijitcom/domain-commercial-document/react";
import type { SalesInvoiceRow } from "@handijitcom/domain-commercial-document/react";
import type { ExpenseDialogProps } from "@handijitcom/domain-treasury/react";
import {
  ExpenseDialog,
  ReverseMovementDialog,
  TransferDialog,
} from "@handijitcom/domain-treasury/react";
import type { ReverseMovementDialogProps } from "@handijitcom/domain-treasury/react";
import { TREASURY_TEXTS } from "@handijitcom/domain-treasury";
import {
  INSTALMENT_STATUSES,
  PAY_METHOD_OPTIONS,
  PAYMENT_KINDS,
  PAYMENT_STATUSES,
} from "@handijitcom/engine-practice-management";
import { ChipGroup, Field, formatMoney, toast } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { closed } from "../cells";
import {
  choice,
  day,
  inUse,
  money,
  owed,
  name,
  phone,
  state,
  text,
  textOf,
  useRefColumn,
  words,
} from "../columns";
import { ChargeAddDialog, ChargeDrawer } from "../dialogs/charge";
import { DepositDialog } from "../dialogs/collect";
import { discountColumn } from "../dialogs/discount";
import { InstalmentDrawer } from "../dialogs/instalments";
import { PaymentDrawer } from "../dialogs/payment";
import { act, useEngine } from "../kit";
import type { Page, Row } from "../kit";
import { ListScreen, listTab } from "../list";
import type { BillingTab, Route } from "../routes";

type Account = {
  readonly id: string;
  readonly name: string;
  readonly kind: string;
  readonly balance: number;
};
/** A movement of the till, the POS or the bank (`treasury.movements`). */
type MovementRow = Omit<ReverseMovementDialogProps["movement"], "undo"> & {
  readonly undo: ReverseMovementDialogProps["movement"]["undo"] | null;
  readonly number: string | null;
  readonly party: string | null;
  readonly description: string | null;
  readonly isCollection: boolean;
  readonly isReversal: boolean;
  readonly isTakenBack: boolean;
};
type Shown =
  | { readonly kind: "add" }
  | { readonly kind: "charge"; readonly id: string }
  | { readonly kind: "deposit" }
  | { readonly kind: "expense" }
  | { readonly kind: "instalments"; readonly id: string; readonly name: string }
  | { readonly kind: "movement"; readonly row: MovementRow }
  | { readonly kind: "payment"; readonly id: string }
  | { readonly kind: "transfer" };

const PAPERS = [
  { value: "invoice", label: "Fatura" },
  { value: "esmm", label: "Serbest meslek makbuzu" },
] as const;
type Paper = (typeof PAPERS)[number]["value"];

/** Tahsilat ve kasa › Kurallar. */
const BillingRules = (): ReactElement => {
  const paper = useSettingsForm<{ readonly paper: Paper }>({
    keys: ["billing.paper"],
    read: (values) => ({
      paper: values["billing.paper"] === "esmm" ? "esmm" : "invoice",
    }),
    write: ({ paper: chosen }) => ({ "billing.paper": chosen }),
  });
  const due = useNumberSettings([
    {
      key: "billing.dueDays",
      label: "Ödeme vadesi (gün)",
      hint: "0 yazarsanız ücret aynı gün ödenir; sonraki gün gecikmiş sayılır.",
      min: 0,
      max: 365,
      refusal: "0 ile 365 arasında bir gün sayısı yazın.",
    },
  ]);
  return (
    <RulesPanel
      sections={[
        {
          id: "paper",
          label: "Kesilen belge",
          description:
            "Serbest meslek makbuzunu program kesmez; e-SMM'yi kestiğiniz yerdeki numarasını ücretin üzerine yazarsınız.",
          content: (
            <Field label="Ödenen ücret için">
              {({ id }) => (
                <ChipGroup<Paper>
                  id={id}
                  label="Ödenen ücret için"
                  options={[...PAPERS]}
                  value={paper.form?.paper ?? "invoice"}
                  onChange={(chosen) => {
                    if (chosen !== null) paper.setForm({ paper: chosen });
                  }}
                />
              )}
            </Field>
          ),
          onSave: paper.save,
          isDirty: paper.isDirty,
          isSaving: paper.isSaving,
        },
        { id: "due", label: "Ödeme vadesi", ...due },
      ]}
    />
  );
};

/** Masraf yaz: from the till or the bank, of one of the practice's kinds. */
const Expense = ({
  onClose,
  onSaved,
}: Pick<ExpenseDialogProps, "onClose" | "onSaved">): ReactElement | null => {
  const { call } = useEngine();
  const kinds = useLoad(
    () =>
      call<Page<Row & { readonly name: string }>>("billing.expense-kind:list", {
        filters: { active: true },
        limit: 200,
      }),
    []
  );
  return kinds.data === null ? null : (
    <ExpenseDialog
      accounts={[
        { id: "cash", name: "Kasa" },
        { id: "wire_transfer", name: "Banka" },
      ]}
      categories={kinds.data.rows.map((row) => ({
        id: row.id,
        name: row.name,
      }))}
      today={todayIso()}
      port={{
        save: ({ accept, accountId, amount, categoryId, date, description }) =>
          call("treasury.expense", {
            method: accountId,
            amount,
            kind: categoryId,
            on: date,
            description: description ?? "",
            accept,
          }),
      }}
      onClose={onClose}
      onSaved={onSaved}
    />
  );
};

/** Kasa ile banka arası aktar. */
const Transfer = ({
  onClose,
  onDone,
}: {
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call } = useEngine();
  return (
    <TransferDialog
      isOpen
      onClose={onClose}
      today={todayIso()}
      accounts={
        [
          { id: "cash", name: "Kasa", currency: "TRY" },
          { id: "wire_transfer", name: "Banka", currency: "TRY" },
        ] as never
      }
      port={{
        transfer: async ({
          accept,
          amount,
          date,
          description,
          fromAccountId,
        }) => {
          await call("treasury.transfer", {
            from: fromAccountId,
            amount,
            on: date,
            note: description ?? "",
            accept,
          });
          onDone();
        },
      }}
    />
  );
};

/** Tahsilat ve kasa: what is owed, what was taken, the papers, the till and its rules. */
const BillingPage = ({
  tab = "unpaid",
}: {
  readonly tab?: BillingTab;
}): ReactElement => {
  const { call, term } = useEngine();
  const navigation = useNavigation<Route>();
  const refColumn = useRefColumn();
  const [shown, setShown] = useState<Shown | null>(null);
  const [revision, setRevision] = useState(0);
  const close = (): void => setShown(null);
  const changed = (): void => setRevision((round) => round + 1);
  const done = (): void => {
    close();
    changed();
  };
  const accounts = useLoad(
    () => call<readonly Account[]>("treasury.accounts"),
    [revision]
  );
  const openAccount = (account: string): void =>
    void act(async () => {
      const { page } = await call<{ page: Route | null }>(
        "party.account.holder",
        { account }
      );
      if (page !== null) navigation.navigate(page);
    });
  const held =
    accounts.data === null
      ? null
      : accounts.data
          .map((each) => `${each.name} ${formatMoney(each.balance)}`)
          .join(" · ");
  const more = (
    label: string,
    onSelect: () => void,
    isWrite = false
  ): RecordAction => ({ id: label, label, isWrite, onSelect });
  return (
    <>
      <ListScreen
        title="Tahsilat ve kasa"
        activeId={tab}
        routeOf={(id) => ({ view: "billing", tab: id as BillingTab })}
        revision={revision}
        testId="billing"
        {...(tab === "cash" && held !== null ? { note: held } : {})}
        moreActions={
          tab === "cash"
            ? [
                more("Masraf yaz", () => setShown({ kind: "expense" }), true),
                more(
                  "Kasa ile banka arası aktar",
                  () => setShown({ kind: "transfer" }),
                  true
                ),
                more("Geçmiş gün sonları", () =>
                  navigation.navigate({ view: "day-ends" })
                ),
              ]
            : tab === "rules" || tab === "expense-kinds"
              ? []
              : [
                  more("Kapora al", () => setShown({ kind: "deposit" }), true),
                  more("Kurum dökümü", () =>
                    navigation.navigate({ view: "institution-statement" })
                  ),
                ]
        }
        tabs={[
          listTab({
            id: "unpaid",
            label: "Ödenmemiş",
            source: "billing.charge",
            filters: { status: ["open"] },
            noun: "ücret",
            empty: "Ödenmemiş ücret yok.",
            placeholder: "Ad ya da telefon",
            add: {
              label: "Ücret yaz",
              isNew: true,
              onClick: () => setShown({ kind: "add" }),
            },
            columns: [
              {
                ...refColumn("client", term("client"), "client"),
                isAlwaysVisible: true,
              },
              { ...words("what", "Ne için"), isAlwaysVisible: true },
              discountColumn(
                async ({ id }, discount) => {
                  await call("billing.discount.set", {
                    charges: [id],
                    discount,
                  });
                  changed();
                },
                () => true
              ),
              money("total", "Tutar"),
              money("paid", "Ödenen"),
              owed,
              refColumn("institution", term("institution"), "institution"),
              day("date", "Tarih"),
              refColumn("staff", term("staff"), "employee"),
              text("external_no", "Belge no"),
            ],
            onOpen: ({ id }) => setShown({ kind: "charge", id }),
          }),
          listTab({
            id: "instalments",
            label: "Taksitler",
            source: "billing.instalment",
            filters: { status: ["late", "open"] },
            noun: "taksit",
            empty: "Bekleyen taksit yok.",
            placeholder: "Ödeyenin adı",
            columns: [
              name("Ödeyen", "payer"),
              words("line", "Taksit"),
              money("amount", "Tutar"),
              money("paid", "Ödenen"),
              money("open", "Kalan"),
              state("instalment_status", INSTALMENT_STATUSES, {
                late: "danger",
                open: "info",
                paid: "success",
              }),
              day("due_on", "Ödeme tarihi"),
              phone(),
            ],
            onOpen: (row) =>
              setShown({
                kind: "instalments",
                id: String(row["plan"]),
                name: textOf(row, "payer") ?? "",
              }),
          }),
          listTab({
            id: "payments",
            label: "Tahsilatlar",
            source: "billing.payment",
            noun: "tahsilat",
            empty: "Henüz tahsilat yok.",
            placeholder: "Ödeyenin adı ya da makbuz no",
            columns: [
              name("Ödeyen", "payer"),
              money("amount", "Tutar"),
              choice("kind", "Tür", PAYMENT_KINDS),
              choice("method", "Ödeme şekli", PAY_METHOD_OPTIONS),
              state("payment_status", PAYMENT_STATUSES, {
                live: "success",
                taken_back: "neutral",
              }),
              day("date", "Tarih"),
              text("number", "No"),
            ],
            onOpen: ({ id }) => setShown({ kind: "payment", id }),
          }),
          listTab<SalesInvoiceRow>({
            id: "invoices",
            label: term("invoice.plural"),
            source: "billing.invoice",
            noun: "fatura",
            empty: "Henüz fatura yok. Ücreti açıp “Fatura hazırla”ya basın.",
            placeholder: "Fatura no ya da ad",
            columns: closed(
              "final",
              invoiceColumns<SalesInvoiceRow>({
                onOpenParty: openAccount,
                texts: {
                  ...COMMERCIAL_DOCUMENT_TEXTS,
                  fields: {
                    ...COMMERCIAL_DOCUMENT_TEXTS.fields,
                    party_name: "Alıcı",
                  },
                },
              })
            ),
            onOpen: ({ id }) => navigation.navigate({ view: "invoice", id }),
          }),
          listTab<MovementRow>({
            id: "cash",
            label: "Kasa",
            isCounted: false,
            cells: "log",
            source: { channel: "treasury.movements" },
            hasSearch: false,
            noun: "hareket",
            empty: "Henüz kasa hareketi yok.",
            placeholder: "",
            add: {
              label: "Gün sonu yap",
              onClick: () => navigation.navigate({ view: "day-end" }),
            },
            columns: [
              {
                key: "date",
                label: "Tarih",
                render: (row) => formatDay(row.date),
              },
              {
                key: "kind",
                label: "Hareket",
                isAlwaysVisible: true,
                render: (row) => {
                  const kind = TREASURY_TEXTS.movementKinds[row.kind];
                  return row.isReversal ? `${kind ?? ""} geri alındı` : kind;
                },
              },
              {
                // A long text takes a second line: the amounts after it stay in sight at 1280 pixels.
                key: "what",
                isWrapped: true,
                label: "Açıklama",
                render: (row) =>
                  [row.party, row.description].filter(Boolean).join(" · ") ||
                  "–",
              },
              {
                key: "account",
                label: "Hesap",
                render: (row) => row.accountName,
              },
              {
                key: "amount",
                label: "Tutar",
                isMoney: true,
                render: (row) => formatMoney(row.amount),
              },
              {
                key: "state",
                label: "Durum",
                render: (row) => (row.isTakenBack ? "Geri alındı" : "–"),
              },
            ],
            onOpen: (row) => {
              if (row.isCollection && !row.isTakenBack)
                setShown({ kind: "payment", id: row.id });
              else if (row.undo !== null) setShown({ kind: "movement", row });
              else
                toast.info(
                  row.isTakenBack
                    ? "Bu hareket geri alındı."
                    : row.kind === "refund"
                      ? "İade geri alınmaz; para geri geldiyse yeniden tahsil edin."
                      : "Bu hareket kendi kaydından geri alınır."
                );
            },
          }),
          {
            id: "expense-kinds",
            label: "Masraf türleri",
            panel: (
              <RecordListSettings<Row & { readonly name: string }>
                record="expense_kind"
                label={term("expenseKind.plural")}
                addLabel="Yeni masraf türü"
                emptyMessage="Henüz masraf türü yok."
                columns={[name(), inUse] as never}
              />
            ),
          },
          { id: "rules", label: "Kurallar", panel: <BillingRules /> },
        ]}
      />
      {shown === null ? null : shown.kind === "add" ? (
        <ChargeAddDialog onClose={close} onDone={done} />
      ) : shown.kind === "charge" ? (
        <ChargeDrawer id={shown.id} onClose={close} onChanged={changed} />
      ) : shown.kind === "deposit" ? (
        <DepositDialog onClose={close} onTaken={done} />
      ) : shown.kind === "instalments" ? (
        <InstalmentDrawer
          id={shown.id}
          name={shown.name}
          onClose={close}
          onChanged={changed}
        />
      ) : shown.kind === "payment" ? (
        <PaymentDrawer id={shown.id} onClose={close} onChanged={changed} />
      ) : shown.kind === "expense" ? (
        <Expense onClose={close} onSaved={done} />
      ) : shown.kind === "transfer" ? (
        <Transfer onClose={close} onDone={done} />
      ) : (
        <ReverseMovementDialog
          movement={shown.row as ReverseMovementDialogProps["movement"]}
          port={{
            takeBack: (movement, { reason }) =>
              shown.row.kind === "payment"
                ? call("treasury.pay.reverse", {
                    payment: movement,
                    reason: reason ?? "",
                  })
                : call("treasury.movement.reverse", {
                    movement,
                    reason: reason ?? "",
                  }),
          }}
          onClose={close}
          onDone={done}
        />
      )}
    </>
  );
};

export { BillingPage };
