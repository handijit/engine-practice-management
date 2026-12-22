import { mergeTexts } from "@handijitcom/app-kit";
import { COMMISSION_TEXTS } from "@handijitcom/domain-commission";
import type {
  CommissionTextOverrides,
  CommissionTexts,
} from "@handijitcom/domain-commission";

/** domain-commission's words where a clinic says something else: "hakediş", not "prim". */
const COMMISSION_WORDS: CommissionTextOverrides = Object.freeze({
  errors: {
    periodNotFound: "Hakediş dönemi bulunamadı; silinmiş olabilir.",
    lineNotFound: "Hakediş satırı bulunamadı; silinmiş olabilir.",
    periodChanged:
      "{label} hesaplandıktan sonra işler ya da hakediş kuralları değişti; yeniden hesaplayıp denetleyin.",
  },
  labels: {
    method: { percent: "Yüzde", per_session: "Yapılan iş başına" },
    lineKind: { base: "Hakediş", clawback: "Geri alma" },
    unit: { session: "adet" },
  },
  statement: {
    title: "Hakediş dökümü",
    reference: "Kimin için",
    note: "İş",
    base: "Hesaplanan tutar",
    earned: "Hak edilen",
  },
  notes: { refund: "İptal ya da iade: ödenen hakediş geri alındı" },
  periods: {
    computed: "Hakediş dönemi hesaplandı",
    payment: "Hakediş · {label} · {name}",
  },
  warnings: {
    already_paid: "Hakedişi onaylanan bir dönemde verildi; yeniden yazılmadı",
  },
});

/** Every sentence of the module in the clinic's words, for the printed statement. */
const PRACTICE_COMMISSION_TEXTS: CommissionTexts = mergeTexts(
  COMMISSION_TEXTS,
  COMMISSION_WORDS
);

export { COMMISSION_WORDS, PRACTICE_COMMISSION_TEXTS };
