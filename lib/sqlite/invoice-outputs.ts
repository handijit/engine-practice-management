import {
  commercialDocumentLiveData,
  commercialDocumentPrintData,
  commercialDocumentTemplates,
} from "@handijitcom/domain-commercial-document";
import type { CommercialDocument } from "@handijitcom/domain-commercial-document";
import { OUTPUT_NAMES } from "@handijitcom/engine-practice-management";

import { SALES_INVOICE } from "./invoices";
import type { PracticeInvoices } from "./invoices";
import { paperName } from "./paper-names";
import type { PracticeWorld } from "./world";

/** The last lines of a quote. */
const QUOTE_SENTENCE =
  "Genel toplama KDV dahildir. Muayenede yeni bir bulgu çıkarsa plan ve bedel size anlatılır, onayınız olmadan değiştirilmez. Bu teklif sizi hizmeti almakla yükümlü kılmaz.";

/** The papers of what is offered and invoiced; the look is domain-commercial-document's. */
const registerInvoiceOutputs = (
  { clock, outputs, program, services: { documents } }: PracticeWorld,
  invoices: PracticeInvoices
): void => {
  // A paper is about its own work: what else is owed is read on the account's statement only. One
  // that was printed with the old debt under it is kept, and printed again as it was.
  const templates = commercialDocumentTemplates();
  const of = (id: string): CommercialDocument =>
    documents.get(id) as CommercialDocument;
  const isFinal = (id: string): boolean => of(id).finalizedAt !== null;
  const nameOf = (id: string): string =>
    of(id).type === SALES_INVOICE ? "Fatura" : "İade faturası";
  const live = (id: string) => commercialDocumentLiveData(of(id));

  outputs.register({
    code: "invoice",
    layouts: { A4: templates.invoice },
    title: (id) => [nameOf(id), of(id).number].filter(Boolean).join(" "),
    fileName: (record, params, printed) =>
      paperName(nameOf(record), {
        record,
        params,
        printed,
        today: clock.today(),
      }),
    data: (id, company) =>
      commercialDocumentPrintData(invoices.need(id), { company }),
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
      return commercialDocumentPrintData(
        {
          ...document,
          note: [document.note, QUOTE_SENTENCE].filter(Boolean).join(" "),
        },
        { company }
      );
    },
    frozen: isFinal,
    live,
  });
};

export { registerInvoiceOutputs };
