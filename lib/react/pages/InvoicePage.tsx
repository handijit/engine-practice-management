import { useNavigation, useOnScreen } from "@handijitcom/app-kit/react";
import { SALES_INVOICE_TYPES } from "@handijitcom/domain-commercial-document";
import type {
  EArchivePortalSheet,
  SalesInvoiceCheck,
} from "@handijitcom/domain-commercial-document";
import {
  CommercialDocumentTextsProvider,
  SalesInvoicePage,
} from "@handijitcom/domain-commercial-document/react";
import type { SalesInvoiceRow } from "@handijitcom/domain-commercial-document/react";
import { ConfirmDialog, toast } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { CollectFor } from "../dialogs/collect";
import { InvoiceReturnDialog } from "../dialogs/invoice";
import { act, useEngine } from "../kit";
import type { Route } from "../routes";

/** Who an invoice is made out to may be a person, an owner, a relative or an institution. */
const TEXTS = {
  fields: { account: "Alıcı", party_name: "Alıcı" },
  invoicePage: { openSource: "Ödeyeni aç" },
};

type Payer = { readonly account: string; readonly name: string };
type Invoice = SalesInvoiceRow & {
  readonly version: number;
  /** Who pays it, when it is made out to somebody else. */
  readonly payer: Payer | null;
};
/** What the page reads beside the record (`billing.invoice.open`). */
type Opened = {
  readonly open: NonNullable<SalesInvoiceRow["open_amount"]>;
  readonly returned: NonNullable<SalesInvoiceRow["return_state"]>;
  readonly related: NonNullable<SalesInvoiceRow["related"]>;
  readonly payer: Payer | null;
};

/** Fatura: the paper of charges already owed, its collection, its return and its e-document. */
const InvoicePage = ({ id }: { readonly id: string }): ReactElement => {
  const { call, print, saveFile } = useEngine();
  const navigation = useNavigation<Route>();
  const isOnScreen = useOnScreen();
  // An act of the program's own (issued) draws the page anew.
  const [round, setRound] = useState(0);
  const [cancelling, setCancelling] = useState<Invoice | null>(null);
  const list: Route = { view: "billing", tab: "invoices" };
  const openParty = (account: string): void =>
    // eslint-disable-next-line handijit/no-dropped-press -- it only goes to a page and writes nothing: a second press goes to the same one
    void act(async () => {
      const { page } = await call<{ page: Route | null }>(
        "party.account.holder",
        { account }
      );
      if (page !== null) navigation.navigate(page);
    });
  return (
    <CommercialDocumentTextsProvider texts={TEXTS}>
      <SalesInvoicePage<Invoice>
        key={round}
        id={id}
        onBack={() => navigation.navigate(list)}
        port={{
          get: async (invoice) => {
            const [row, opened] = await Promise.all([
              call<Invoice>("billing.invoice:get", invoice),
              call<Opened>("billing.invoice.open", { invoice }),
            ]);
            return {
              ...row,
              // The invoice owes nothing itself: what is open is its charges'.
              open_amount: ["cancelled", "draft"].includes(row.status)
                ? null
                : opened.open,
              return_state: opened.returned,
              related: opened.related,
              payer: opened.payer,
            };
          },
          print: (record) => print({ output: "invoice", record }),
          check: (invoice) =>
            call<SalesInvoiceCheck>("billing.invoice.eInvoice.check", {
              invoice,
            }),
          portal: (invoice) =>
            call<EArchivePortalSheet>("billing.invoice.eArchive.portal", {
              invoice,
            }),
          // Main asks where, writes GİB's file and says its name itself.
          saveFile: async (invoice) => {
            await saveFile({
              channel: "billing.invoice.eInvoice",
              input: { invoice },
            });
            return { fileName: null };
          },
          recordEDocument: (invoice, { number, uuid }) =>
            call("billing.invoice.eDocument", {
              invoice,
              number: number ?? "",
              uuid: uuid ?? "",
            }),
        }}
        origin={({ payer }) =>
          payer === null
            ? null
            : {
                label: "Ödeyen",
                value: payer.name,
                onOpen: () => openParty(payer.account),
              }
        }
        onOpenParty={openParty}
        onOpenInvoice={(invoice) =>
          navigation.navigate({ view: "invoice", id: invoice })
        }
        renderCollect={({ invoice, onClose, onDone }) => (
          <CollectFor
            account={invoice.payer?.account ?? (invoice.account as string)}
            name={invoice.payer?.name ?? invoice.party_name ?? ""}
            suggested={invoice.open_amount ?? 0}
            onClose={onClose}
            onCollected={onDone}
          />
        )}
        renderReturn={({ onClose, onDone }) => (
          <InvoiceReturnDialog invoice={id} onClose={onClose} onDone={onDone} />
        )}
        nextStep={(invoice) =>
          invoice.status === "draft"
            ? {
                label: "Faturayı kes",
                isWrite: true,
                onClick: () =>
                  act(async () => {
                    await call("billing.invoice.issue", {
                      invoice: id,
                      version: invoice.version,
                    });
                    toast.success("Fatura kesildi.");
                    setRound(round + 1);
                  }),
              }
            : null
        }
        actions={(invoice) =>
          invoice.status === "draft"
            ? [
                {
                  id: "remove",
                  label: "Taslağı sil",
                  isDanger: true,
                  onSelect: () =>
                    act(async () => {
                      await call("billing.invoice:remove", {
                        id,
                        version: invoice.version,
                      });
                      toast.success(
                        "Fatura taslağı silindi; ücretten yeniden hazırlanabilir."
                      );
                      if (isOnScreen()) navigation.navigate(list);
                    }),
                },
              ]
            : invoice.document_type === SALES_INVOICE_TYPES[0] &&
                !["cancelled", "rejected"].includes(invoice.status) &&
                invoice.return_state === "none"
              ? [
                  {
                    id: "cancel",
                    label: "Faturayı iptal et",
                    isWrite: true,
                    onSelect: () => setCancelling(invoice),
                  },
                ]
              : []
        }
      />
      {cancelling !== null && (
        <ConfirmDialog
          isOpen
          title="Fatura iptal edilsin mi?"
          description={`${cancelling.number ?? ""} listede “İptal” yazısıyla kalır. Ücret ve alınan ödeme değişmez; fatura doğru alıcıya yeniden kesilebilir.${
            (cancelling.e_document_number ?? "") === ""
              ? ""
              : ` ${cancelling.e_document_number ?? ""} numaralı e-belge burada iptal edilmez, kesildiği yerde ayrıca iptal edin.`
          }`}
          confirmLabel="Faturayı iptal et"
          variant="destructive"
          onClose={() => setCancelling(null)}
          onConfirm={() =>
            act(async () => {
              await call("billing.invoice.cancel", { invoice: id });
              setCancelling(null);
              toast.success("Fatura iptal edildi.");
              setRound(round + 1);
            })
          }
        />
      )}
    </CommercialDocumentTextsProvider>
  );
};

export { InvoicePage };
