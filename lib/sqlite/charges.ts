import type { Row } from "@handijitcom/data";
import { createStore } from "@handijitcom/data/sqlite";
import { addDays } from "@handijitcom/date";
import { rescale } from "@handijitcom/decimal";
import type { Kurus, Pct2 } from "@handijitcom/decimal";
import type { AccountId, OpenDebt } from "@handijitcom/domain-party";
import type { Discount } from "@handijitcom/app-kit";
import type { WholeDiscount } from "@handijitcom/engine-practice-management";
import {
  discountOf,
  practiceError,
  PRACTICE_RECORD_TYPES,
  spreadDiscount,
} from "@handijitcom/engine-practice-management";

import { needFile } from "./client";
import type { ChargeTerms, ListedPrice } from "./hooks";
import type { PracticePrices } from "./modules/services";
import { cardOf } from "./names";
import { PRACTICE_TABLE } from "./schema";
import type { PracticeWorld } from "./world";

/**
 * What is still open of the charge `row` in SQL: on both of its accounts, or the `person`'s or the
 * `institution`'s own. One who pays both parts since a merge is asked for the whole.
 */
const openSql = (row: string, whose?: "institution" | "person"): string => {
  const theirs = `m.account_id IS ${row}.institution_account_id
      AND ${row}.institution_account_id <> ${row}.payer_account_id`;
  const of =
    whose === undefined
      ? ""
      : ` AND ${whose === "person" ? "NOT " : ""}(${theirs})`;
  return `COALESCE((SELECT SUM(o.open_amount) FROM party_movement m
    JOIN party_open_item o ON o.movement_id = m.id
    WHERE m.source_type = '${CHARGE_TYPE}' AND m.source_id = ${row}.id AND m.side = 'debit'${of}), 0)`;
};

/** All that is taken off a charge, as it was said; a line's own beside it makes it an amount. */
const discountSaid = (
  row: Pick<ChargeRow, "discount" | "whole_discount" | "whole_rate">
): Discount | null =>
  row.discount === 0
    ? null
    : row.whole_rate !== null && ownDiscount(row) === 0
      ? { rate: row.whole_rate as Pct2 }
      : { amount: row.discount as Kurus };

/** A discount of several works as each one's part; refused when it is more than they cost. */
const sharesOf = (
  costs: readonly number[],
  discount: Discount | null
): readonly (WholeDiscount | null)[] => {
  if (discount === null) return costs.map(() => null);
  if ("rate" in discount)
    return costs.map(() => ({ rate: discount.rate, amount: 0 }));
  if (discount.amount > costs.reduce((sum, cost) => sum + cost, 0))
    throw practiceError(
      "INVALID",
      "İskonto toplamdan büyük olamaz.",
      "discount"
    );
  return spreadDiscount(discount.amount, costs).map((amount) => ({
    rate: null,
    amount,
  }));
};

const CHARGE_TYPE = PRACTICE_RECORD_TYPES.charge;
/** Work charged by hand, or by a sector for its own record. */
const MANUAL_SALE = "practice.sale";

/** `practice_charge` as the engine reads it. */
type ChargeRow = {
  readonly id: string;
  readonly version: number;
  readonly client_id: string;
  readonly payer_account_id: string;
  readonly institution_account_id: string | null;
  readonly product_id: string;
  readonly charged_on: string;
  readonly quantity: number;
  readonly unit_price: number;
  readonly discount: number;
  readonly vat_rate: number;
  readonly total: number;
  readonly institution_share: number;
  readonly client_share: number;
  readonly source_type: string;
  readonly source_id: string;
  readonly staff_id: string | null;
  readonly external_no: string;
  readonly status: "cancelled" | "live";
  readonly created_at: string;
  readonly plan_id: string | null;
  readonly planned_share: number;
  /** What a package cost before it was given up. */
  readonly full_total: number | null;
  /** What of `discount` was taken off the whole work, and the share it was said as. */
  readonly whole_discount: number | null;
  readonly whole_rate: number | null;
};
/** What was taken off a charge by itself, and off the whole work it is of. */
const ownDiscount = (
  row: Pick<ChargeRow, "discount" | "whole_discount">
): number => row.discount - (row.whole_discount ?? 0);
const wholeDiscount = ({
  whole_discount: amount,
  whole_rate: rate,
}: Pick<ChargeRow, "whole_discount" | "whole_rate">): WholeDiscount | null =>
  amount === null ? null : { rate, amount };

/** What a day adds up of a charge. */
const DAY_SUMS = [
  "quantity",
  "discount",
  "institution_share",
  "client_share",
  "total",
] as const;

type ChargeSource = { readonly type: string; readonly id: string };

type ChargeInput = {
  readonly client: string;
  /** A service, a package or a product, by its card. */
  readonly product: string;
  readonly on: string;
  readonly quantity?: number;
  /** In kuruş, for one, VAT included; the institution's list or the card when it is not said. */
  readonly price?: number | null | undefined;
  /** The list's price it had before, kept while the same institution, or nobody, pays. */
  readonly listed?: ListedPrice | undefined;
  readonly discount?: number | undefined;
  /** Off the whole work, after the line's own discount. */
  readonly whole?: WholeDiscount | null | undefined;
  readonly source: ChargeSource;
  readonly staff?: string | null | undefined;
  /** The day its price and its policy are of, when it is not the day it is written on. */
  readonly pricedOn?: string | undefined;
  /** Who pays a part of it; default the policy in force that day. Null: nobody does. */
  readonly institution?: string | null | undefined;
  /** Whether the institution pays all of it (a session its report gave). Default its rule says. */
  readonly isInstitutions?: boolean | undefined;
  /** The practice's own rule (`billing.dueDays`) when it is not said. */
  readonly dueOn?: string | null | undefined;
  /** It waits for no day, whatever the rule says. */
  readonly isDateless?: boolean | undefined;
};

type PracticeCharges = {
  readonly get: (id: string) => ChargeRow;
  /**
   * What was agreed of a charge by hand: its price, its discount, its payer and its day where they
   * are not what the lists and the rules would write now.
   */
  readonly termsOf: (
    row: ChargeRow,
    pricedOn: string
  ) => ChargeTerms & { readonly price?: number };
  /** Whether nothing holds a charge as it is: no invoice, no payment plan. */
  readonly isFree: (row: ChargeRow) => boolean;
  /** The live charges of a source. */
  readonly ofSource: (source: ChargeSource) => readonly ChargeRow[];
  /** The last charge of a card that was taken back from a source; undefined when none was. */
  readonly lastTaken: (
    source: ChargeSource,
    product: string
  ) => ChargeRow | undefined;
  /** Writes a charge and the debts of whoever owes it. */
  readonly post: (input: ChargeInput) => string;
  /** Changes what is charged, or who pays a part of it; the debts follow. */
  readonly change: (
    id: string,
    patch: {
      readonly price?: number | undefined;
      readonly quantity?: number | undefined;
      /** All that is taken off: what was said of the whole work goes with it. */
      readonly discount?: number | undefined;
      /** Off the whole work, beside the charge's own discount; null: nothing any more. */
      readonly whole?: WholeDiscount | null | undefined;
      readonly institution?: string | null | undefined;
      /** What it cost before it was brought down, to be put back; null: it is back. */
      readonly fullTotal?: number | null;
    }
  ) => void;
  /** Says who did it: from today on, for a day gone by keeps whom it named. */
  readonly reassign: (row: ChargeRow, staff: string) => void;
  /** What the client would owe of a line charged today. */
  readonly clientShareOf: (
    line: Pick<ChargeInput, "client" | "product"> & {
      readonly quantity: number;
      readonly price: number;
      readonly discount: number;
    }
  ) => number;
  /**
   * Takes so much off the whole of these charges, in the place of what was taken off them before;
   * null: nothing any more. An amount is shared by what each costs. `isBeside`: what was taken off
   * a line by itself stays beside it.
   */
  readonly takeOff: (
    ids: readonly string[],
    discount: Discount | null,
    options?: { readonly isBeside?: boolean }
  ) => void;
  /**
   * Writes a charge anew as its work was agreed again, or takes it back (null). It answers by how
   * much what a payment plan carries of it changed.
   */
  readonly agree: (
    row: ChargeRow,
    line: {
      readonly quantity: number;
      readonly price: number;
      readonly discount: number;
      readonly whole?: WholeDiscount | null;
    } | null
  ) => number;
  /** Moves so much of the client's share to a payment plan, or all of it back (null). */
  readonly plan: (id: string, plan: string | null, share?: number) => void;
  /** The live debts of a charge on an account: two where a merge joined both who paid a part. */
  readonly debtsOn: (charge: string, account: string) => readonly OpenDebt[];
  /** What of the client's share is still open on its account. */
  readonly openShare: (row: ChargeRow) => number;
  /** Takes a charge back: nobody owes it, and what was paid of it pays the next debt. */
  readonly cancel: (id: string, reason: string) => void;
  /** Puts back what `cancel` took from a source: owed again from today, by its own payment day. */
  readonly revive: (source: ChargeSource) => void;
  /** What of a file's work nobody has paid on an account that is not its any more. */
  readonly left: (clientId: string) => readonly ChargeRow[];
  /** Whoever answers for the file now owes it from today on. */
  readonly follow: (row: ChargeRow) => void;
  /** The institution whose policy covers the file on a day; the newest one of several. */
  readonly institutionOn: (clientId: string, on: string) => string | null;
};

const createCharges = (
  world: PracticeWorld,
  prices: PracticePrices
): PracticeCharges => {
  const { clock, data, services, settings } = world;
  const { ledger } = services.party;
  const table = createStore(data, PRACTICE_TABLE.charge);
  const days = createStore(data, PRACTICE_TABLE.charge_day);
  const isService = data.db.prepare(
    "SELECT 1 FROM practice_service WHERE id = ?"
  );
  const policy = data.db.prepare(
    `SELECT institution_account_id AS institution, created_at AS writtenAt FROM practice_coverage
     WHERE client_id = ?1 AND deleted_at IS NULL
       AND COALESCE(valid_from, ?2) <= ?2 AND COALESCE(valid_to, ?2) >= ?2
     ORDER BY created_at DESC, id DESC LIMIT 1`
  );

  /**
   * The last payment day a charge had, whether it is owed now or not. The charge's movement is read
   * first (CROSS JOIN keeps the order): the newest day would be looked for among everyone's.
   */
  const lastDue = data.db.prepare(
    `SELECT d.due_on AS day FROM party_movement m CROSS JOIN party_item_due d ON d.movement_id = m.id
     WHERE m.source_type = '${CHARGE_TYPE}' AND m.source_id = ?
     ORDER BY d.updated_at DESC, d.id DESC LIMIT 1`
  );

  const rowOf = (row: Row | undefined): ChargeRow => {
    if (row === undefined)
      throw practiceError("NOT_FOUND", "Ücret satırı bulunamadı.");
    return row as unknown as ChargeRow;
  };
  const get: PracticeCharges["get"] = (id) => rowOf(table.get(id));
  const needLive = (id: string): ChargeRow => {
    const row = get(id);
    if (row.status !== "live")
      throw practiceError("WRONG_STATUS", "Bu ücret iptal edilmiş.");
    return row;
  };
  const { invoices } = services;
  const papersOf = (row: ChargeRow) =>
    invoices.liveInvoices({ origin: { type: CHARGE_TYPE, id: row.id } });
  /** What was invoiced stands until it is taken back; its charge does not move under it. */
  const needUninvoiced = (row: ChargeRow): ChargeRow => {
    const [paper] = papersOf(row);
    if (paper !== undefined)
      throw practiceError(
        "WRONG_STATUS",
        paper.finalizedAt === null
          ? "Bu ücretin fatura taslağı var; önce taslağı silin."
          : "Bu ücretin faturası kesildi; önce faturayı iptal edin."
      );
    return row;
  };
  /** So does what was agreed to be paid in instalments. */
  const needFree = (row: ChargeRow): ChargeRow => {
    if (row.plan_id !== null)
      throw practiceError(
        "WRONG_STATUS",
        "Bu ücret ödeme planına bağlandı; önce ödeme planını iptal edin."
      );
    return needUninvoiced(row);
  };
  const institutionOn: PracticeCharges["institutionOn"] = (clientId, on) =>
    (policy.get(clientId, on) as { institution: string } | undefined)
      ?.institution ?? null;

  /** The amounts of a line; whoever pays them is the rule's and the payer's to say. */
  const amountsOf = ({
    product,
    quantity,
    price,
    discount: own,
    whole = null,
    institution,
    isInstitutions,
  }: {
    readonly product: string;
    readonly quantity: number;
    readonly price: number;
    readonly discount: number;
    readonly whole?: WholeDiscount | null | undefined;
    readonly institution: string | null;
    readonly isInstitutions: boolean;
  }) => {
    if (own > price * quantity)
      throw practiceError(
        "INVALID",
        "İskonto tutardan büyük olamaz.",
        "discount"
      );
    const taken =
      whole === null ? 0 : discountOf(price * quantity - own, whole);
    const discount = own + taken;
    const total = price * quantity - discount;
    const share =
      institution === null || isService.get(product) === undefined
        ? 0
        : isInstitutions
          ? total
          : prices.shareOf({ service: product, institution, total, quantity });
    return {
      quantity: quantity * 10_000,
      unit_price: rescale(price, 2, 4),
      discount,
      whole_discount: whole === null ? null : taken,
      whole_rate: whole?.rate ?? null,
      total,
      // A policy that pays nothing of it is no party to it.
      institution_account_id: share === 0 ? null : institution,
      institution_share: share,
      client_share: total - share,
    };
  };

  const debtsOn: PracticeCharges["debtsOn"] = (charge, account) =>
    ledger
      .sourceDebts({ sourceType: CHARGE_TYPE, sourceId: charge })
      .filter(({ movement }) => movement.accountId === account);

  /** Adds a charge to what a day wrote of it, or takes it from there. */
  const writeDay = (row: ChargeRow, sign: -1 | 1, on: string): void => {
    const { institution_account_id: institution, staff_id: staff } = row;
    const [known] = days.list({
      where:
        "charge_id = ? AND changed_on = ? AND institution_account_id IS ? AND staff_id IS ?",
      params: [row.id, on, institution, staff],
    });
    const sumOf = (column: (typeof DAY_SUMS)[number]): number =>
      ((known?.[column] ?? 0) as number) + sign * row[column];
    const sums = Object.fromEntries(
      DAY_SUMS.map((column) => [column, sumOf(column)])
    );
    if (known === undefined)
      days.insert({
        charge_id: row.id,
        changed_on: on,
        institution_account_id: institution,
        staff_id: staff,
        ...sums,
      });
    else days.update(known["id"] as string, known["version"] as number, sums);
  };

  /** The debts of a charge, each on its payer's account; none for one taken back. */
  const settle = (row: ChargeRow, dueOn?: string): void => {
    const debts = new Map<AccountId, never>();
    const owe = (account: string, amount: number): void => {
      debts.set(
        account as AccountId,
        ((debts.get(account as AccountId) ?? 0) + amount) as never
      );
    };
    if (row.status === "live") {
      owe(row.payer_account_id, row.client_share - row.planned_share);
      if (row.institution_account_id !== null)
        owe(row.institution_account_id, row.institution_share);
    }
    ledger.setSourceDebts({
      sourceType: CHARGE_TYPE,
      sourceId: row.id,
      date: row.charged_on,
      debts,
      // What was owed on the days before stays; the difference is today's.
      reversedOn: clock.today(),
    });
    if (dueOn !== undefined && row.client_share > 0) {
      // What an advance has paid already waits for no day.
      for (const { movement } of debtsOn(row.id, row.payer_account_id))
        if (movement.openAmount > 0)
          ledger.setDue({ movementId: movement.id, dueOn } as never);
    }
  };

  const dueByRule = (on: string): string =>
    addDays(on, settings.read("billing.dueDays") as number);

  const post: PracticeCharges["post"] = ({
    client,
    product,
    on,
    quantity = 1,
    price = null,
    listed,
    discount = 0,
    whole,
    source,
    staff = null,
    pricedOn = on,
    institution = institutionOn(client, pricedOn),
    isInstitutions = false,
    dueOn,
    isDateless = false,
  }) => {
    const file = needFile(world, client);
    const card = cardOf(world, product);
    const row = table.insert({
      client_id: client,
      payer_account_id: file.account_id,
      product_id: product,
      charged_on: on,
      // As it is today: a rate changed later leaves what was charged.
      vat_rate: card.vat.sale.rate,
      source_type: source.type,
      source_id: source.id,
      staff_id: staff,
      ...amountsOf({
        product,
        quantity,
        discount,
        whole,
        institution,
        isInstitutions,
        price:
          price ??
          (listed?.institution === institution
            ? listed.price
            : prices.priceOf({
                service: product,
                institution,
                date: pricedOn,
              })),
      }),
    });
    writeDay(rowOf(row), 1, on);
    settle(rowOf(row), isDateless ? undefined : (dueOn ?? dueByRule(on)));
    return row["id"] as string;
  };

  const termsOf: PracticeCharges["termsOf"] = (row, pricedOn) => {
    const { institution_account_id: institution } = row;
    const price = rescale(row.unit_price, 4, 2);
    const quantity = row.quantity / 10_000;
    const covering = policy.get(row.client_id, pricedOn) as
      { institution: string; writtenAt: string } | undefined;
    const isTakenOff =
      institution === null &&
      covering !== undefined &&
      covering.writtenAt <= row.created_at &&
      amountsOf({
        product: row.product_id,
        quantity,
        price,
        discount: ownDiscount(row),
        whole: wholeDiscount(row),
        institution: covering.institution,
        isInstitutions: false,
      }).institution_share > 0;
    const [debt] = debtsOn(row.id, row.payer_account_id);
    const dueOn = debt?.dueOn;
    const isCovered =
      covering !== undefined && covering.writtenAt <= row.created_at;
    return {
      ...(price ===
      prices.priceOf({ service: row.product_id, institution, date: pricedOn })
        ? {
            listed: {
              price,
              institution:
                institution ??
                (isCovered && !isTakenOff ? covering.institution : null),
            },
          }
        : { price }),
      ...(ownDiscount(row) === 0 ? {} : { discount: ownDiscount(row) }),
      ...(isTakenOff ||
      (institution !== null && institution !== covering?.institution)
        ? { institution }
        : {}),
      ...(dueOn === undefined || dueOn === dueByRule(row.charged_on)
        ? {}
        : { dueOn }),
    };
  };

  const openShare: PracticeCharges["openShare"] = (row) =>
    // The institution's part may be on the same account since a merge; it is not the client's.
    Math.min(
      row.client_share,
      debtsOn(row.id, row.payer_account_id).reduce(
        (sum, { movement }) => sum + movement.openAmount,
        0
      )
    );

  const change: PracticeCharges["change"] = (id, patch) => {
    const row = needFree(needLive(id));
    const changed = rowOf(
      table.update(id, row.version, {
        ...(patch.fullTotal === undefined
          ? {}
          : { full_total: patch.fullTotal }),
        ...amountsOf({
          product: row.product_id,
          quantity: patch.quantity ?? row.quantity / 10_000,
          price: patch.price ?? rescale(row.unit_price, 4, 2),
          discount: patch.discount ?? ownDiscount(row),
          whole:
            patch.whole === undefined
              ? patch.discount === undefined
                ? wholeDiscount(row)
                : null
              : patch.whole,
          institution:
            patch.institution === undefined
              ? row.institution_account_id
              : patch.institution,
          // What it paid whole it goes on paying whole, until another one is named.
          isInstitutions:
            patch.institution === undefined &&
            row.institution_share > 0 &&
            row.client_share === 0,
        }),
      })
    );
    writeDay(row, -1, clock.today());
    writeDay(changed, 1, clock.today());
    settle(changed);
  };

  const takeOff: PracticeCharges["takeOff"] = (
    ids,
    discount,
    { isBeside = false } = {}
  ) => {
    const costs = ids.map((id) => {
      const row = needFree(needLive(id));
      const cost = Math.round((row.unit_price * row.quantity) / 1_000_000);
      return isBeside ? cost - ownDiscount(row) : cost;
    });
    const shares = sharesOf(costs, discount);
    for (const [index, id] of ids.entries())
      change(id, {
        ...(isBeside ? {} : { discount: 0 }),
        whole: shares[index] ?? null,
      });
  };

  const agree: PracticeCharges["agree"] = (row, line) => {
    needUninvoiced(row);
    const amounts =
      line === null
        ? null
        : amountsOf({
            ...line,
            product: row.product_id,
            institution: row.institution_account_id,
            isInstitutions: row.institution_share > 0 && row.client_share === 0,
          });
    if (amounts !== null && amounts.total === row.total) return 0;
    const planned =
      amounts === null
        ? 0
        : Math.max(
            0,
            row.planned_share + amounts.client_share - row.client_share
          );
    const changed = rowOf(
      table.update(row.id, row.version, {
        ...(amounts ?? { status: "cancelled", plan_id: null }),
        planned_share: planned,
      })
    );
    writeDay(row, -1, clock.today());
    if (amounts !== null) writeDay(changed, 1, clock.today());
    settle(changed);
    return planned - row.planned_share;
  };

  const reassign: PracticeCharges["reassign"] = (row, staff) => {
    if (row.staff_id === staff) return;
    writeDay(row, -1, clock.today());
    writeDay(
      rowOf(table.update(row.id, row.version, { staff_id: staff })),
      1,
      clock.today()
    );
  };

  const isFree: PracticeCharges["isFree"] = (row) =>
    row.plan_id === null && papersOf(row).length === 0;

  return {
    get,
    isFree,
    left: (clientId) =>
      (
        table.list({
          where:
            "client_id = ? AND payer_account_id <> ? AND status = 'live' AND client_share > 0",
          params: [clientId, needFile(world, clientId).account_id],
          orderBy: "charged_on, id",
        }) as unknown as ChargeRow[]
      ).filter((row) => isFree(row) && openShare(row) === row.client_share),
    follow: (row) => {
      const due = lastDue.get(row.id) as { day: string } | undefined;
      settle(
        rowOf(
          table.update(row.id, row.version, {
            payer_account_id: needFile(world, row.client_id).account_id,
          })
        ),
        due?.day
      );
    },
    ofSource: ({ type, id }) =>
      table.list({
        where: "source_type = ? AND source_id = ? AND status = 'live'",
        params: [type, id],
      }) as unknown as ChargeRow[],
    lastTaken: ({ type, id }, product) =>
      table.list({
        where:
          "source_type = ? AND source_id = ? AND product_id = ? AND status = 'cancelled'",
        params: [type, id, product],
        orderBy: "updated_at DESC, id DESC",
        limit: 1,
      })[0] as unknown as ChargeRow | undefined,
    termsOf,
    post,
    change,
    takeOff,
    agree,
    reassign,
    debtsOn,
    openShare,
    clientShareOf: ({ client, ...line }) =>
      amountsOf({
        ...line,
        institution: institutionOn(client, clock.today()),
        isInstitutions: false,
      }).client_share,
    plan: (id, plan, share = 0) => {
      const row = needLive(id);
      settle(
        rowOf(
          table.update(id, row.version, {
            plan_id: plan,
            planned_share: share,
          })
        )
      );
    },
    cancel: (id, reason) => {
      const row = needFree(needLive(id));
      writeDay(row, -1, clock.today());
      settle(
        rowOf(
          table.update(id, row.version, { status: "cancelled" }, { reason })
        )
      );
    },
    revive: ({ type, id }) => {
      for (const { id: charge, version } of table.list({
        where: "source_type = ? AND source_id = ? AND status = 'cancelled'",
        params: [type, id],
      }) as unknown as ChargeRow[]) {
        const row = rowOf(table.update(charge, version, { status: "live" }));
        writeDay(row, 1, clock.today());
        const due = lastDue.get(charge) as { day: string } | undefined;
        settle(row, due?.day);
      }
    },
    institutionOn,
  };
};

export type { ChargeInput, ChargeRow, ChargeSource, PracticeCharges };
export { discountSaid, openSql, ownDiscount, wholeDiscount };
export { CHARGE_TYPE, MANUAL_SALE, createCharges };
