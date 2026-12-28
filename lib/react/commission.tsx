import { CommissionProvider } from "@handijitcom/domain-commission/react";
import type { CommissionScreenTextOverrides } from "@handijitcom/domain-commission/react";
import { COMMISSION_WORDS } from "@handijitcom/engine-practice-management";
import type { ReactElement, ReactNode } from "react";

import { useEngine, useOpen } from "./kit";

/** domain-commission's screens where a clinic says "hakediş", not "prim". */
const TEXTS: CommissionScreenTextOverrides = {
  common: { amount: "Hakediş" },
  wizard: {
    title: "Ayın hakedişini hesapla",
    monthHint:
      "Hakedişi hesaplanacak ay; o ay yapılan işlerden ve hakediş kurallarından hesaplanır.",
    people: "Kişi başına hakediş",
    peopleHint: "Her kişinin hakedişi ve dayandığı işler.",
    lockedHint: "Bu ayın hakedişi onaylandı; onaylı hakediş değişmez.",
    empty:
      "Bu ay hakediş doğuran iş yok. Payın oranı Personel › Kurallar sekmesinde yazılır; işin kaydında yapanın seçili olduğuna da bakın.",
    warnings: "Hakediş yazılmayan kayıtlar",
    running:
      "Bu ay henüz bitmedi; onaydan sonra yapılan işin hakedişi bu aya yazılmaz.",
    peopleCount: "Hakedişi olan",
    total: "Toplam hakediş",
    print: "Hakediş dökümünü yazdır",
    approve: "Hakedişi onayla",
    notComputed: "Önce ayın hakedişini hesaplayın.",
    approvePays:
      "Onaylayınca ay kilitlenir; hakediş, dönem listesindeki Öde ile ödenir.",
    lockedPays: "Bu ayın hakedişi onaylandı.",
    approvedPays: "{month} hakedişi onaylandı.",
  },
  tab: {
    title: "Hakediş",
    empty: "Bu kişinin hakedişi henüz hesaplanmadı.",
    footerPays: "Hakediş, onaylanan dönem ödenince kişiye ödenmiş olur.",
  },
  periods: {
    title: "Hakediş dönemleri",
    empty: "Henüz hakediş hesaplanmadı.",
    payTitle: "{month} hakedişini öde",
    payHint:
      "Toplam {amount}; her kişinin hakedişi ayrı bir çıkış olarak yazılır.",
    paySubmit: "Hakedişi öde",
    paid: "{month} hakedişi ödendi.",
  },
};

/** Gives domain-commission's screens under it the clinic's words, bridge and printer. */
const Commissions = ({
  children,
}: {
  readonly children: ReactNode;
}): ReactElement => {
  const { call, print, term } = useEngine();
  const open = useOpen();
  return (
    <CommissionProvider
      call={call}
      pays
      person={term("staff")}
      base="Hesaplanan tutar"
      texts={TEXTS}
      moduleTexts={COMMISSION_WORDS}
      onOpenPerson={(id) => open("employee", id)?.()}
      onPrint={(record) => print({ output: "commission-statement", record })}
    >
      {children}
    </CommissionProvider>
  );
};

export { Commissions };
