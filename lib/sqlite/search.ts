import type { SqlValue } from "@handijitcom/data/sqlite";
import {
  ANIMAL,
  CLIENT,
  INSTITUTION,
  OWNER,
} from "@handijitcom/engine-practice-management";
import { searchClause } from "@handijitcom/engine-kit/sqlite";
import type { SearchSource } from "@handijitcom/engine-kit/sqlite";

import type { PracticeWorld } from "./world";
import { phoneText } from "./names";

/** A row the search found, as its line needs it. */
type Hit = {
  readonly id: string;
  readonly name: string;
  readonly file_no: string;
  /** The person's card behind a file: an animal's owner. */
  readonly card?: string;
  readonly phone: string;
};

const line = (...parts: readonly string[]): string =>
  parts.filter((part) => part !== "").join(" · ");

/** The fewest digits read as a piece of a phone; a shorter number is a file's. */
const PHONE_PIECE = 6;
/** The end of a phone, as a caller says it. */
const PHONE_END = /^\d{4}$/;

/** What a typed number looks for among the phones ("0532 100", "4455"); null for other text. */
const phonePattern = (text: string): string | null => {
  const typed = text.trim();
  if (PHONE_END.test(typed)) return `%${typed}`;
  if (!/^[\d\s()+-]+$/.test(typed)) return null;
  const digits = typed
    .replace(/\D/g, "")
    .replace(/^(?:00)?90(?=\d{10}$)|^0/, "");
  return digits.length < PHONE_PIECE ? null : `%${digits}%`;
};

/**
 * What the search in the top bar looks through. It is asked at every letter typed, so it does not
 * read the records' lists: those join the account and count every page. Here each kind is one
 * pass over the names, and only the first few rows are read (S17).
 */
const searchSources = ({
  data,
  program,
}: PracticeWorld): readonly SearchSource[] => {
  const source = (
    record: { readonly id: string; readonly module: string },
    query: {
      readonly select: string;
      readonly from: string;
      readonly where: string;
      readonly param: string;
      /** Whose phones are looked at; by itself the card's. */
      readonly phone?: string;
      readonly search: string;
      readonly orderBy: string;
    },
    subtitle: (hit: Hit) => string
  ): SearchSource => ({
    module: record.module,
    find: (text, limit) => {
      const words = searchClause(query.search, text);
      if (words.sql === "") return [];
      const phone = phonePattern(text);
      const params: readonly SqlValue[] = [
        query.param,
        ...words.params,
        ...(phone === null ? [] : [phone]),
        limit,
      ];
      const hits = data.db
        .prepare(
          `SELECT ${query.select}, c.phone_e164 AS phone FROM ${query.from}
           WHERE ${query.where} AND ((${words.sql})${phone === null ? "" : ` OR ${query.phone ?? "c.phone_e164 LIKE ?"}`})
           ORDER BY ${query.orderBy} LIMIT ?`
        )
        .all(...params) as Hit[];
      return hits.map((hit) => ({
        kind: record.id,
        id: hit.id,
        title: hit.name,
        subtitle: subtitle(hit),
      }));
    },
  });
  const files = {
    select:
      "f.id AS id, f.display_name AS name, f.file_no AS file_no, c.name AS card",
    from: "practice_client f JOIN party_contact c ON c.id = f.contact_id",
    where: "f.deleted_at IS NULL AND f.kind = ?",
    search: "(f.search || ' ' || c.search)",
    orderBy: "f.display_name_sort, f.id",
  };
  const cards = {
    select: "c.id AS id, c.name AS name, '' AS file_no",
    from: "party_contact c",
    where: "c.deleted_at IS NULL AND c.roles LIKE ?",
    search: "c.search",
    orderBy: "c.name_sort, c.id",
  };
  const file = ({ file_no: no, phone }: Hit): string =>
    line(no, phoneText(phone));
  const isAnimal = program.clients === "animals";
  return [
    ...(isAnimal
      ? [
          source(
            ANIMAL,
            { ...files, param: "animal" },
            // Two dogs called Pamuk are told apart by who they belong to.
            ({ card = "", ...hit }) => line(card, file(hit))
          ),
          source(OWNER, { ...cards, param: '%"owner"%' }, ({ phone }) =>
            phoneText(phone)
          ),
        ]
      : [
          source(
            CLIENT,
            {
              ...files,
              param: "person",
              // A child is found by the parent who calls.
              phone: `c.id IN (WITH near AS (
                SELECT id FROM party_contact WHERE phone_e164 LIKE ? AND deleted_at IS NULL
              ) SELECT id FROM near UNION SELECT l.contact_id FROM party_contact_link l
                JOIN near ON near.id = l.related_id WHERE l.deleted_at IS NULL)`,
            },
            file
          ),
        ]),
    // An institution's page opens by its account.
    source(
      INSTITUTION,
      {
        ...cards,
        select: `(SELECT a.id FROM party_account a WHERE a.contact_id = c.id
          AND a.deleted_at IS NULL ORDER BY a.created_at, a.id LIMIT 1) AS id,
          c.name AS name, '' AS file_no`,
        param: '%"institution"%',
      },
      () => program.term("institution")
    ),
  ];
};

export { searchSources };
