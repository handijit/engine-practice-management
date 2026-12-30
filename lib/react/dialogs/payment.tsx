import { formatDay } from "@handijitcom/app-kit";
import { ReasonDialog, useLoad } from "@handijitcom/app-kit/program-react";
import {
  PAY_METHOD_OPTIONS,
  PAYMENT_KINDS,
} from "@handijitcom/engine-practice-management";
import { formatMoney, toast } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { DetailDrawer, Facts } from "../drawer";
import { useHolder } from "../holder";
import { labelOf, useEngine } from "../kit";
import { RefundDialog } from "./collect";

/** `billing.payment.open`. */
type Payment = {
  readonly id: string;
  readonly number: string | null;
  readonly kind: string;
  readonly method: string;
  readonly amount: number;
  readonly refundable: number;
  /** What of it paid nothing yet; null: all of it paid a debt. */
  readonly unspent: number | null;
  readonly date: string;
  readonly payer: string | null;
  readonly account: string;
  readonly note: string | null;
  readonly isTakenBack: boolean;
  /** A receipt some of which was given back goes back the same way, not whole. */
  readonly canTakeBack: boolean;
};

/** Tahsilat: its receipt to print, and what may be given back of it. */
const PaymentDrawer = ({
  id,
  onClose,
  onChanged,
}: {
  readonly id: string;
  readonly onClose: () => void;
  readonly onChanged: () => void;
}): ReactElement => {
  const { call, print } = useEngine();
  const [shown, setShown] = useState<"refund" | "reverse" | null>(null);
  const load = useLoad(
    () => call<Payment>("billing.payment.open", { payment: id }),
    [id]
  );
  const payment = load.data;
  const holder = useHolder(payment?.account ?? null, onClose);
  const kind = labelOf(PAYMENT_KINDS, payment?.kind ?? "collection");
  const close = (): void => setShown(null);
  const done = (): void => {
    close();
    load.reload();
    onChanged();
  };
  return (
    <>
      <DetailDrawer
        title={payment?.number == null ? kind : `${kind} ${payment.number}`}
        load={load}
        onClose={onClose}
        // What took a receipt of a day still open back has no receipt of its own.
        primary={
          payment?.number == null
            ? undefined
            : {
                label: "Makbuzu yazdır",
                isWrite: false,
                onClick: () => print({ output: "receipt", record: id }),
              }
        }
        acts={
          payment === null || payment.isTakenBack
            ? []
            : [
                ...(payment.refundable > 0
                  ? [
                      {
                        label: "Para iade et",
                        onClick: () => setShown("refund"),
                      },
                    ]
                  : []),
                ...(payment.canTakeBack
                  ? [
                      {
                        label: "Geri al",
                        isDanger: true,
                        onClick: () => setShown("reverse"),
                      },
                    ]
                  : []),
              ]
        }
        testId="payment-drawer"
      >
        {(row) => (
          <Facts
            facts={[
              {
                label: "Ödeyen",
                value: row.payer,
                onOpen: holder.onOpen,
              },
              { label: "Tutar", value: formatMoney(Math.abs(row.amount)) },
              { label: "Tarih", value: formatDay(row.date) },
              {
                label: "Ödeme şekli",
                value: labelOf(PAY_METHOD_OPTIONS, row.method),
              },
              row.isTakenBack ? { label: "Durum", value: "Geri alındı" } : null,
              row.note === null || row.note === ""
                ? null
                : { label: "Açıklama", value: row.note, isWide: true },
            ]}
          />
        )}
      </DetailDrawer>
      {shown === "refund" && payment !== null && (
        <RefundDialog
          payment={id}
          refundable={payment.refundable}
          first={payment.unspent ?? payment.refundable}
          onClose={close}
          onRefunded={done}
        />
      )}
      {shown === "reverse" && (
        <ReasonDialog
          title={`${kind} geri alınsın mı?`}
          description={
            (payment?.amount ?? 0) < 0
              ? "İade edilen para kasaya ya da bankaya geri yazılır."
              : "Para aynı kasadan ya da bankadan geri çıkar ve borç yeniden açılır."
          }
          submitLabel="Geri al"
          onSubmit={async (reason) => {
            await call("billing.collect.reverse", { payment: id, reason });
            toast.success("Geri alındı.");
            done();
          }}
          onClose={close}
        />
      )}
    </>
  );
};

export { PaymentDrawer };
