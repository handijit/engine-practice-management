import type { TableDefinition } from "@handijitcom/data";
import { mergedId } from "@handijitcom/data/sqlite";
import { addMonths } from "@handijitcom/date";
import { DOC_TEMPLATE_MODULE } from "@handijitcom/doc-template/sqlite";
import { ATTACHMENT_TABLES } from "@handijitcom/domain-attachment/sqlite";
import { DYNAMIC_FORM_TABLES } from "@handijitcom/domain-dynamic-form/sqlite";
import { PARTY_TABLES } from "@handijitcom/domain-party/sqlite";
import type {
  DisposalGroup,
  DisposalMethod,
  DisposalQuestion,
  DisposalSubject,
  HoldInput,
  ReplacementValues,
} from "@handijitcom/domain-privacy";
import { createPrivacyService } from "@handijitcom/domain-privacy/sqlite";
import {
  ANONYMOUS_NAMES,
  PRACTICE_RECORD_TYPES,
} from "@handijitcom/engine-practice-management";
import type { EngineWorld } from "@handijitcom/engine-kit/sqlite";
import { PRINT_MODULE } from "@handijitcom/print/sqlite";
import { sortKeyTr } from "@handijitcom/tr";

import { PRACTICE_MIGRATION_CHAIN } from "./chain";
import { lastVisitSql } from "./files";
import type { PracticeHooks } from "./hooks";
import { ENGINE, PRACTICE_TABLE, PRACTICE_TABLES } from "./schema";
import type { PracticeTableName } from "./schema";
import type { PracticeServices } from "./services";

type PrivacyService = ReturnType<typeof createPrivacyService>;

/** A table whose rows belong to a file, and the columns that say to which. */
type Owned = {
  readonly table: TableDefinition;
  readonly columns: readonly string[];
};

const named = (
  tables: readonly TableDefinition[],
  name: string
): TableDefinition =>
  tables.find((table) => table.name === name) as TableDefinition;

/** What the user calls a table's rows: what stops a destruction is said in these words. */
const TABLE_WORDS: Readonly<Record<string, string>> = {
  ...Object.fromEntries(
    Object.entries({
      client: "dosya",
      client_group: "grup",
      client_group_member: "grup üyeliği",
      coverage: "poliçe",
      plan: "plan",
      plan_item: "plan kalemi",
      goal: "hedef",
      appointment: "randevu",
      waitlist: "bekleme kaydı",
      encounter: "görüşme",
      encounter_addendum: "ek not",
      diagnosis: "tanı",
      medication: "ilaç",
      measurement: "ölçüm",
      lab_order: "laboratuvar işi",
      reception: "kabul",
      usage: "kullanım",
      charge: "ücret",
    } satisfies Partial<Record<PracticeTableName, string>>).map(
      ([table, word]) => [`${ENGINE.prefix}${table}`, word]
    )
  ),
};

/** What the tax law keeps stays when a person is made anonymous. */
const KEPT_BASIS = "VUK md. 253";
/** The money's record of a file: it says what was charged, not what was found. */
const CHARGE = PRACTICE_TABLE.charge;

/** The rows of a file in these tables: every table that names it, or a row that does. */
const ownedIn = (tables: readonly TableDefinition[]): readonly Owned[] =>
  tables
    .filter(({ name }) => name !== CHARGE.name)
    .flatMap((table) => {
      const columns = Object.entries(table.columns).flatMap(
        ([column, { references }]) =>
          references !== undefined && /^(?:practice|paket)_/u.test(references)
            ? [column]
            : []
      );
      return columns.length === 0 ? [] : [{ table, columns }];
    });

/** What stands on a card or a file in the packages' tables, destroyed with it either way. */
const PACKAGE_OWNED: readonly Owned[] = [
  { table: PARTY_TABLES.person, columns: ["contact_id"] },
  { table: PARTY_TABLES.address, columns: ["contact_id"] },
  { table: PARTY_TABLES.link, columns: ["contact_id", "related_id"] },
  { table: PARTY_TABLES.contactTag, columns: ["contact_id"] },
  { table: PARTY_TABLES.note, columns: ["contact_id"] },
  { table: DYNAMIC_FORM_TABLES.response, columns: ["owner_id", "target_id"] },
  { table: DYNAMIC_FORM_TABLES.answer, columns: ["response_id"] },
  // A kept printout and a print's queue entry hold the words of the document.
  {
    table: named(DOC_TEMPLATE_MODULE.tables, "doctemplate_print"),
    columns: ["record_id"],
  },
  { table: named(PRINT_MODULE.tables, "print_job"), columns: ["source_id"] },
];

/** The accounts of a card: they go with it only when nothing was ever written to them. */
const ACCOUNT_OWNED: readonly Owned[] = [
  { table: PARTY_TABLES.account, columns: ["contact_id"] },
  { table: PARTY_TABLES.member, columns: ["account_id", "contact_id"] },
];

/** Every table of the file that can name an account, and with which columns. */
const ACCOUNT_REFERENCES: readonly Owned[] = PRACTICE_MIGRATION_CHAIN.flatMap(
  ({ tables }) => tables
).flatMap((table) => {
  const columns = Object.entries(table.columns).flatMap(
    ([column, { references }]) =>
      references === PARTY_TABLES.account.name ||
      Object.hasOwn(table.columns, column.replace(/_id$/, "_type"))
        ? [column]
        : []
  );
  return columns.length === 0 || table.name.startsWith("privacy_")
    ? []
    : [{ table, columns }];
});

/** A card without the person: the account, its figures and its days stay. */
const anonymousContact = (id: string): ReplacementValues => {
  const name = ANONYMOUS_NAMES.person;
  const code = `ANONIM-${id.slice(-12)}`;
  return {
    name,
    name_key: name.toLocaleLowerCase("tr"),
    name_sort: sortKeyTr(name),
    code,
    code_key: code.toLowerCase(),
    code_sort: code.toLowerCase(),
    first_name: "",
    last_name: "",
    tax_office: "",
    tax_number: "",
    phone: "",
    phone_e164: "",
    email: "",
    address: "",
    district: "",
    city: "",
    city_sort: "",
    postal_code: "",
    iban: "",
    einvoice_alias: "",
    despatch_alias: "",
    notes: "",
    person_no: "",
    person_no_key: "",
    card_no: "",
    qr_code: "",
    birth_date: null,
    source: "",
  };
};

const anonymousFile = (id: string, kind: string): ReplacementValues => {
  const name =
    kind === "animal" ? ANONYMOUS_NAMES.animal : ANONYMOUS_NAMES.person;
  const number = `ANONIM-${id.slice(-12)}`;
  return {
    display_name: name,
    display_name_sort: sortKeyTr(name),
    file_no: number,
    file_no_key: number.toLowerCase(),
    birth_date: null,
    sex: "unknown",
    status: "passive",
    source: "",
    alert_note: "",
    breed: "",
    color: "",
    microchip: "",
    passport_no: "",
    custom_json: "{}",
    custom_search: "",
  };
};

/**
 * Whether a person answers through another (a child, or someone with a guardian), and the cards
 * of the relatives who may answer.
 */
const representationOf = (
  { party }: Pick<PracticeServices, "party">,
  contactId: string,
  on: string
): { readonly required: boolean; readonly contactIds: readonly string[] } => {
  const born = party.contacts.get(contactId as never)?.birthDate ?? null;
  const links = party.links.list(contactId as never);
  return {
    required:
      (born !== null && addMonths(born, 18 * 12) > on) ||
      links.some(({ kind }) => kind === "guardian"),
    contactIds: links
      .filter(({ canConsent }) => canConsent)
      .map(({ relatedId }) => relatedId),
  };
};

/** Consent, retention and destruction (`domain-privacy`), told what a file's records are. */
const createPrivacy = (
  { context: { data }, writeCopy }: EngineWorld,
  services: PracticeServices,
  hooks: PracticeHooks,
  sectorTables: readonly TableDefinition[]
): PrivacyService => {
  const recordsOwned = [
    ...ownedIn([...PRACTICE_TABLES, ...sectorTables]),
    ...PACKAGE_OWNED,
  ];
  const { attachments, party } = services;
  const all = <Row>(sql: string, ...params: (string | number)[]): Row[] =>
    data.db.prepare(sql).all(...params) as Row[];
  const idsOf = (sql: string, ids: readonly string[]): string[] =>
    all<{ id: string }>(sql, JSON.stringify(ids)).map(({ id }) => id);
  const IN = "IN (SELECT value FROM json_each(?1))";

  /** The record and those merged into it: one person's, or one animal's. */
  const mergedWith = (table: string, id: string): string[] =>
    all<{ id: string }>(
      `WITH RECURSIVE card (id) AS (SELECT ?1 UNION
         SELECT m.old_id FROM data_merge_map m JOIN card ON m.new_id = card.id
          WHERE m.table_name = ?2 AND m.deleted_at IS NULL)
       SELECT id FROM card`,
      id,
      table
    ).map((row) => row.id);

  /** The relatives known only through these cards: nothing else asks for their data. */
  const relativesOf = (contacts: readonly string[]): string[] => {
    const alone = idsOf(
      `SELECT DISTINCT l.related_id AS id FROM party_contact_link l
        WHERE l.contact_id ${IN} AND l.related_id NOT ${IN}
          AND NOT EXISTS (SELECT 1 FROM practice_client f WHERE f.contact_id = l.related_id)
          AND l.related_id NOT IN
            (SELECT s.contact_id FROM employee_staff s WHERE s.contact_id IS NOT NULL)
          AND NOT EXISTS (SELECT 1 FROM party_contact_link o
            WHERE o.related_id = l.related_id AND o.contact_id NOT ${IN})
          AND l.related_id NOT IN (SELECT o.contact_id FROM party_contact_link o)
          AND EXISTS (SELECT 1 FROM party_contact c
            WHERE c.id = l.related_id AND c.roles = '[]')`,
      contacts
    );
    return alone.filter((id) => !hasMoney([id], []));
  };

  /** Whether money was ever written for these cards or files, or an invoice made out to them. */
  const hasMoney = (
    contacts: readonly string[],
    files: readonly string[]
  ): boolean =>
    idsOf(
      `SELECT m.id AS id FROM party_movement m JOIN party_account a ON a.id = m.account_id
        WHERE a.contact_id ${IN} LIMIT 1`,
      contacts
    ).length > 0 ||
    idsOf(
      `SELECT d.id AS id FROM commercialdocument_document d JOIN party_account a ON a.id = d.account_id
        WHERE a.contact_id ${IN} LIMIT 1`,
      contacts
    ).length > 0 ||
    idsOf(`SELECT id FROM ${CHARGE.name} WHERE client_id ${IN} LIMIT 1`, files)
      .length > 0;

  /** Every row that stands on the given ones, however deep, by its table. */
  const standingOn = (
    roots: readonly string[],
    owned: readonly Owned[]
  ): { groups: DisposalGroup[]; ids: string[] } => {
    const known = new Set(roots);
    const found = new Map<TableDefinition, Set<string>>();
    let isGrowing = true;
    while (isGrowing) {
      isGrowing = false;
      const list = [...known];
      for (const { table, columns } of owned)
        for (const id of idsOf(
          `SELECT id FROM ${table.name} WHERE ${columns.map((column) => `${column} ${IN}`).join(" OR ")}`,
          list
        )) {
          if (known.has(id)) continue;
          known.add(id);
          isGrowing = true;
          found.set(table, (found.get(table) ?? new Set()).add(id));
        }
    }
    return {
      ids: [...known],
      groups: [...found].map(([table, ids]) => ({
        table,
        ids: [...ids],
        action: "delete",
      })),
    };
  };

  /** The documents of everything that goes: domain-attachment destroys them with their versions. */
  const documentsOf = (ids: readonly string[]): DisposalGroup => {
    const { document, version } = ATTACHMENT_TABLES;
    const documents = idsOf(
      `SELECT id FROM ${document.name} WHERE entity_id ${IN}`,
      ids
    );
    return {
      table: document,
      ids: documents,
      action: "owner",
      dispose: (documentId, reason) => {
        attachments.disposeDocument({ documentId, reason });
      },
      includes: [
        {
          table: version,
          ids: idsOf(
            `SELECT id FROM ${version.name} WHERE document_id ${IN}`,
            documents
          ),
        },
      ],
    };
  };

  /** The books of accounts that stay: what names them is kept as it is. */
  const booksOf = (
    accounts: readonly string[],
    claimed: readonly DisposalGroup[]
  ): DisposalGroup[] => {
    // A derived row's key is its account's id: a claim is a row of a table, not an id alone.
    const known = new Set(
      claimed.flatMap(({ table, ids }) =>
        ids.map((id) => `${table.name} ${id}`)
      )
    );
    return ACCOUNT_REFERENCES.flatMap(({ table, columns }): DisposalGroup[] => {
      const ids = idsOf(
        `SELECT ${table.key[0] as string} AS id FROM ${table.name}
          WHERE ${columns.map((column) => `${column} ${IN}`).join(" OR ")}`,
        accounts
      ).filter((id) => !known.has(`${table.name} ${id}`));
      return ids.length === 0
        ? []
        : [{ table, ids, action: "keep", basis: KEPT_BASIS }];
    });
  };

  const recordsOf = (
    contacts: readonly string[],
    files: readonly { readonly id: string; readonly kind: string }[],
    method: DisposalMethod
  ): DisposalGroup[] => {
    const fileIds = files.map(({ id }) => id);
    const relatives = relativesOf(contacts);
    const consents = idsOf(
      `SELECT id FROM privacy_consent WHERE contact_id ${IN}`,
      contacts
    );
    const standing = standingOn(
      [...contacts, ...fileIds, ...relatives, ...consents],
      recordsOwned
    );
    // A relative's account is empty, or the relative would not be here.
    const emptied = standingOn(relatives, ACCOUNT_OWNED).groups;
    const accounts = standingOn(contacts, ACCOUNT_OWNED).groups.map(
      ({ table, ids }): DisposalGroup =>
        method === "delete"
          ? { table, ids, action: "delete" }
          : table === PARTY_TABLES.account
            ? // The account carries the person's name; its movements stay with their figures.
              {
                table,
                ids,
                action: "anonymize",
                values: { name: ANONYMOUS_NAMES.person },
              }
            : { table, ids, action: "keep", basis: KEPT_BASIS }
    );
    const charges = idsOf(
      `SELECT id FROM ${CHARGE.name} WHERE client_id ${IN}`,
      fileIds
    );
    const claimed: readonly DisposalGroup[] = [
      ...(method === "delete"
        ? [
            {
              table: PRACTICE_TABLE.client,
              ids: fileIds,
              action: "delete",
            } as const,
          ]
        : files.map(({ id, kind }): DisposalGroup => ({
            table: PRACTICE_TABLE.client,
            ids: [id],
            action: "anonymize",
            values: anonymousFile(id, kind),
          }))),
      { table: PARTY_TABLES.contact, ids: relatives, action: "delete" },
      ...standing.groups,
      ...emptied,
      ...accounts,
      { table: CHARGE, ids: charges, action: "keep", basis: KEPT_BASIS },
      documentsOf(standing.ids),
      ...hooks.disposalGroups.flatMap((more) =>
        more({ contacts, files: fileIds, ids: standing.ids, method })
      ),
    ];
    const kept = accounts
      .filter(({ action }) => action === "anonymize")
      .flatMap(({ ids }) => ids);
    return [...claimed, ...booksOf(kept, claimed)];
  };

  const holdsOf = (
    contacts: readonly string[],
    files: readonly string[],
    method: DisposalMethod
  ): HoldInput[] => [
    ...(method === "delete" && hasMoney(contacts, files)
      ? [
          {
            code: "has_money",
            message:
              "Ücret ya da ödeme kaydı var; rakamlar vergi kaydıdır. Silmek yerine anonimleştirin.",
          },
        ]
      : []),
    ...files.flatMap((id) =>
      hooks.disposalHolds.flatMap((find) => {
        const message = find(id);
        return message === null ? [] : [{ code: "in_progress", message }];
      })
    ),
  ];

  /** The person: the card, their file, an owner's animals, the relatives only they had. */
  const personOf = ({ id }: Pick<DisposalQuestion, "id">) => {
    // A merged card is asked for by itself too; the one that stayed answers for all.
    const isKept = mergedId(data, PARTY_TABLES.contact.name, id) === id;
    const contacts = isKept ? mergedWith(PARTY_TABLES.contact.name, id) : [];
    const files = all<{ id: string; kind: string }>(
      `SELECT id, kind FROM practice_client WHERE contact_id ${IN}`,
      JSON.stringify(contacts)
    );
    return { contacts, files };
  };
  const person: DisposalSubject = {
    type: PRACTICE_RECORD_TYPES.contact,
    table: PARTY_TABLES.contact,
    anonymize: anonymousContact,
    anchors: {
      last_visit: {
        sql: `(SELECT MAX(COALESCE(${lastVisitSql("f")}, f.first_contact_at, f.created_at))
          FROM practice_client f WHERE f.contact_id = t.id AND f.deleted_at IS NULL)`,
        type: "instant",
      },
    },
    records: ({ id, method }) => {
      const { contacts, files } = personOf({ id });
      return contacts.length === 0 ? [] : recordsOf(contacts, files, method);
    },
    holds: ({ id, method }) => {
      const { contacts, files } = personOf({ id });
      const isOpen = idsOf(
        `SELECT id FROM party_account WHERE contact_id ${IN} AND deleted_at IS NULL`,
        contacts
      ).some(
        (accountId) =>
          party.ledger.accountSummary(accountId as never).balance !== 0
      );
      const others = idsOf(
        `SELECT l.id AS id FROM party_contact_link l JOIN practice_client f
            ON f.contact_id = l.contact_id AND f.deleted_at IS NULL
          WHERE l.related_id ${IN} AND l.contact_id NOT ${IN} AND l.deleted_at IS NULL`,
        contacts
      );
      return [
        ...(isOpen
          ? [
              {
                code: "open_account",
                message: "Borcu ya da alacağı duruyor; önce onu kapatın.",
              },
            ]
          : []),
        ...(others.length === 0
          ? []
          : [
              {
                code: "relative",
                message:
                  "Başka bir dosyada yakın olarak geçiyor; önce oradaki kaydını silin.",
              },
            ]),
        ...holdsOf(
          contacts,
          files.map((file) => file.id),
          method
        ),
      ];
    },
  };

  /** An animal by itself: its owner and their account stay. */
  const animal: DisposalSubject = {
    type: PRACTICE_RECORD_TYPES.client,
    table: PRACTICE_TABLE.client,
    anonymize: (id) => anonymousFile(id, "animal"),
    anchors: {
      last_visit: {
        sql: `CASE WHEN t.kind = 'animal' THEN COALESCE(${lastVisitSql("t")}, t.first_contact_at, t.created_at) END`,
        type: "instant",
      },
    },
    records: ({ id, method }) =>
      // The file itself is the subject's own row.
      recordsOf([], [{ id, kind: "animal" }], method).filter(
        ({ table }) => table !== PRACTICE_TABLE.client
      ),
    holds: ({ id, method }) => [
      ...(all(
        "SELECT 1 FROM practice_client WHERE id = ? AND kind = 'person'",
        id
      ).length === 0
        ? []
        : [
            {
              code: "person_file",
              message:
                "Bir kişinin dosyası kişinin kendisiyle birlikte imha edilir.",
            },
          ]),
      ...holdsOf([], [id], method),
    ],
  };

  const privacy = createPrivacyService(data, {
    subjects: [person, animal],
    tables: PRACTICE_MIGRATION_CHAIN.flatMap(({ tables }) => tables),
    tableNames: TABLE_WORDS,
    representation: (contactId, on) =>
      representationOf(services, contactId, on),
    afterPurge: writeCopy,
  });
  services.onContactMerge.push((from, to) => {
    privacy.consents.moveContact(from, to);
  });
  return privacy;
};

export type { PrivacyService };
export { createPrivacy, representationOf };
