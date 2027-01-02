import { formatDay, todayIso } from "@handijitcom/app-kit";
import { ReasonDialog, useLoad } from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  LeaveQuestion,
  Page as Screen,
  RecordPage,
  Reference,
  TableCard,
  useNavigation,
  WriteButton,
} from "@handijitcom/app-kit/react";
import {
  Alert,
  Button,
  DataTable,
  DateField,
  Field,
  FormGrid,
  FormGridItem,
  formatMoney,
  formatPercent,
  Input,
  MoneyInput,
  QuantityInput,
  toast,
  TotalsList,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { VatCorrection } from "@handijitcom/domain-commercial-document";
import {
  goodsPaper,
  goodsSums,
  liveVatCorrections,
} from "@handijitcom/domain-commercial-document";
import { VatSection } from "@handijitcom/domain-commercial-document/react";
import type { ReactElement } from "react";
import { useEffect, useRef, useState } from "react";

import { closed, rowActions } from "../cells";
import { RecordChoice, useAdding, useEngine, useOpen, useSave } from "../kit";
import type { Named, Row } from "../kit";
import type { Route } from "../routes";
import { QTY, quantityText } from "../stock";
import { priceText } from "./records-page";

type GoodsLine = {
  readonly product: string;
  readonly name: string;
  readonly quantity: number;
  /** price4 without its VAT. */
  readonly unitCost: number | null;
  readonly lotNo: string | null;
  readonly expiresOn: string | null;
};
type Goods = {
  readonly on: string;
  readonly documentNo: string;
  readonly note: string;
  /** Kuruş with VAT: what is owed to the supplier. */
  readonly total: number;
  readonly isReversed: boolean;
  readonly vatRates: readonly {
    readonly rate: number;
    readonly amount: number;
  }[];
  readonly lines: readonly GoodsLine[];
};

const LIST: Route = { view: "stock", tab: "receipts" };

/** Mal kabul: what one delivery brought, and taking it back. */
const GoodsPage = ({ id }: { readonly id: string }): ReactElement => {
  const { call, term } = useEngine();
  const navigation = useNavigation<Route>();
  const open = useOpen();
  const [isReversing, setReversing] = useState(false);
  const load = useLoad(async () => {
    const [goods, row] = await Promise.all([
      call<Goods>("stock.receive.open", { receipt: id }),
      call<Row>("stock.receipt:get", id),
    ]);
    return { ...goods, supplier: row["supplier"] as string | null };
  }, [id]);
  const goods = load.data;
  return (
    <>
      <RecordPage
        title={
          goods === null
            ? term("goodsReceipt")
            : `${term("goodsReceipt")} ${formatDay(goods.on)}`
        }
        {...(goods === null
          ? {}
          : {
              status: goods.isReversed
                ? ({ label: "Geri alındı", tone: "neutral" } as const)
                : ({ label: "Girdi", tone: "success" } as const),
              meta: [
                goods.supplier,
                goods.documentNo === "" ? null : `Belge ${goods.documentNo}`,
                goods.note,
              ]
                .filter(Boolean)
                .join(" · "),
            })}
        back={{
          label: "Stok",
          onClick: () => navigation.navigate(LIST),
        }}
        actions={
          goods === null || goods.isReversed
            ? []
            : [
                {
                  id: "reverse",
                  label: "Mal kabulü geri al",
                  isDanger: true,
                  isWrite: true,
                  onSelect: () => setReversing(true),
                },
              ]
        }
        isLoading={load.isLoading && goods === null}
        error={load.error}
        onRetry={load.reload}
        testId="goods"
        tabs={[
          {
            id: "goods",
            label: "Gelen ürünler",
            frame: "cards",
            content: (
              <TableCard
                title="Gelen ürünler"
                totals={
                  <TotalsList
                    items={[
                      ...(goods?.vatRates ?? []).map(
                        ({ rate, amount }, _at, rates) => ({
                          term:
                            rates.length === 1
                              ? "İçindeki KDV"
                              : `İçindeki KDV ${formatPercent(rate / 100)}`,
                          description: formatMoney(amount),
                        })
                      ),
                      {
                        term: "Toplam (KDV dahil)",
                        description: formatMoney(goods?.total ?? 0),
                        isTotal: true,
                      },
                    ]}
                  />
                }
              >
                <DataTable<GoodsLine & { readonly id: string }>
                  label="Gelen ürünler"
                  rows={(goods?.lines ?? []).map((line, index) => ({
                    ...line,
                    id: String(index),
                  }))}
                  getRowKey={(line) => line.id}
                  columns={closed("final", [
                    {
                      key: "name",
                      isWrapped: true,
                      label: term("product"),
                      isAlwaysVisible: true,
                      render: (line) => (
                        <Reference
                          text={line.name}
                          onOpen={open("product", line.product)}
                        />
                      ),
                    },
                    {
                      key: "quantity",
                      label: "Miktar",
                      isNumeric: true,
                      render: (line) => quantityText(line.quantity),
                    },
                    {
                      key: "lot",
                      label: "Lot no",
                      render: (line) => line.lotNo ?? "–",
                    },
                    {
                      key: "expires",
                      label: "Son kullanma tarihi",
                      render: (line) =>
                        line.expiresOn === null
                          ? "–"
                          : formatDay(line.expiresOn),
                    },
                    {
                      key: "cost",
                      label: "Birim maliyet (KDV hariç)",
                      isMoney: true,
                      render: (line) => priceText(line.unitCost),
                    },
                  ])}
                />
              </TableCard>
            ),
          },
        ]}
      />
      {isReversing && (
        <ReasonDialog
          title="Mal kabul geri alınsın mı?"
          description="Gelen ürünler stoktan düşülür, tedarikçiye yazılan borç kalkar; kaydı listede durur."
          submitLabel="Geri al"
          onClose={() => setReversing(false)}
          onSubmit={async (reason) => {
            await call("stock.receive.reverse", { receipt: id, reason });
            toast.success("Mal kabul geri alındı.");
            setReversing(false);
            load.reload();
          }}
        />
      )}
    </>
  );
};

type NewLine = {
  readonly key: number;
  readonly product: string;
  readonly name: string;
  readonly hasLots: boolean;
  readonly quantity: number | null;
  /** Kuruş with VAT, as the supplier's paper says it. */
  readonly price: number | null;
  /** The card's until the supplier's paper says another at the end. */
  readonly vatRate: number;
  readonly lot: string;
  readonly expiresOn: string;
};

/** The delivery as its VAT is worked out: a line half written counts as nothing yet. */
const paperOf = (
  on: string,
  lines: readonly NewLine[],
  corrections: readonly VatCorrection[]
) =>
  goodsPaper({
    date: on === "" ? todayIso() : on,
    lines: lines.map(({ product, name, quantity, price, vatRate }) => ({
      product,
      name,
      quantity: quantity ?? 0,
      unitPrice: (price ?? 0) * 100,
      vatRate,
    })),
    vatCorrections: corrections,
  });
/** Every line of a delivery is a product's. */
const EVERY_LINE = (): boolean => true;

/** What is wrong with the lines, in the user's words; null when they can be written. */
const problemOf = (lines: readonly NewLine[]): string | null => {
  if (lines.length === 0) return "Gelen ürünleri ekleyin.";
  for (const { name, quantity, hasLots, lot, expiresOn } of lines) {
    if (quantity === null || quantity === 0)
      return `“${name}” için miktarı yazın.`;
    if (hasLots && lot.trim() === "") return `“${name}” için lot no yazın.`;
    if (hasLots && expiresOn === "")
      return `“${name}” için son kullanma tarihini yazın.`;
  }
  return null;
};

/** Mal kabul yaz: what came, from whom, in which lots and for how much. */
const ReceiveGoodsPage = ({
  product,
}: {
  readonly product?: string;
}): ReactElement => {
  const { call, lower, term } = useEngine();
  const navigation = useNavigation<Route>();
  const [supplier, setSupplier] = useState<Named | null>(null);
  const [on, setOn] = useState(todayIso());
  const [documentNo, setDocumentNo] = useState("");
  const [note, setNote] = useState("");
  const [lines, setLinesOnly] = useState<readonly NewLine[]>([]);
  const [corrections, setCorrections] = useState<readonly VatCorrection[]>([]);
  /** The VAT put as the supplier has it goes once the lines of its rate come to another amount. */
  const setLines = (next: readonly NewLine[]): void => {
    setLinesOnly(next);
    setCorrections(liveVatCorrections(paperOf(on, next, corrections)));
  };
  const [problem, setProblem] = useState<string | null>(null);
  const [nextKey, setNextKey] = useState(1);
  /** The lines as they stand when a card has been read: another may have come meanwhile. */
  const linesNow = useRef(lines);
  useEffect(() => {
    linesNow.current = lines;
  }, [lines]);
  /** Written: its page opens once this draft is let go, so that nothing is asked. */
  const [written, setWritten] = useState<string | null>(null);
  const save = useSave(["on", "supplier", "documentNo", "note"]);
  useEffect(() => {
    if (written !== null) navigation.navigate({ view: "goods", id: written });
  }, [written, navigation]);
  const change = (key: number, patch: Partial<NewLine>): void => {
    setProblem(null);
    setLines(
      lines.map((line) => (line.key === key ? { ...line, ...patch } : line))
    );
  };
  const add = async (chosen: string): Promise<void> => {
    const row = await call<Row & Named>("catalog.product:get", chosen);
    const cost = row["purchase_price"];
    setProblem(null);
    setLines([
      ...linesNow.current,
      {
        key: nextKey,
        product: row.id,
        name: row.name,
        hasLots: row["track_lots"] === true,
        quantity: QTY,
        price: typeof cost === "number" ? Math.round(cost / 100) : null,
        vatRate:
          (row["vat"] as { purchase: { rate: number | null } }).purchase.rate ??
          0,
        lot: "",
        expiresOn: "",
      },
    ]);
    setNextKey(nextKey + 1);
  };
  const adding = useAdding();
  /** Once: the line of the product it was opened from, taken away, does not come back. */
  const isAsked = useRef(false);
  useEffect(() => {
    if (product === undefined || isAsked.current) return;
    isAsked.current = true;
    void adding.add(() => add(product));
  });
  const paper = paperOf(on, lines, corrections);
  const { total } = goodsSums(paper);
  const hasLots = lines.some((line) => line.hasLots);
  const submit = async (): Promise<void> => {
    const found = problemOf(lines);
    setProblem(found);
    if (found !== null) return;
    await save.run(async () => {
      const account =
        supplier === null
          ? null
          : (await call<Row>("party.institution:get", supplier.id))[
              "account_id"
            ];
      const { id } = await call<{ id: string }>("stock.receive", {
        supplier: account,
        on,
        documentNo,
        note,
        lines: lines.map((line) => ({
          product: line.product,
          quantity: line.quantity,
          unitPrice: line.price,
          vatRate: line.vatRate,
          ...(line.hasLots ? { lot: line.lot, expiresOn: line.expiresOn } : {}),
        })),
        vatCorrections: corrections,
      });
      toast.success("Mal kabul yazıldı; ürünler stoğa girdi.");
      setWritten(id);
    });
  };
  return (
    <Screen
      title="Mal kabul yaz"
      actions={
        <span className="hd-practice-actions">
          <Button
            type="button"
            variant={UIVariant.SECONDARY}
            onClick={() => navigation.navigate(LIST)}
          >
            Vazgeç
          </Button>
          <WriteButton
            type="button"
            isLoading={save.isSaving}
            reads={[adding.read]}
            onClick={() => submit()}
          >
            Stoğa al
          </WriteButton>
        </span>
      }
      layout="scroll"
      testId="receive-goods"
    >
      <LeaveQuestion
        isDirty={
          written === null &&
          (lines.length > 0 ||
            supplier !== null ||
            documentNo !== "" ||
            note !== "")
        }
      />
      {(problem ?? save.error) !== null && (
        <Alert tone="danger">{problem ?? save.error}</Alert>
      )}
      <ContentCard title="Belge">
        <FormGrid>
          <FormGridItem span={6}>
            <RecordChoice
              channel="party.institution"
              label="Tedarikçi"
              filters={{ kind: ["supplier"] }}
              value={supplier}
              onChange={setSupplier}
              placeholder="Ad"
              hint="Seçerseniz tutar tedarikçiye borç yazılır."
              error={save.fieldError("supplier")}
            />
          </FormGridItem>
          <FormGridItem span={3}>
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
          <FormGridItem span={3}>
            <Field label="Belge no" error={save.fieldError("documentNo")}>
              {(props) => (
                <Input
                  {...props}
                  maxLength={60}
                  value={documentNo}
                  onChange={(event) => setDocumentNo(event.target.value)}
                />
              )}
            </Field>
          </FormGridItem>
          <FormGridItem span={12}>
            <Field label="Not" error={save.fieldError("note")}>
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
      </ContentCard>
      <ContentCard title="Gelen ürünler">
        <RecordChoice
          key={nextKey}
          channel="catalog.product"
          label={`${term("product")} ekle`}
          filters={{ active: true }}
          value={null}
          placeholder="Ad ya da barkod"
          onChange={(chosen) => {
            if (chosen !== null) void adding.add(() => add(chosen.id));
          }}
        />
        <DataTable<NewLine>
          label="Gelen ürünler"
          rows={[...lines]}
          getRowKey={(line) => String(line.key)}
          emptyMessage={`Barkodu okutun ya da ${lower("product.acc")} arayıp seçin.`}
          columns={[
            {
              key: "name",
              isWrapped: true,
              label: term("product"),
              isAlwaysVisible: true,
              render: (line) => line.name,
            },
            {
              key: "quantity",
              label: "Miktar",
              isAlwaysVisible: true,
              render: (line) => (
                <QuantityInput
                  aria-label={`${line.name}, miktar`}
                  unitDigits={4}
                  value={line.quantity}
                  onChange={(quantity) => change(line.key, { quantity })}
                />
              ),
            },
            {
              key: "price",
              label: "Alış fiyatı (KDV dahil)",
              isAlwaysVisible: true,
              render: (line) => (
                <MoneyInput
                  aria-label={`${line.name}, alış fiyatı`}
                  minorDigits={2}
                  currency="TL"
                  value={line.price}
                  onChange={(price) => change(line.key, { price })}
                />
              ),
            },
            ...(hasLots
              ? [
                  {
                    key: "lot",
                    label: "Lot no",
                    isAlwaysVisible: true,
                    render: (line: NewLine) =>
                      line.hasLots ? (
                        <Input
                          aria-label={`${line.name}, lot no`}
                          maxLength={60}
                          value={line.lot}
                          onChange={(event) =>
                            change(line.key, { lot: event.target.value })
                          }
                        />
                      ) : (
                        "–"
                      ),
                  },
                  {
                    key: "expires",
                    label: "Son kullanma tarihi",
                    isAlwaysVisible: true,
                    render: (line: NewLine) =>
                      line.hasLots ? (
                        <DateField
                          aria-label={`${line.name}, son kullanma tarihi`}
                          value={line.expiresOn}
                          onChange={(event) =>
                            change(line.key, { expiresOn: event.target.value })
                          }
                        />
                      ) : (
                        "–"
                      ),
                  },
                ]
              : []),
            {
              ...rowActions,
              render: (line) => (
                <Button
                  type="button"
                  variant={UIVariant.GHOST}
                  size={UISize.XSMALL}
                  onClick={() =>
                    setLines(lines.filter(({ key }) => key !== line.key))
                  }
                >
                  Çıkar
                </Button>
              ),
            },
          ]}
        />
      </ContentCard>
      {total > 0 && (
        <ContentCard title="KDV ve toplam">
          <VatSection
            isSupplier
            hasReasons={false}
            isCarded={EVERY_LINE}
            value={paper}
            onChange={(next) => {
              setLinesOnly(
                lines.map((line, at) => ({
                  ...line,
                  vatRate: next.lines[at]?.vatRate ?? line.vatRate,
                }))
              );
              setCorrections(next.vatCorrections ?? []);
            }}
          />
          <TotalsList
            items={[
              {
                term: "Toplam (KDV dahil)",
                description: formatMoney(total),
                isTotal: true,
              },
            ]}
          />
        </ContentCard>
      )}
    </Screen>
  );
};

export { GoodsPage, ReceiveGoodsPage };
