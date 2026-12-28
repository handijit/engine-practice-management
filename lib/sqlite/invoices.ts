import type { Discount } from "@handijitcom/app-kit";
import { createStore } from "@handijitcom/data/sqlite";
import type { Kurus, Price4, Qty4 } from "@handijitcom/decimal";
import { rescale } from "@handijitcom/decimal";
import { SALES_INVOICE_TYPES } from "@handijitcom/domain-commercial-document";
import type {
  CommercialDocument,
  LineInput,
} from "@handijitcom/domain-commercial-document";
import type { ContactId } from "@handijitcom/domain-party";
import {
  practiceError,
  PRACTICE_RECORD_TYPES,
} from "@handijitcom/engine-practice-management";

import { ownDiscount } from "./charges";
import type { ChargeRow, PracticeCharges } from "./charges";
import { cardOf } from "./names";
import { paperDiscount } from "./paper-discount";
import { PRACTICE_TABLE } from "./schema";
import { OF_CLIENT } from "./draft-names";
import type { PracticeWorld } from "./world";

const [SALES_INVOICE] = SALES_INVOICE_TYPES;
const { charge: CHARGE_TYPE } = PRACTICE_RECORD_TYPES;
const ONE = 10_000 as Qty4;
/** GİB's code of "adet". */
const PIECE = "C62";

/** An invoice as its payer is asked of it. */
type Paper = { readonly id: string; readonly accountId: string | null };

type PracticeInvoices = {
  /** Whose debt an invoice is of: whom it is made out to, unless somebody else was chosen. */
  readonly payerOf: (invoice: Paper) => string;
  /** Whether an account's part of a charge has an invoice, whoever it is made out to. */
  readonly isInvoiced: (charge: string, account?: string) => boolean;
  readonly need: (id: string) => CommercialDocument;
  /** The charges an invoice or a return was written from. */
  readonly chargesOf: (document: CommercialDocument) => readonly ChargeRow[];
  /** What is still open of an invoice's charges for the one who pays them. */
  readonly openOf: (document: CommercialDocument) => number;
  /**
   * A draft of what the account owes of the charges: its own part of each. Made out to another
   * card when one is named; the debt and what is paid stay with the account.
   */
  readonly draft: (
    account: string,
    charges: readonly string[],
    recipient?: string | null
  ) => CommercialDocument;
  /**
   * Takes back an invoice that was written wrong: it stays with its number, and the charges, their
   * debts and what was paid of them stay as they are, to be invoiced again.
   */
  readonly cancel: (invoice: string) => CommercialDocument;
  /**
   * Gives an issued invoice back, whole or for some of its charges. The invoice never wrote the
   * debt, so the return does not take it off: the charge does, once no invoice of it is left.
   */
  readonly giveBack: (
    invoice: string,
    options: {
      readonly charges: readonly string[] | null;
      readonly reason: string;
    }
  ) => { readonly document: CommercialDocument; readonly cancelled: number };
  /** The part of a charge an account owes; 0 when it is not its payer. */
  readonly partOf: (row: ChargeRow, account: string) => number;
};

/** The sales invoices (ORTAK section 13): the paper of charges that are already owed. */
const createInvoices = (
  { clock, data, services }: Pick<PracticeWorld, "clock" | "data" | "services">,
  charges: PracticeCharges
): PracticeInvoices => {
  const { billingSchedule, documents, invoices, party } = services;
  const nameOf = data.db.prepare(
    "SELECT display_name AS name FROM practice_client WHERE id = ?"
  );

  const need: PracticeInvoices["need"] = (id) => {
    const document = documents.get(id);
    if (
      document === null ||
      !(SALES_INVOICE_TYPES as readonly string[]).includes(document.type)
    )
      throw practiceError("NOT_FOUND", "Fatura bulunamadı.");
    return document;
  };
  /** An issued invoice nobody took back; a return is not one. */
  const isStanding = (document: CommercialDocument): boolean =>
    document.type === SALES_INVOICE &&
    document.finalizedAt !== null &&
    document.status !== "cancelled" &&
    document.status !== "rejected";
  const partOf: PracticeInvoices["partOf"] = (row, account) =>
    (account === row.payer_account_id ? row.client_share : 0) +
    (account === row.institution_account_id ? row.institution_share : 0);
  const payers = createStore(data, PRACTICE_TABLE.invoice_payer);
  const payerRow = data.db.prepare(
    `SELECT account_id AS account FROM ${PRACTICE_TABLE.invoice_payer.name}
     WHERE document_id = ? AND deleted_at IS NULL`
  );
  const payerOf: PracticeInvoices["payerOf"] = ({ id, accountId }) =>
    (payerRow.get(id) as { account: string } | undefined)?.account ??
    (accountId as string);
  const isInvoiced: PracticeInvoices["isInvoiced"] = (charge, account) =>
    invoices
      .liveInvoices({ origin: { type: CHARGE_TYPE, id: charge } })
      .some((invoice) => account === undefined || payerOf(invoice) === account);
  /** The account of the card an invoice is made out to; one is opened for a relative or a firm. */
  const accountOf = (contact: string): string => {
    const card = party.contacts.get(contact as ContactId);
    if (card === null)
      throw practiceError("NOT_FOUND", "Alıcı bulunamadı.", "recipient");
    return party.accounts.ensure(card.id).id;
  };

  /** What the invoice takes off under its lines, when it is of whole works. */
  const discountUnder = (
    rows: readonly ChargeRow[],
    account: string
  ): Discount | null =>
    rows.every((row) => partOf(row, account) === row.total)
      ? paperDiscount(
          rows.map((row) => ({
            base: row.total + (row.whole_discount ?? 0),
            whole: row.whole_discount ?? 0,
            rate: row.whole_rate,
          }))
        )
      : null;

  const lineOf = (
    row: ChargeRow,
    account: string,
    isUnder: boolean
  ): LineInput => {
    const card = cardOf({ data, services }, row.product_id);
    const part = partOf(row, account);
    const isWhole = part === row.total;
    // An institution's invoice says whose work each line is.
    const { name } = nameOf.get(row.client_id) as { name: string };
    return {
      item: { type: "product.product", id: row.product_id },
      description:
        account === row.institution_account_id
          ? `${card.name}${OF_CLIENT}${name}`
          : card.name,
      unitCode: PIECE,
      vatRate: row.vat_rate as never,
      exemptionCode: row.vat_rate === 0 ? card.vat.sale.exemptionCode : null,
      origin: { type: CHARGE_TYPE, id: row.id },
      ...(isWhole
        ? {
            quantity: row.quantity as Qty4,
            unitPrice: row.unit_price as Price4,
            discountAmount: (isUnder
              ? ownDiscount(row)
              : row.discount) as Kurus,
          }
        : { quantity: ONE, unitPrice: rescale(part, 2, 4) as Price4 }),
    };
  };

  const chargesOf: PracticeInvoices["chargesOf"] = ({ lines }) =>
    lines.map(({ origin }) => charges.get((origin as { id: string }).id));

  return {
    need,
    payerOf,
    isInvoiced,
    partOf,
    chargesOf,
    openOf: (document) => {
      const account = payerOf(document);
      const rows = chargesOf(document);
      const planned = new Map<string, number>();
      let open = 0;
      for (const row of rows) {
        const debt = party.ledger.findSourceDebt({
          accountId: account as never,
          sourceType: CHARGE_TYPE,
          sourceId: row.id,
        });
        open += debt?.openAmount ?? 0;
        if (row.plan_id !== null && account === row.payer_account_id)
          planned.set(
            row.plan_id,
            (planned.get(row.plan_id) ?? 0) + row.planned_share
          );
      }
      for (const [plan, share] of planned)
        open += Math.min(
          share,
          billingSchedule.getPlanStanding(plan as never, {
            asOf: clock.today(),
          }).open
        );
      return Math.min(open, document.totals.payable);
    },
    draft: (account, chosen, recipient = null) => {
      const rows = chosen.map((id) => charges.get(id));
      for (const row of rows) {
        if (row.status !== "live" || partOf(row, account) === 0)
          throw practiceError(
            "WRONG_STATUS",
            "Seçilen ücretlerden biri başkasının ya da iptal edilmiş."
          );
        if (isInvoiced(row.id, account))
          throw practiceError(
            "CONFLICT",
            "Seçilen ücretlerden birinin faturası zaten var."
          );
      }
      const madeOutTo = recipient === null ? account : accountOf(recipient);
      const documentDiscount = discountUnder(rows, account);
      const document = documents.createDraft({
        type: SALES_INVOICE,
        date: clock.today(),
        accountId: madeOutTo,
        pricesIncludeVat: true,
        documentDiscount,
        lines: rows.map((row) =>
          lineOf(row, account, documentDiscount !== null)
        ),
      });
      if (madeOutTo !== account)
        payers.insert({ document_id: document.id, account_id: account });
      return document;
    },
    cancel: (id) => {
      const invoice = need(id);
      if (!isStanding(invoice))
        throw practiceError(
          "WRONG_STATUS",
          invoice.status === "cancelled"
            ? "Bu fatura zaten iptal edilmiş."
            : "Yalnız kesilmiş satış faturası iptal edilir."
        );
      if (invoices.returnState(id) !== "none")
        throw practiceError(
          "WRONG_STATUS",
          "Bu faturanın iade faturası var; artık iptal edilmez."
        );
      return documents.cancel(id, {
        reason: "Fatura iptal edildi",
        // The file's day never goes back, so it is never before the invoice's own.
        date: clock.today(),
      });
    },
    giveBack: (id, { charges: chosen, reason }) => {
      const invoice = need(id);
      if (!isStanding(invoice))
        throw practiceError(
          "WRONG_STATUS",
          "Yalnız kesilmiş fatura iade edilir."
        );
      const left = documents
        .remaining(id, SALES_INVOICE_TYPES[1])
        .filter(({ remaining }) => Number(remaining) > 0);
      const originOf = new Map(
        invoice.lines.map((line) => [
          line.id,
          (line.origin as { id: string }).id,
        ])
      );
      const taken = left.filter(
        ({ lineId }) =>
          chosen === null || chosen.includes(originOf.get(lineId) as string)
      );
      if (taken.length === 0)
        throw practiceError(
          "WRONG_STATUS",
          "Bu faturada iade edilecek satır yok."
        );
      const draft = invoices.returnDraft(id, {
        date: clock.today(),
        note: reason,
        lines: taken.map(({ lineId, remaining }) => ({
          line: lineId,
          quantity: remaining as Qty4,
        })),
      });
      const payer = payerOf(invoice);
      if (payer !== invoice.accountId)
        payers.insert({ document_id: draft.id, account_id: payer });
      const document = invoices.issue(draft.id, draft.version);
      let cancelled = 0;
      for (const { lineId } of taken) {
        const charge = originOf.get(lineId) as string;
        // The other payer's invoice still stands: the charge goes with that one's return.
        if (isInvoiced(charge) || charges.get(charge).status !== "live")
          continue;
        charges.cancel(charge, reason);
        cancelled += 1;
      }
      return { document, cancelled };
    },
  };
};

export type { PracticeInvoices };
export { createInvoices, SALES_INVOICE };
