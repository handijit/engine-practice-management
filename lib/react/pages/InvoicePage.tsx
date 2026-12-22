import { useNavigation, useOnScreen } from "@handijitcom/app-kit/react";
import type {
  EArchivePortalSheet,
  SalesInvoiceCheck,
} from "@handijitcom/domain-commercial-document";
import {
  CommercialDocumentTextsProvider,
  SalesInvoicePage,
} from "@handijitcom/domain-commercial-document/react";
import type { SalesInvoiceRow } from "@handijitcom/domain-commercial-document/react";
import { toast } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { CollectFor } from "../dialogs/collect";
import { InvoiceReturnDialog } from "../dialogs/invoice";
import { act, useEngine } from "../kit";
import type { Route } from "../routes";

/** Who an invoice is written to may be a person, an owner or an institution. */
const TEXTS = { fields: { account: "Ödeyen", party_name: "Ödeyen" } };

type Invoice = SalesInvoiceRow & { readonly version: number };
/** What the page reads beside the record (`billing.invoice.open`). */
type Opened = {
  readonly open: NonNullable<SalesInvoiceRow["open_amount"]>;
  readonly returned: NonNullable<SalesInvoiceRow["return_state"]>;
  readonly related: NonNullable<SalesInvoiceRow["related"]>;
};

/** Fatura: the paper of charges already owed, its collection, its return and its e-document. */
const InvoicePage = ({ id }: { readonly id: string }): ReactElement => {
  const { call, print, saveFile } = useEngine();
  const navigation = useNavigation<Route>();
  const isOnScreen = useOnScreen();
  // An act of the program's own (issued) draws the page anew.
  const [round, setRound] = useState(0);
  const list: Route = { view: "billing", tab: "invoices" };
  const openParty = (account: string): void =>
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
              open_amount: row.status === "draft" ? null : opened.open,
              return_state: opened.returned,
              related: opened.related,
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
        onOpenParty={openParty}
        onOpenInvoice={(invoice) =>
          navigation.navigate({ view: "invoice", id: invoice })
        }
        renderCollect={({ invoice, onClose, onDone }) => (
          <CollectFor
            account={invoice.account as string}
            name={invoice.party_name ?? ""}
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
                  void act(async () => {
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
                    void act(async () => {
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
            : []
        }
      />
    </CommercialDocumentTextsProvider>
  );
};

export { InvoicePage };
