import type { Kurus } from "@handijitcom/decimal";
import {
  commercialDocumentLiveData,
  commercialDocumentPrintData,
  commercialDocumentTemplates,
} from "@handijitcom/domain-commercial-document";
import type { CommercialDocument } from "@handijitcom/domain-commercial-document";
import { ACCOUNT_LINE_PARTIAL, accountLine } from "@handijitcom/domain-party";
import type { AccountLine } from "@handijitcom/domain-party";
import { OUTPUT_NAMES } from "@handijitcom/engine-practice-management";

import type { PracticeAccounts } from "./account";
import { SALES_INVOICE } from "./invoices";
import type { PracticeInvoices } from "./invoices";
import type { PracticeWorld } from "./world";

/** The last lines of a quote. */
const QUOTE_SENTENCE =
  "Genel toplama KDV dahildir. Muayenede yeni bir bulgu çıkarsa plan ve bedel size anlatılır, onayınız olmadan değiştirilmez. Bu teklif sizi hizmeti almakla yükümlü kılmaz.";

/**
 * A document's account line ("Önceki borcunuz + Bu belge − Ödenen = Toplam borcunuz"): the ledger
 * holds what is left of the document, the paper says the whole.
 */
const accountLineOf = (
  balance: number,
  whole: number,
  left: number
): AccountLine => {
  const paid = whole - left;
  const row = { documentId: "own", credit: 0 as Kurus };
  return accountLine(
    {
      currency: "TRY",
      closing: balance as Kurus,
      rows: [
        { ...row, debit: whole as Kurus, balance: (balance + paid) as Kurus },
        {
          documentId: "paid",
          debit: 0 as Kurus,
          credit: paid as Kurus,
          balance: balance as Kurus,
        },
      ] as never,
    },
    { document: whole as Kurus, own: ["own"] }
  );
};

/** The papers of what is offered and invoiced; the look is domain-commercial-document's. */
const registerInvoiceOutputs = (
  { outputs, program, services: { documents } }: PracticeWorld,
  {
    accounts,
    invoices,
  }: {
    readonly accounts: PracticeAccounts;
    readonly invoices: PracticeInvoices;
  }
): void => {
  const templates = commercialDocumentTemplates(undefined, {
    beforeFooter: ACCOUNT_LINE_PARTIAL,
  });
  const of = (id: string): CommercialDocument =>
    documents.get(id) as CommercialDocument;
  const isFinal = (id: string): boolean => of(id).finalizedAt !== null;
  const live = (id: string) => commercialDocumentLiveData(of(id));

  outputs.register({
    code: "invoice",
    layouts: { A4: templates.invoice },
    title: (id) => {
      const { number, type } = of(id);
      return [type === SALES_INVOICE ? "Fatura" : "İade faturası", number]
        .filter(Boolean)
        .join(" ");
    },
    data: (id, company) => {
      const document = invoices.need(id);
      return {
        ...commercialDocumentPrintData(document, { company }),
        account:
          // Another's paper says nothing of what the one who pays owes.
          document.type === SALES_INVOICE &&
          invoices.payerOf(document) === document.accountId
            ? accountLineOf(
                accounts.state(document.accountId as string).balance,
                document.totals.payable,
                invoices.openOf(document)
              )
            : null,
      };
    },
    frozen: isFinal,
    live,
  });
  // A program without quotes offers none of a quote's choices (Ayarlar › Belge seçenekleri).
  if (!program.isModuleOn("quotes")) return;
  outputs.register({
    code: "quote",
    layouts: { A4: templates.offer },
    title: (id) => `${OUTPUT_NAMES["quote"] as string} ${of(id).number}`,
    data: (id, company) => {
      const document = of(id);
      return {
        ...commercialDocumentPrintData(
          {
            ...document,
            note: [document.note, QUOTE_SENTENCE].filter(Boolean).join(" "),
          },
          { company }
        ),
        account: null,
      };
    },
    frozen: isFinal,
    live,
  });
};

export { accountLineOf, registerInvoiceOutputs };
