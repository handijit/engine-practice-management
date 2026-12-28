import type { DataContext } from "@handijitcom/data/sqlite";
import { SALES_INVOICE_TYPES } from "@handijitcom/domain-commercial-document";
import type {
  CommercialDocument,
  PartyInput,
} from "@handijitcom/domain-commercial-document";
import type { CommercialDocumentService } from "@handijitcom/domain-commercial-document/sqlite";
import type { PartyStore } from "@handijitcom/domain-party/sqlite";
import { PRACTICE_RECORD_TYPES } from "@handijitcom/engine-practice-management";

/** What stands between the work and whose it is, on a line of an institution's invoice. */
const OF_CLIENT = " · ";

type Stale = { readonly id: string; readonly version: number };

/** A draft's columns beside the card's they were taken from. */
const COPIED = [
  ["party_name", "name"],
  ["party_tax_number", "tax_number"],
  ["party_tax_office", "tax_office"],
  ["party_address", "address"],
  ["party_district", "district"],
  ["party_city", "city"],
  ["party_country", "country"],
  ["party_postal_code", "postal_code"],
  ["party_email", "email"],
  ["party_phone", "phone_e164"],
] as const;

/** Whose debt a draft `d` is of: the payer's kept beside it when it is made out to somebody else. */
const PAYER = `COALESCE((SELECT p.account_id FROM practice_invoice_payer p
  WHERE p.document_id = d.id AND p.deleted_at IS NULL), d.account_id)`;

/**
 * The draft invoices that say of a card, or of a file on a line, what it no longer says. No screen
 * writes these on a draft, so all of them are the card's. What is issued is never looked at.
 */
const STALE_SQL = `SELECT d.id, d.version FROM commercialdocument_document d
  JOIN party_account a ON a.id = d.account_id
  JOIN party_contact c ON c.id = a.contact_id
  WHERE d.type = ? AND d.status = 'draft' AND d.deleted_at IS NULL
    AND (${COPIED.map(
      ([copy, own]) => `COALESCE(d.${copy}, '') <> TRIM(c.${own})`
    ).join(" OR ")}
      OR EXISTS (SELECT 1 FROM commercialdocument_line l
        JOIN practice_charge h ON h.id = l.origin_id
        JOIN practice_client f ON f.id = h.client_id
        WHERE l.document_id = d.id AND l.deleted_at IS NULL
          AND l.origin_type = '${PRACTICE_RECORD_TYPES.charge}'
          AND h.institution_account_id = ${PAYER}
          AND substr(l.description, -length('${OF_CLIENT}' || f.display_name))
            <> '${OF_CLIENT}' || f.display_name))
  ORDER BY d.id`;

/**
 * Makes the draft invoices say what the cards say now: after a card is changed, and after two
 * files become one or two again. Nobody's work, so it does not hold a merge that is taken back.
 */
const createDraftNames = (
  { db }: Pick<DataContext, "db">,
  documents: CommercialDocumentService,
  { contacts }: Pick<PartyStore, "contacts">,
  partyOf: (accountId: string) => PartyInput
): (() => void) => {
  const stale = db.prepare(STALE_SQL);
  // The file's name on the lines of an institution's invoice; the others say only the work.
  const clientOf = db.prepare(
    `SELECT f.display_name AS name FROM commercialdocument_document d
     JOIN practice_charge h ON h.id = ? AND h.institution_account_id = ${PAYER}
     JOIN practice_client f ON f.id = h.client_id WHERE d.id = ?`
  );
  const linesOf = ({ id, lines }: CommercialDocument) =>
    lines.map((line) => {
      const client = clientOf.get((line.origin as { id: string }).id, id) as
        { name: string } | undefined;
      const work = line.description.lastIndexOf(OF_CLIENT);
      return client === undefined
        ? line
        : {
            ...line,
            description: `${line.description.slice(0, work)}${OF_CLIENT}${client.name}`,
          };
    });
  return () => {
    const drafts = stale.all(SALES_INVOICE_TYPES[0]) as Stale[];
    if (drafts.length === 0) return;
    contacts.derived(() => {
      for (const { id, version } of drafts) {
        const draft = documents.get(id) as CommercialDocument;
        documents.updateDraft(id, version, {
          party: partyOf(draft.accountId as string),
          lines: linesOf(draft),
        });
      }
    });
  };
};

export { createDraftNames, OF_CLIENT };
