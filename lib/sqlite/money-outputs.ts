import {
  receiptLiveData,
  receiptPrintData,
  sessionPrintData,
  treasuryTemplates,
} from "@handijitcom/domain-treasury";
import { OUTPUT_NAMES } from "@handijitcom/engine-practice-management";

import type { PracticeWorld } from "./world";

/** What each receipt is by law, said on it. */
const SENTENCES: Readonly<Record<string, string>> = {
  collection:
    "Bu makbuz mali belge değildir; faturanız ya da serbest meslek makbuzunuz ayrıca düzenlenir.",
  down_payment:
    "Bu tutar bağlanma parasıdır ve toplam bedelden düşülür. Cayma parası değildir. Bu makbuz fatura yerine geçmez.",
};

/** The papers of money: a receipt and a day's end. The look is domain-treasury's. */
const registerMoneyOutputs = ({
  data,
  outputs,
  services: { treasury },
}: PracticeWorld): void => {
  const templates = treasuryTemplates();
  outputs.register({
    code: "receipt",
    layouts: {
      "A5-landscape": templates.receipt,
      "receipt-80": templates.receiptRoll,
    },
    title: (id) =>
      `${OUTPUT_NAMES["receipt"] as string} ${treasury.receiptData(id as never).number}`,
    data: (id, company) => {
      const row = treasury.receiptData(id as never);
      const sentence = SENTENCES[treasury.getMovement(id as never).kind];
      return receiptPrintData(
        {
          ...row,
          description: [row.description?.replace(/([^.!?])$/u, "$1."), sentence]
            .filter(Boolean)
            .join(" "),
        },
        { company }
      );
    },
    frozen: () => true,
    live: (id) => receiptLiveData(treasury.receiptData(id as never)),
  });
  const keptBefore = data.db.prepare(
    `SELECT 1 FROM doctemplate_print WHERE output = 'cash-close' AND record_id = ? AND document = ''
       AND created_at < ? AND deleted_at IS NULL`
  );
  outputs.register({
    code: "cash-close",
    layouts: { A4: templates.closing, "receipt-80": templates.closingRoll },
    data: (id, company) =>
      sessionPrintData(treasury.sessionSummary(id as never), { company }),
    frozen: (id) => {
      const { closedAt, status } = treasury.sessionSummary(id as never).session;
      if (status !== "closed") return false;
      // Ended once more after it was opened again, the day has a paper of its own.
      return keptBefore.get(id, closedAt) === undefined
        ? true
        : (closedAt as string);
    },
  });
};

export { registerMoneyOutputs };
