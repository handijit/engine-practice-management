import { newId } from "@handijitcom/data";
import { createStore } from "@handijitcom/data/sqlite";
import { mulDiv } from "@handijitcom/decimal";
import type { Price4, Qty4 } from "@handijitcom/decimal";
import { goodsPaper, goodsSums } from "@handijitcom/domain-commercial-document";
import type { VatCorrection } from "@handijitcom/domain-commercial-document";
import type { ProductDetail, ProductId } from "@handijitcom/domain-product";
import type { WarehouseId } from "@handijitcom/domain-stock";
import { stockItem } from "@handijitcom/domain-stock/sqlite";
import type { StockItem } from "@handijitcom/domain-stock/sqlite";
import { searchClause } from "@handijitcom/engine-kit/sqlite";
import {
  practiceError,
  PRACTICE_RECORD_TYPES,
} from "@handijitcom/engine-practice-management";

import { needFile } from "./client";
import { PRACTICE_TABLE } from "./schema";
import type { PracticeWorld } from "./world";

const {
  client: CLIENT,
  encounter: ENCOUNTER,
  goods: GOODS,
  usage: USAGE,
} = PRACTICE_RECORD_TYPES;
const COUNT = "practice.count";
const DISCARD = "practice.discard";
const WHOLE = 10_000;

type UsageRow = {
  readonly id: string;
  readonly version: number;
  readonly client_id: string;
  readonly encounter_id: string | null;
  readonly product_id: string;
  readonly quantity: number;
  readonly used_on: string;
  readonly status: "live" | "reversed";
};
type GoodsRow = {
  readonly id: string;
  readonly version: number;
  readonly supplier_account_id: string | null;
  readonly received_on: string;
  readonly document_no: string;
  readonly total: number;
  readonly note: string;
  readonly status: "live" | "reversed";
};
type GoodsLine = {
  readonly product: string;
  /** Ten thousandths of the card's unit. */
  readonly quantity: number;
  /** For one, VAT included, in kuruş; null: the card's purchase price. */
  readonly unitPrice?: number | null | undefined;
  readonly lot?: string | undefined;
  readonly expiresOn?: string | null | undefined;
  /** The rate on the supplier's paper; null: what the card's purchase takes. */
  readonly vatRate?: number | null | undefined;
};
type Supply = {
  readonly product: string;
  readonly quantity: number;
  readonly lot?: string | null | undefined;
  /** What the client pays for one, in kuruş; null: it is part of the service. */
  readonly price?: number | null | undefined;
};

/** A line of the count: a product, or a lot of one that is kept by its lots. */
type CountLine = {
  readonly id: string;
  readonly product: string;
  readonly name: string;
  readonly lot: string | null;
  readonly lotNo: string | null;
  readonly expiresOn: string | null;
  readonly held: number;
};

type PracticeStock = {
  readonly item: StockItem;
  readonly card: (productId: string) => ProductDetail;
  /** What a product is counted in, as a screen writes it ("kg"). */
  readonly unitOf: (productId: string) => string;
  /** Uses or sells a product: it leaves the stock, the first to expire first. */
  readonly use: (
    supply: Supply & {
      readonly client: string;
      readonly encounter: string | null;
      readonly staff: string | null;
      readonly on: string;
      /** The encounter's end uses it; its reopening puts it back. */
      readonly isAtClose?: boolean;
    }
  ) => string;
  /** How much of a product is there, and whether it was ever counted or received. */
  readonly held: (product: string) => {
    readonly onHand: number;
    readonly isKept: boolean;
  };
  /** Puts a use back, and takes back what was charged for it. */
  readonly giveBack: (usage: string, reason: string) => void;
  readonly usage: (id: string) => UsageRow;
  /** What services use by their cards, with the lots they would come from. */
  readonly recipe: (
    done: readonly { readonly service: string; readonly quantity: number }[]
  ) => readonly {
    readonly product: string;
    readonly name: string;
    readonly unit: string;
    readonly quantity: number;
    readonly missing: number;
    readonly lots: readonly {
      readonly lotNo: string;
      readonly quantity: number;
    }[];
  }[];
  readonly receive: (input: {
    readonly supplier: string | null;
    readonly on: string;
    readonly documentNo: string;
    readonly note: string;
    readonly lines: readonly GoodsLine[];
    /** Where the supplier's VAT is not the one worked out. */
    readonly vatCorrections?: readonly VatCorrection[] | undefined;
  }) => string;
  readonly goods: (id: string) => GoodsRow;
  readonly takeBackGoods: (id: string, reason: string) => void;
  /** What there is to count, and how much of it the program knows. */
  readonly sheet: (ask: {
    readonly search: string;
    readonly limit: number;
    readonly offset: number;
  }) => { readonly rows: readonly CountLine[]; readonly total: number };
  /** Writes what was counted; answers the lines that differed. */
  readonly count: (
    lines: readonly {
      readonly product: string;
      readonly lot: string | null;
      readonly counted: number;
    }[]
  ) => readonly { readonly name: string; readonly difference: number }[];
  /** Takes out what is broken or past its day. */
  readonly discard: (input: {
    readonly product: string;
    readonly lot: string | null;
    readonly quantity: number;
    readonly reason: string;
  }) => void;
};

/**
 * What the practice keeps and uses (engine document section 2, `stock`): a closed encounter takes
 * what it used out of the stock, a delivery brings it in and is owed to its supplier. Work never
 * waits for the stock: a product nobody entered goes below zero. A lot does not, for a lot that
 * was given to somebody must be known.
 */
const createPracticeStock = ({
  clock,
  data,
  hooks,
  operations,
  services,
}: PracticeWorld): PracticeStock => {
  const { products, stock } = services;
  const { ledger } = services.party;
  const { db } = data;
  const usages = createStore(data, PRACTICE_TABLE.usage);
  const deliveries = createStore(data, PRACTICE_TABLE.goods_receipt);
  const goodsVat = createStore(data, PRACTICE_TABLE.goods_vat);

  operations.transaction(() => {
    if (stock.warehouses.list().length === 0)
      stock.warehouses.save({ id: null, code: "DEPO", name: "Depo" });
  });
  const warehouse = (): WarehouseId =>
    (stock.warehouses.list()[0] as { id: WarehouseId }).id;

  const card: PracticeStock["card"] = (productId) => {
    const found = products.products.get(productId as ProductId);
    if (found === null || !found.trackStock)
      throw practiceError("NOT_FOUND", "Ürün bulunamadı.", "product");
    return found;
  };
  const variantOf = (product: ProductDetail) =>
    product.variants[0] as ProductDetail["variants"][number];
  const amount = (quantity: number): string =>
    (quantity / WHOLE).toLocaleString("tr-TR");

  /** Where a quantity comes from; a lot that is not there is refused in words. */
  const partsOf = (
    product: ProductDetail,
    quantity: number,
    lot: string | null
  ) => {
    const { missing, onHand, parts } = stock.allocate({
      variantId: variantOf(product).id,
      warehouseId: warehouse(),
      quantity: quantity as Qty4,
      lotId: lot as never,
      today: clock.today(),
    });
    if (missing > 0 && product.tracking === "lot")
      throw practiceError(
        "BLOCKED",
        `“${product.name}” için kullanılabilir lot yetmiyor (stokta ${amount(onHand)}); önce mal kabul yazın.`,
        "quantity"
      );
    return missing === 0
      ? parts
      : [
          ...parts,
          { locationId: null, lotId: null, quantity: missing as Qty4 },
        ];
  };

  const use: PracticeStock["use"] = ({
    client,
    encounter,
    isAtClose = false,
    lot = null,
    on,
    price = null,
    product: productId,
    quantity,
    staff,
  }) => {
    needFile({ data }, client);
    const product = card(productId);
    const id = usages.insert({
      client_id: client,
      encounter_id: encounter,
      product_id: productId,
      quantity,
      used_on: on,
      staff_id: staff,
      at_close: isAtClose,
    })["id"] as string;
    stock.post(
      { type: USAGE, id },
      partsOf(product, quantity, lot).map((part) => ({
        variantId: variantOf(product).id,
        warehouseId: warehouse(),
        direction: -1 as const,
        kind: price === null ? "consumption" : "issue",
        date: on,
        locationId: part.locationId,
        lotId: part.lotId,
        quantity: part.quantity,
      }))
    );
    if (price !== null)
      hooks.events.emit({
        type: "practice.usage.recorded",
        usageId: id,
        clientId: client,
        product: productId,
        quantity,
        price,
        on,
      });
    return id;
  };
  const usageOf: PracticeStock["usage"] = (usage) => {
    const row = usages.get(usage) as unknown as UsageRow | undefined;
    if (row === undefined)
      throw practiceError("NOT_FOUND", "Kullanım bulunamadı.");
    return row;
  };
  const giveBack: PracticeStock["giveBack"] = (usage, reason) => {
    const row = usageOf(usage);
    if (row.status === "reversed")
      throw practiceError("WRONG_STATUS", "Bu kullanım zaten geri alınmış.");
    usages.update(usage, row.version, { status: "reversed" }, { reason });
    stock.reverse({ type: USAGE, id: usage });
    hooks.events.emit({
      type: "practice.usage.reversed",
      usageId: usage,
      reason,
    });
  };

  const recipeOf = (service: string) =>
    JSON.parse(
      (
        db
          .prepare(
            "SELECT consumables_json AS lines FROM practice_service WHERE id = ?"
          )
          .get(service) as { lines: string }
      ).lines
    ) as { product: string; quantity: number }[];
  /** One line for each product, however many services use it. */
  const neededFor: (
    done: Parameters<PracticeStock["recipe"]>[0]
  ) => ReadonlyMap<string, number> = (done) => {
    const needed = new Map<string, number>();
    for (const { service, quantity: times } of done)
      for (const { product, quantity } of recipeOf(service))
        // A product removed since is no longer asked for.
        if (products.products.get(product as ProductId) !== null)
          needed.set(product, (needed.get(product) ?? 0) + quantity * times);
    return needed;
  };

  hooks.events.on(
    "practice.encounter.closed",
    ({
      chargedOn,
      clientId,
      encounterId,
      services: done,
      staffId,
      supplies,
    }) => {
      const used: readonly Supply[] =
        supplies ??
        [...neededFor(done)].map(([product, quantity]) => ({
          product,
          quantity,
        }));
      for (const supply of used)
        use({
          ...supply,
          client: clientId,
          encounter: encounterId,
          staff: staffId,
          on: chargedOn,
          isAtClose: true,
        });
    }
  );
  const usedAtClose = (encounterId: string): readonly UsageRow[] =>
    usages.list({
      where: "encounter_id = ? AND status = 'live' AND at_close = 1",
      params: [encounterId],
    }) as unknown as UsageRow[];
  hooks.usedAtClose.push((encounterId) =>
    usedAtClose(encounterId).map(({ id, product_id: product, quantity }) => ({
      product,
      quantity,
      price: hooks.usagePrice.reduce<number | null>(
        (price, read) => price ?? read(id),
        null
      ),
    }))
  );
  hooks.events.on("practice.encounter.reopened", ({ encounterId, reason }) => {
    for (const { id } of usedAtClose(encounterId)) giveBack(id, reason);
  });

  const goods: PracticeStock["goods"] = (id) => {
    const row = deliveries.get(id);
    if (row === undefined)
      throw practiceError("NOT_FOUND", "Mal kabul bulunamadı.");
    return row as unknown as GoodsRow;
  };

  /**
   * The page a movement came from, as a product's page links it: the delivery, or the visit (else the
   * file) the product was used for, by the file's name, which both pages open with. A count and a
   * discard have no page; the movement's kind says them.
   */
  const pageOf = ({
    id,
    type,
  }: {
    readonly id: string;
    readonly type: string;
  }) => {
    if (type === GOODS) return { label: "Mal kabul", type, id };
    if (type !== USAGE) return null;
    const { client_id, encounter_id } = usages.get(id) as unknown as UsageRow;
    return {
      label: (
        data.db
          .prepare(
            "SELECT display_name AS name FROM practice_client WHERE id = ?"
          )
          .get(client_id) as { name: string }
      ).name,
      ...(encounter_id === null
        ? { type: CLIENT, id: client_id }
        : { type: ENCOUNTER, id: encounter_id }),
    };
  };

  const symbolOf = db.prepare("SELECT symbol FROM product_unit WHERE id = ?");
  const unitOf = ({ baseUnitId }: ProductDetail): string =>
    (symbolOf.get(baseUnitId) as { symbol: string }).symbol;

  return {
    card,
    unitOf: (productId) => unitOf(card(productId)),
    held: (productId) => {
      const { id: variant } = variantOf(card(productId));
      return {
        onHand: stock.onHand(variant),
        isKept:
          db
            .prepare(
              "SELECT 1 FROM stock_movement WHERE variant_id = ? AND source_type IS NOT ? LIMIT 1"
            )
            .get(variant, USAGE) !== undefined,
      };
    },
    use,
    giveBack,
    usage: usageOf,
    goods,
    item: stockItem(data, products, stock, {
      warehouse,
      labelCode: "barcode",
      documentOf: (movements) =>
        new Map(
          movements.flatMap(({ movementId, source }) => {
            const page = pageOf(source);
            return page === null ? [] : [[movementId, page] as const];
          })
        ),
    }),
    recipe: (done) =>
      [...neededFor(done)].map(([productId, quantity]) => {
        const product = card(productId);
        const { missing, parts } = stock.allocate({
          variantId: variantOf(product).id,
          warehouseId: warehouse(),
          quantity: quantity as Qty4,
          today: clock.today(),
        });
        return {
          product: productId,
          name: product.name,
          unit: unitOf(product),
          quantity,
          missing,
          lots: parts.flatMap((part) =>
            part.lotId === null
              ? []
              : [
                  {
                    lotNo: (stock.lots.get(part.lotId) as { lotNo: string })
                      .lotNo,
                    quantity: part.quantity,
                  },
                ]
          ),
        };
      }),
    receive: ({
      supplier,
      on,
      documentNo,
      note,
      lines,
      vatCorrections = [],
    }) => {
      if (on > clock.today())
        throw practiceError("INVALID", "Gelecek bir gün yazılmaz.", "on");
      const ready = lines.map((line) => {
        const product = card(line.product);
        const known = variantOf(product).purchasePrice;
        const price =
          line.unitPrice ?? (known === null ? null : Math.round(known / 100));
        const vatRate = line.vatRate ?? product.vat.purchase.rate;
        return { line, product, price, vatRate };
      });
      const sumsWith = (corrections: readonly VatCorrection[]) =>
        goodsSums(
          goodsPaper({
            date: on,
            lines: ready.map(({ line, price, vatRate }) => ({
              product: line.product,
              quantity: line.quantity,
              unitPrice: (price ?? 0) * 100,
              vatRate,
            })),
            vatCorrections: corrections,
          })
        );
      const plain = sumsWith([]);
      const sums = sumsWith(vatCorrections);
      const { total } = sums;
      const id = newId();
      deliveries.insert({
        id,
        supplier_account_id: supplier,
        received_on: on,
        document_no: documentNo,
        total,
        note,
      });
      for (const { rate, amount: vat } of sums.vatRates)
        if (vat !== 0)
          goodsVat.insert({ goods_receipt_id: id, rate, amount: vat });
      /** What one of a line costs without its VAT: the supplier's kuruş are in it. */
      const costOf = (at: number): Price4 | null => {
        const { line, price, vatRate } = ready[at] as (typeof ready)[number];
        const { base, vat } = sums.lines[at] as (typeof sums.lines)[number];
        return price === null
          ? null
          : vat === plain.lines[at]?.vat
            ? (mulDiv(price * 100, WHOLE, WHOLE + vatRate) as Price4)
            : (mulDiv(base * 100, WHOLE, line.quantity) as Price4);
      };
      stock.goods.receive({
        source: { type: GOODS, id },
        date: on,
        lines: ready.map(({ line, product }, at) => ({
          variantId: variantOf(product).id,
          warehouseId: warehouse(),
          quantity: line.quantity as Qty4,
          lot: line.lot,
          expiresOn: line.expiresOn ?? null,
          unitCost: costOf(at),
        })),
      });
      if (supplier !== null && total > 0) {
        ledger.post({
          accountId: supplier as never,
          date: on,
          kind: "charge",
          side: "credit",
          amount: total as never,
          sourceType: GOODS,
          sourceId: id,
          reference: documentNo,
          description: note,
        });
        ledger.settle(supplier as never);
      }
      return id;
    },
    takeBackGoods: (id, reason) => {
      const row = goods(id);
      if (row.status === "reversed")
        throw practiceError("WRONG_STATUS", "Bu mal kabul zaten geri alınmış.");
      deliveries.update(id, row.version, { status: "reversed" }, { reason });
      stock.reverse({ type: GOODS, id });
      const debt = ledger.findBySource(GOODS, id);
      if (debt === null) return;
      ledger.reverse(debt.id, { reason, date: clock.today() });
      ledger.settle(debt.accountId);
    },
    sheet: ({ search, limit, offset }) => {
      const words = searchClause("p.search", search);
      const from = `FROM product_product p JOIN product_variant v ON v.product_id = p.id
          AND v.deleted_at IS NULL
        LEFT JOIN stock_lot l ON p.tracking = 'lot' AND l.product_id = p.id AND l.deleted_at IS NULL
        LEFT JOIN stock_balance b ON b.variant_id = v.id AND b.warehouse_id = ?
          AND b.lot_key = COALESCE(l.id, '')
        WHERE p.deleted_at IS NULL AND p.status = 'active' AND p.track_stock = 1 AND ${words.sql || "1 = 1"}
        GROUP BY p.id, l.id HAVING p.tracking <> 'lot' OR SUM(b.quantity) <> 0`;
      const params = [warehouse(), ...words.params];
      const rows = db
        .prepare(
          `SELECT COALESCE(l.id, p.id) AS id, p.id AS product, p.name AS name, l.id AS lot,
             l.lot_no AS lotNo, l.expires_on AS expiresOn, COALESCE(SUM(b.quantity), 0) AS held
           ${from} ORDER BY p.name_sort, l.expires_on, l.id, p.id LIMIT ? OFFSET ?`
        )
        .all(...params, limit, offset) as CountLine[];
      const { total } = db
        .prepare(`SELECT COUNT(*) AS total FROM (SELECT p.id ${from})`)
        .get(...params) as { total: number };
      return { rows, total };
    },
    count: (lines) => {
      const id = newId();
      const differences = lines.flatMap(({ counted, lot, product }) => {
        const found = card(product);
        if (found.tracking === "lot" && lot === null)
          throw practiceError(
            "INVALID",
            `“${found.name}” lotlarıyla sayılır.`,
            "lines"
          );
        const variant = variantOf(found).id;
        const { held } = db
          .prepare(
            `SELECT COALESCE(SUM(quantity), 0) AS held FROM stock_balance
             WHERE variant_id = ? AND warehouse_id = ? AND lot_key = ?`
          )
          .get(variant, warehouse(), lot ?? "") as { held: number };
        const difference = counted - held;
        return difference === 0
          ? []
          : [{ difference, lot, name: found.name, variant }];
      });
      if (differences.length > 0)
        stock.post(
          { type: COUNT, id },
          differences.map(({ difference, lot, variant }) => ({
            variantId: variant,
            warehouseId: warehouse(),
            direction: difference > 0 ? (1 as const) : (-1 as const),
            quantity: Math.abs(difference) as Qty4,
            kind: difference > 0 ? "count_surplus" : "count_shortage",
            lotId: lot as never,
            date: clock.today(),
          }))
        );
      return differences.map(({ difference, name }) => ({ difference, name }));
    },
    discard: ({ product: productId, lot, quantity, reason }) => {
      const product = card(productId);
      if (product.tracking === "lot" && lot === null)
        throw practiceError("INVALID", "Düşülecek lotu seçin.", "lot");
      stock.post({ type: DISCARD, id: newId() }, [
        {
          variantId: variantOf(product).id,
          warehouseId: warehouse(),
          direction: -1,
          quantity: quantity as Qty4,
          kind: "scrap",
          lotId: lot as never,
          date: clock.today(),
          note: reason,
        },
      ]);
    },
  };
};

export type { GoodsRow, PracticeStock };
export { createPracticeStock };
