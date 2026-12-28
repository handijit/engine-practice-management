import { clientSearchSql } from "@handijitcom/engine-practice-management";
import type { Qty4 } from "@handijitcom/decimal";
import type { VatCorrection } from "@handijitcom/domain-commercial-document";
import type { ProductId } from "@handijitcom/domain-product";
import { productRecord } from "@handijitcom/domain-product/sqlite";
import { PRODUCT_TABLES } from "@handijitcom/domain-product/sqlite";
import { STOCK_TABLES } from "@handijitcom/domain-stock/sqlite";
import { addDays } from "@handijitcom/date";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  fieldOf,
  inClause,
  operation,
  operationTable,
  rangeClause,
  tableView,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import {
  GOODS_RECEIPT,
  LOT,
  practiceError,
  PRACTICE_RECORD_TYPES,
  PRODUCT,
  PRODUCT_GROUP,
  USAGE,
} from "@handijitcom/engine-practice-management";
import { z } from "zod";

import { cancelling, whyOf } from "../cancelled-money";
import type { CancelWork } from "../cancelled-money";
import type { ChargeRow, PracticeCharges } from "../charges";
import { needFile } from "../client";
import { day, discountInput, id, optionalText, reason } from "../input";
import { PAY_METHODS } from "../money";
import type { PracticeMoney } from "../money";
import { PRACTICE_TABLE } from "../schema";
import type { PracticeStock } from "../stock";
import { namesOf } from "../names";
import { WALK_IN, walkInFile } from "../walk-in";
import type { PracticeWorld } from "../world";
import { readOnly } from "./payments";

const { usage: USAGE_TYPE } = PRACTICE_RECORD_TYPES;
/** Ten thousandths of a unit. */
const quantity = z.number().int().min(1, "Miktarı yazın.").max(10_000_000_000);
const pct2 = z.number().int().min(0).max(10_000);
const price = z.number().int().min(0).max(100_000_000_000);

/** What is on hand of a product's lots, the first to expire first. */
const HELD = `COALESCE((SELECT SUM(b.quantity) FROM stock_balance b WHERE b.lot_key = t.id AND b.lot_key <> ''), 0)`;

const productsRecord = (
  { data, services: { products } }: PracticeWorld,
  { item }: PracticeStock
): RecordService => {
  const nextExpiry = data.db.prepare(
    `SELECT MIN(t.expires_on) AS day FROM stock_lot t WHERE t.product_id = ?
       AND t.deleted_at IS NULL AND ${HELD} > 0`
  );
  return productRecord(data, products, {
    kinds: ["stock"],
    codePrefix: "U-",
    priceIncludesVat: true,
    onHand: item.onHand as never,
    extra: {
      read: ({ exemptionCode, id: product, tracking }) => ({
        exemption: exemptionCode,
        track_lots: tracking === "lot",
        critical: item.view({ product }).critical,
        is_critical: item.view({ product }).belowCritical,
        next_expiry: (nextExpiry.get(product) as { day: string | null }).day,
      }),
      input: (draft, { value }) => ({
        ...draft,
        exemptionCode: value("exemption") as string | null,
        tracking: value("track_lots") === true ? "lot" : "none",
        expiryKind: value("track_lots") === true ? "use_by" : "none",
        issueRule: "fefo",
      }),
      save: (product, { values }) => {
        if (values["critical"] !== undefined)
          item.settings({ product, critical: values["critical"] as never });
      },
      filter: ({ critical }) =>
        critical === true ? item.belowCritical() : null,
    },
  }) as unknown as RecordService;
};

/** The practice's kinds of product; a new file begins with the usual ones. */
const groupRecord = ({
  data,
  operations,
  program,
  services: { products },
}: PracticeWorld): RecordService => {
  operations.transaction(() => {
    if (data.db.prepare("SELECT 1 FROM product_group").get() !== undefined)
      return;
    for (const name of program.lists.productGroups)
      products.groups.save({ id: null, parentId: null, name });
  });
  return {
    ...tableView(data, {
      table: PRODUCT_TABLES.group,
      select: `t.name AS name, (SELECT COUNT(*) FROM product_product p
        WHERE p.group_id = t.id AND p.deleted_at IS NULL) AS products`,
      search: "practice_fold(t.name)",
    }),
    save: ({ id: kept, version, values }, previous) =>
      products.groups.save({
        id: kept as never,
        ...(version === null ? {} : { version }),
        parentId: null,
        name: fieldOf(values, previous)("name") as string,
      }),
    remove: ({ id: gone }, previous) => {
      if ((previous["products"] as number) > 0)
        throw practiceError(
          "BLOCKED",
          "Bu türde ürün var; önce ürünlerin türünü değiştirin."
        );
      products.groups.remove(gone as never);
    },
  };
};

const lotRecord = ({ clock, data }: PracticeWorld): RecordService => {
  const status = (): string => {
    const today = clock.today();
    return `CASE WHEN t.expires_on < '${today}' THEN 'expired'
      WHEN t.expires_on <= '${addDays(today, 30)}' THEN 'soon'
      WHEN t.expires_on <= '${addDays(today, 90)}' THEN 'later' ELSE 'ok' END`;
  };
  return readOnly(
    tableView(data, {
      table: STOCK_TABLES.lot,
      joins: "JOIN product_product p ON p.id = t.product_id",
      select:
        () => `t.product_id AS product, t.lot_no AS lot_no, t.expires_on AS expires_on,
        ${HELD} AS on_hand, ${status()} AS lot_status${namesOf({ product: "t.product_id" })}`,
      where: `${HELD} <> 0`,
      search: "p.search || ' ' || practice_fold(t.lot_no)",
      sorts: { expires_on: "t.expires_on" },
      name: "p.name_sort",
      filters: {
        product: "t.product_id",
        status: (value) => inClause(status(), value),
      },
    }),
    "Lot mal kabulle girer, kullanımla çıkar."
  );
};

const receiptRecord = ({ data }: PracticeWorld): RecordService =>
  readOnly(
    tableView(data, {
      table: PRACTICE_TABLE.goods_receipt,
      joins: "LEFT JOIN party_account a ON a.id = t.supplier_account_id",
      select: `t.received_on AS received_on, a.name AS supplier, t.document_no AS document_no,
        t.total AS total, t.status AS receipt_status,
        (SELECT GROUP_CONCAT(DISTINCT p.name ORDER BY p.name) FROM stock_movement m
          JOIN product_variant v ON v.id = m.variant_id
          JOIN product_product p ON p.id = v.product_id WHERE m.source_type = 'practice.goods'
          AND m.source_id = t.id AND m.reverses_id IS NULL) AS products`,
      search: "COALESCE(a.search, '') || ' ' || practice_fold(t.document_no)",
      name: "t.created_at",
      sorts: { received_on: "t.received_on" },
      filters: { date: (value) => rangeClause("t.received_on", value) },
    }),
    "Mal kabul değiştirilmez; geri alıp yeniden yazın."
  );

const usageRecord = ({ data }: PracticeWorld): RecordService =>
  readOnly(
    tableView(data, {
      table: PRACTICE_TABLE.usage,
      joins: `JOIN product_product p ON p.id = t.product_id
        JOIN practice_client c ON c.id = t.client_id`,
      select: `t.used_on AS used_on,
        CASE c.source WHEN '${WALK_IN}' THEN NULL ELSE t.client_id END AS client, t.product_id AS product,
        t.quantity AS quantity, t.staff_id AS staff, t.status AS usage_status,
        (SELECT SUM(x.total) FROM practice_charge x WHERE x.source_type = 'practice.usage'
          AND x.source_id = t.id AND x.status = 'live' AND x.deleted_at IS NULL) AS total,
        (SELECT GROUP_CONCAT(DISTINCT l.lot_no ORDER BY l.lot_no) FROM stock_movement m
          JOIN stock_lot l ON l.id = m.lot_id
          WHERE m.source_type = 'practice.usage' AND m.source_id = t.id) AS lots${namesOf({ client: "t.client_id", product: "t.product_id", staff: "t.staff_id" })}`,
      search: `p.search || ' ' || ${clientSearchSql("c")} || ' ' || COALESCE((SELECT GROUP_CONCAT(practice_fold(l.lot_no), ' ')
        FROM stock_movement m JOIN stock_lot l ON l.id = m.lot_id
        WHERE m.source_type = 'practice.usage' AND m.source_id = t.id), '')`,
      name: "t.created_at",
      sorts: { used_on: "t.used_on" },
      filters: {
        client: "t.client_id",
        product: "t.product_id",
        date: (value) => rangeClause("t.used_on", value),
      },
    }),
    "Kullanım değiştirilmez; geri alıp yeniden yazın."
  );

/** `stock`: what is kept, what came, what was used and for whom, and until when it is good. */
const stockModule = (
  world: PracticeWorld,
  stock: PracticeStock,
  {
    cancelWork,
    charges,
    money,
  }: {
    readonly cancelWork: CancelWork;
    readonly charges: Pick<PracticeCharges, "ofSource" | "takeOff">;
    readonly money: Pick<PracticeMoney, "collect">;
  }
): OperationTable => {
  const { bridge, clock, data, hooks, operations } = world;
  const { item } = stock;
  const product = id.transform((value) => value as ProductId);

  hooks.fileUses.push(
    (clientId) =>
      data.db
        .prepare("SELECT 1 FROM practice_usage WHERE client_id = ? LIMIT 1")
        .get(clientId) !== undefined
  );

  return {
    ...bridge(PRODUCT, productsRecord(world, stock)),
    ...bridge(PRODUCT_GROUP, groupRecord(world)),
    ...bridge(LOT, lotRecord(world)),
    ...bridge(GOODS_RECEIPT, receiptRecord(world)),
    ...bridge(USAGE, usageRecord(world)),
    ...operationTable(operations, "stock", {
      "stock.item.view": operation({
        input: z.object({ product }),
        run: (input) => item.view(input),
      }),
      "stock.item.movements": operation({
        input: z.object({
          product,
          offset: z.number().int().min(0).default(0),
          limit: z.number().int().min(1).max(500).default(100),
        }),
        run: (input) => item.movements(input),
      }),
      "stock.item.itemLabel": operation({
        input: z.object({
          product,
          count: z.number().int().min(1).max(500).default(1),
          size: z.string().optional(),
        }),
        run: ({ size, ...input }) =>
          item.itemLabel({
            ...input,
            ...(size === undefined ? {} : { size: size as "40x30" }),
          }),
      }),
      "stock.item.enter": operation({
        input: z.object({
          product,
          quantity,
          note: z.string().trim().max(200).default(""),
        }),
        write: true,
        run: ({ quantity: entered, ...input }) =>
          item.enter({ ...input, quantity: entered as Qty4 }),
      }),
      "stock.item.settings": operation({
        input: z.object({
          product,
          critical: z.number().int().min(0).nullable(),
        }),
        write: true,
        run: (input) => {
          item.settings({ ...input, critical: input.critical as Qty4 | null });
          return { id: input.product };
        },
      }),
      "stock.recipe": operation({
        input: z.object({
          services: z
            .array(
              z.object({
                service: id,
                quantity: z.number().int().min(1).max(999).default(1),
              })
            )
            .max(50),
        }),
        run: ({ services }) => stock.recipe(services),
      }),
      "stock.consume": operation({
        input: z.object({
          client: id,
          encounter: id.nullable().default(null),
          staff: id.nullable().default(null),
          product: id,
          quantity,
          lot: id.nullable().default(null),
          /** What the client pays for one; null: it is part of the work. */
          price: price.nullable().default(null),
        }),
        write: true,
        run: (supply) => ({ id: stock.use({ ...supply, on: clock.today() }) }),
      }),
      /** What is sold at the desk: each line leaves the stock and is owed, or none does. */
      "stock.sell": operation({
        input: z.object({
          /** Null: whoever is not written down, who pays at once. */
          client: id.nullable(),
          lines: z
            .array(z.object({ product: id, quantity, price }))
            .min(1, "En az bir ürün ekleyin.")
            .max(100),
          discount: discountInput.default(null),
          method: z.enum(PAY_METHODS).optional(),
        }),
        write: true,
        run: ({ client, discount, lines, method }) => {
          const file = client ?? walkInFile(world);
          const usages = lines.map((line) =>
            stock.use({
              ...line,
              client: file,
              encounter: null,
              staff: null,
              on: clock.today(),
            })
          );
          const sold = (): ChargeRow[] =>
            usages.flatMap((usage) =>
              charges.ofSource({ type: USAGE_TYPE, id: usage })
            );
          if (discount !== null)
            charges.takeOff(
              sold().map((row) => row.id),
              discount
            );
          const total = sold().reduce((sum, row) => sum + row.client_share, 0);
          if (client !== null || total === 0) return { usages, payment: null };
          if (method === undefined)
            throw practiceError(
              "INVALID",
              "Kayıtsız müşteri peşin öder; ödeme şeklini seçin.",
              "method"
            );
          const { id: payment } = money.collect({
            account: needFile(world, file).account_id,
            amount: total,
            method,
          });
          return { usages, payment };
        },
      }),
      "stock.consume.reverse": operation({
        input: z.object({ usage: id, ...cancelling }),
        write: true,
        run: ({ usage, ...said }) =>
          cancelWork(
            needFile(world, stock.usage(usage).client_id).account_id,
            said,
            () => {
              stock.giveBack(usage, whyOf(said));
              return { id: usage };
            }
          ),
      }),
      "stock.receive": operation({
        input: z.object({
          supplier: id.nullable().default(null),
          on: day.optional(),
          documentNo: optionalText,
          note: optionalText,
          lines: z
            .array(
              z.object({
                product: id,
                quantity,
                unitPrice: price.nullable().default(null),
                lot: z.string().trim().max(60).default(""),
                expiresOn: day.nullable().default(null),
                /** The rate on the supplier's paper; null: the card's. */
                vatRate: pct2.nullable().default(null),
              })
            )
            .min(1, "En az bir ürün ekleyin.")
            .max(500),
          vatCorrections: z
            .array(
              z.object({
                rate: pct2,
                difference: z.number().int(),
                base: z.number().int(),
              })
            )
            .default([]),
        }),
        write: true,
        run: ({ on = clock.today(), vatCorrections, ...input }) => ({
          id: stock.receive({
            ...input,
            on,
            vatCorrections: vatCorrections as unknown as VatCorrection[],
          }),
        }),
      }),
      "stock.receive.open": operation({
        input: z.object({ receipt: id }),
        run: ({ receipt }) => {
          const row = stock.goods(receipt);
          return {
            id: row.id,
            on: row.received_on,
            supplier: row.supplier_account_id,
            documentNo: row.document_no,
            note: row.note,
            total: row.total,
            isReversed: row.status === "reversed",
            /** The VAT in its prices by rate; none for one written before it was kept. */
            vatRates: data.db
              .prepare(
                `SELECT rate, amount FROM practice_goods_vat
                 WHERE goods_receipt_id = ? AND deleted_at IS NULL ORDER BY rate`
              )
              .all(receipt),
            lines: data.db
              .prepare(
                `SELECT p.id AS product, p.name AS name, m.quantity AS quantity,
                   m.unit_cost AS unitCost, l.lot_no AS lotNo, l.expires_on AS expiresOn
                 FROM stock_movement m JOIN product_variant v ON v.id = m.variant_id
                 JOIN product_product p ON p.id = v.product_id
                 LEFT JOIN stock_lot l ON l.id = m.lot_id
                 WHERE m.source_type = 'practice.goods' AND m.source_id = ? AND m.reverses_id IS NULL
                 ORDER BY m.created_at, m.id`
              )
              .all(receipt),
          };
        },
      }),
      "stock.receive.reverse": operation({
        input: z.object({ receipt: id, reason }),
        write: true,
        run: ({ receipt, reason: why }) => {
          stock.takeBackGoods(receipt, why);
          return { id: receipt };
        },
      }),
      "stock.count.sheet": operation({
        input: z.object({
          search: z.string().max(200).default(""),
          limit: z.number().int().min(1).max(500).default(200),
          offset: z.number().int().min(0).default(0),
        }),
        run: (input) => stock.sheet(input),
      }),
      "stock.count": operation({
        input: z.object({
          lines: z
            .array(
              z.object({
                product: id,
                lot: id.nullable().default(null),
                counted: z.number().int().min(0).max(10_000_000_000),
              })
            )
            .min(1, "En az bir ürün sayın.")
            .max(2000),
        }),
        write: true,
        run: ({ lines }) => ({ differences: stock.count(lines) }),
      }),
      "stock.discard": operation({
        input: z.object({
          product: id,
          lot: id.nullable().default(null),
          quantity,
          reason,
        }),
        write: true,
        run: (input) => {
          stock.discard(input);
          return { product: input.product };
        },
      }),
    }),
  };
};

export { stockModule };
