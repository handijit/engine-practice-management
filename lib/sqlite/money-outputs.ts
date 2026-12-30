import {
  receiptLiveData,
  receiptPrintData,
  sessionPrintData,
  treasuryTemplates,
} from "@handijitcom/domain-treasury";
import type { Account, Contact } from "@handijitcom/domain-party";
import { workText } from "@handijitcom/engine-kit/sqlite";
import {
  OUTPUT_NAMES,
  PRACTICE_RECORD_TYPES,
} from "@handijitcom/engine-practice-management";

import { ACCRUAL_TYPE } from "./instalments";
import { DEBT_TYPE } from "./modules/manual-debts";
import type { PracticeWorld } from "./world";

/** What each receipt is by law, said on it. */
const SENTENCES: Readonly<Record<string, string>> = {
  collection:
    "Bu makbuz mali belge değildir; faturanız ya da serbest meslek makbuzunuz ayrıca düzenlenir.",
  down_payment:
    "Bu tutar bağlanma parasıdır ve toplam bedelden düşülür. Cayma parası değildir. Bu makbuz fatura yerine geçmez.",
};

type PaidFor = {
  readonly what: string | null;
  /** Whose work it was, where somebody else pays for it. */
  readonly whose: string | null;
};

/** The papers of money: a receipt and a day's end. The look is domain-treasury's. */
const registerMoneyOutputs = ({
  data,
  outputs,
  services: { party, treasury },
}: PracticeWorld): void => {
  const paidFor = data.db.prepare(
    `SELECT CASE m.source_type
         WHEN '${PRACTICE_RECORD_TYPES.charge}' THEN p.name
         WHEN '${DEBT_TYPE}' THEN COALESCE(NULLIF(m.description, ''), 'Borç')
         WHEN '${ACCRUAL_TYPE}' THEN 'Taksit'
         ELSE 'Önceki borç' END AS what,
       CASE WHEN f.kind = 'animal' OR f.contact_id <> a.contact_id THEN f.display_name END AS whose
     FROM party_movement m JOIN party_account a ON a.id = m.account_id
     LEFT JOIN practice_charge c ON m.source_type = '${PRACTICE_RECORD_TYPES.charge}' AND c.id = m.source_id
     LEFT JOIN product_product p ON p.id = c.product_id
     LEFT JOIN practice_client f ON f.id = c.client_id
     WHERE m.id = ?`
  );
  /** "Ne için": the work the money closed, by its name, as the invoice says it. */
  const purposeOf = (movement: string): string => {
    const rows = party.ledger
      .allocations(movement as never)
      .map(({ debitId }) => paidFor.get(debitId) as PaidFor);
    const distinct = (names: readonly (string | null)[]): string[] =>
      [...new Set(names)].filter((name) => name !== null);
    return [
      workText(distinct(rows.map(({ what }) => what))),
      workText(distinct(rows.map(({ whose }) => whose))),
    ]
      .filter(Boolean)
      .join(" · ");
  };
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
      const movement = treasury.getMovement(id as never);
      const sentence = SENTENCES[movement.kind];
      // Every receipt of a practice is somebody's: it stands on their account.
      const account = party.accounts.get(
        movement.partyAccountId as never
      ) as Account;
      const payer = party.contacts.get(account.contactId) as Contact;
      return receiptPrintData(
        {
          ...row,
          description: [row.description?.replace(/([^.!?])$/u, "$1."), sentence]
            .filter(Boolean)
            .join(" "),
        },
        {
          company,
          purpose: purposeOf(movement.partyMovementId as string),
          partyPhone: payer.phoneE164,
        }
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
