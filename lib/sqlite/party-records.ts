import { DATA_TEXTS, DataError } from "@handijitcom/data";
import { createStore } from "@handijitcom/data/sqlite";
import type {
  Contact,
  ContactId,
  ContactInput,
} from "@handijitcom/domain-party";
import { contactRecordService } from "@handijitcom/domain-party/sqlite";
import {
  clientSearchSql,
  INSTITUTION_KINDS,
  practiceError,
} from "@handijitcom/engine-practice-management";
import type {
  FilterValue,
  RecordService,
  RecordServiceRow,
} from "@handijitcom/engine-kit";
import {
  allOf,
  fieldOf,
  inClause,
  readPage,
  searchClause,
  tableRecord,
} from "@handijitcom/engine-kit/sqlite";
import { sortKeyTr } from "@handijitcom/tr";

import { createFileNumbers, dayOf, fileColumns, lastVisitSql } from "./files";
import { PRACTICE_TABLE } from "./schema";
import type { PracticeWorld } from "./world";

const clause = (
  column: string,
  value: FilterValue
): ReturnType<typeof inClause> | null => {
  const inner = inClause(column, value);
  return inner.sql === "" ? null : inner;
};

/** The file's fields beside the card's, over `alias`. */
const fileSelect = (alias: string): string => `${alias}.file_no AS file_no,
  ${alias}.sex AS sex, ${alias}.status AS client_status,
  NULLIF(${alias}.source, '') AS source_channel,
  NULLIF(${alias}.alert_note, '') AS alert_note,
  ${alias}.primary_staff_id AS primary_staff,
  (SELECT s.name FROM employee_staff s WHERE s.id = ${alias}.primary_staff_id) AS primary_staff_name,
  ${lastVisitSql(alias)} AS last_visit`;

/** A file's relatives by their cards, each bond that lives. */
const RELATIVES = `party_contact_link l JOIN party_contact r ON r.id = l.related_id
  WHERE l.contact_id = f.contact_id AND l.deleted_at IS NULL`;
/** The number to call where the person left none: of the relative who may be told. */
const RELATIVE_PHONE = `(SELECT r.phone_e164 FROM ${RELATIVES} AND l.can_be_informed = 1
  AND r.phone_e164 <> '' ORDER BY l.is_primary DESC, l.created_at, l.id LIMIT 1)`;
/** Their numbers as words of the search, as they are said: whole, in pieces and by the end. */
const RELATIVE_NUMBERS = `COALESCE((SELECT group_concat('0' || n || ' ' || n || ' 0'
  || substr(n, 1, 3) || ' ' || substr(n, 4, 3) || ' ' || substr(n, 7, 2) || ' '
  || substr(n, 9) || ' ' || substr(n, 7), ' ')
  FROM (SELECT substr(r.phone_e164, 4) AS n FROM ${RELATIVES} AND r.phone_e164 LIKE '+90%')), '')`;

const isFileInUse = (
  { hooks, services }: Pick<PracticeWorld, "hooks" | "services">,
  clientId: string,
  contactId: string
): boolean =>
  services.isFileUsed(clientId) ||
  hooks.fileUses.some((isUsed) => isUsed(clientId, contactId));

/** A file with something in it stays: it is made passive, or destroyed with its record. */
const refuseUsedFile = (
  { hooks, services }: PracticeWorld,
  clientId: string,
  contactId: string
): void => {
  if (isFileInUse({ hooks, services }, clientId, contactId))
    throw practiceError(
      "BLOCKED",
      "Dosyasında kayıt var. Durumunu Pasif yapın; kaydı yok etmek için Diğer işlemler › Kişisel veriyi imha et'i kullanın."
    );
};

/** A person's file: the card with its account, and `practice_client` beside it. */
const clientRecord = (world: PracticeWorld): RecordService => {
  const { clock, data, services } = world;
  const { party } = services;
  const files = createStore(data, PRACTICE_TABLE.client);
  const numbers = createFileNumbers(world);
  const versionOf = (id: string, deleted = false): number =>
    files.require(id, { deleted })["version"] as number;
  return contactRecordService(party, {
    context: data,
    today: clock.today,
    keyedBy: "account",
    kinds: { person: { entity: "person", accountKind: "person" } },
    extension: {
      id: "f.id",
      contactOf: (id) =>
        files.require(id, { deleted: true })["contact_id"] as ContactId,
      version: "f.version",
      search: `f.search || ' ' || ${RELATIVE_NUMBERS}`,
      from: `JOIN practice_client f ON f.contact_id = c.id AND f.kind = 'person'
        AND f.deleted_at IS NULL`,
      select: `${fileSelect("f")}, ${RELATIVE_PHONE} AS relative_phone`,
      read: (row) => ({ last_visit: dayOf(row["last_visit"]) }),
      save: ({ accountId, contactId }, { values }, previous) => {
        const { name } = party.contacts.get(contactId) as Contact;
        const columns = {
          ...fileColumns(values, clock.today()),
          ...(Object.hasOwn(values, "file_no") || previous === null
            ? numbers.columns(values["file_no"], previous as never)
            : {}),
          display_name: name,
          display_name_sort: sortKeyTr(name),
        };
        if (previous === null)
          files.insert({
            kind: "person",
            contact_id: contactId,
            account_id: accountId,
            first_contact_at: clock.now(),
            ...columns,
          });
        else files.update(previous.id, versionOf(previous.id), columns);
      },
      remove: ({ contactId, id }) => {
        refuseUsedFile(world, id, contactId);
        files.remove(id, versionOf(id));
      },
      restore: ({ id }) => {
        files.restore(id, versionOf(id, true));
      },
      filters: {
        staff: (value) => clause("f.primary_staff_id", value),
        status: (value) => clause("f.status", value),
      },
      sorts: { file_no: "f.file_no", client_status: "f.status" },
    },
  });
};

/** An animal's owner: a card by itself, with the account the animals' work is written to. */
const ownerRecord = ({
  clock,
  data,
  services,
}: PracticeWorld): RecordService => {
  const card = contactRecordService(services.party, {
    context: data,
    today: clock.today,
    keyedBy: "contact",
    kinds: {
      owner: { entity: "person", roles: ["owner"], accountKind: "person" },
    },
    extension: {
      from: "JOIN json_each(c.roles) o ON o.value = 'owner'",
      select: `(SELECT COUNT(*) FROM practice_client f WHERE f.contact_id = c.id
        AND f.kind = 'animal' AND f.deleted_at IS NULL) AS animals,
        (SELECT p.id FROM party_account p WHERE p.contact_id = c.id AND p.kind = 'person'
          AND p.deleted_at IS NULL ORDER BY p.created_at, p.id LIMIT 1) AS account`,
      save: ({ contactId }) => {
        services.syncNames(contactId);
      },
    },
  });
  return {
    ...card,
    save: (save, previous) =>
      card.save(
        previous === null
          ? { ...save, values: { ...save.values, kind: "owner" } }
          : save,
        previous
      ),
  };
};

/** An animal's file: the engine's own row; its card and its account are the owner's. */
const animalRecord = (world: PracticeWorld): RecordService => {
  const { clock, data, services } = world;
  const numbers = createFileNumbers(world);
  return tableRecord(data, {
    table: PRACTICE_TABLE.client,
    joins: "JOIN party_contact c ON c.id = t.contact_id",
    where: "t.kind = 'animal'",
    select: `t.display_name AS name, t.contact_id AS owner, c.name AS owner_name,
      NULLIF(c.phone_e164, '') AS owner_phone, t.birth_date AS birth_date,
      t.species AS species, NULLIF(t.breed, '') AS breed, t.neutered AS neutered,
      NULLIF(t.color, '') AS color, NULLIF(t.microchip, '') AS microchip,
      NULLIF(t.passport_no, '') AS passport_no,
      (SELECT b.debit - b.credit FROM party_balance b WHERE b.account_id = t.account_id) AS balance, ${fileSelect("t")}`,
    search: clientSearchSql("t"),
    name: "t.display_name_sort",
    sorts: { owner: "c.name_sort", file_no: "t.file_no", species: "t.species" },
    filters: {
      staff: "t.primary_staff_id",
      status: "t.status",
      species: "t.species",
      owner: "t.contact_id",
    },
    read: (row) => ({ last_visit: dayOf(row["last_visit"]) }),
    write: ({ value, previous }) => {
      const name = value("name") as string;
      const owner = value("owner") as string;
      const chip = String(value("microchip") ?? "").replaceAll(/\s/g, "");
      const holder =
        chip === ""
          ? undefined
          : (data.db
              .prepare(
                `SELECT display_name AS name FROM practice_client
                 WHERE microchip = ? AND microchip <> '' AND id <> ? AND deleted_at IS NULL`
              )
              .get(chip, previous?.id ?? "") as { name: string } | undefined);
      if (holder !== undefined)
        throw practiceError(
          "CONFLICT",
          `Bu mikroçip ${holder.name} dosyasında yazılı.`,
          "microchip"
        );
      return {
        microchip: chip,
        display_name: name,
        display_name_sort: sortKeyTr(name),
        contact_id: owner,
        account_id: services.party.accounts.ensure(owner as ContactId).id,
        ...fileColumns(
          Object.fromEntries(
            [
              "client_status",
              "sex",
              "birth_date",
              "primary_staff",
              "source_channel",
              "alert_note",
              "species",
              "breed",
              "neutered",
              "color",
              "passport_no",
            ].map((field) => [field, value(field)])
          ),
          clock.today()
        ),
        ...numbers.columns(value("file_no"), previous as never),
        ...(previous === null
          ? { kind: "animal", first_contact_at: clock.now() }
          : {}),
      };
    },
    canRemove: ({ id, owner }) => {
      refuseUsedFile(world, id, owner as string);
    },
  });
};

/** Every file, read only: what a policy, a group or a consent chooses from. */
const dossierRecord = ({ data }: PracticeWorld): RecordService => {
  const refuse = (): never => {
    throw practiceError(
      "WRONG_STATUS",
      "Dosya kendi sayfasından değiştirilir."
    );
  };
  return {
    ...tableRecord(data, {
      table: PRACTICE_TABLE.client,
      joins: "JOIN party_contact c ON c.id = t.contact_id",
      select: `t.display_name AS name, t.file_no AS file_no, t.kind AS client_kind,
        CASE WHEN t.kind = 'animal' THEN c.name END AS owner_name,
        NULLIF(c.phone_e164, '') AS phone`,
      search: clientSearchSql("t"),
      name: "t.display_name_sort",
      sorts: { file_no: "t.file_no" },
      write: refuse,
    }),
    remove: refuse,
    restore: refuse,
  };
};

type RelationRow = RecordServiceRow & {
  readonly contact_id: string;
  readonly related_id: string;
};

const RELATION_FLAGS = [
  "can_be_informed",
  "can_consent",
  "is_payer",
  "is_primary",
] as const;

/**
 * A person's relative: domain-party's bond, and the relative's own card. The relative who pays has
 * the account the client's debts are written to; without one it is the client's own.
 */
const relationRecord = ({ data, services }: PracticeWorld): RecordService => {
  const { party } = services;
  const files = createStore(data, PRACTICE_TABLE.client);
  const select = `l.id AS id, l.version + r.version AS version,
    l.created_at AS created_at, l.updated_at AS updated_at, l.deleted_at AS deleted_at,
    f.id AS client, l.contact_id AS contact_id, l.related_id AS related_id,
    r.name AS name, NULLIF(r.phone_e164, '') AS phone, l.kind AS relation_kind,
    ${RELATION_FLAGS.map((flag) => `l.${flag} AS ${flag}`).join(", ")},
    NULLIF(l.note, '') AS note`;
  const from = `party_contact_link l
    JOIN practice_client f ON f.contact_id = l.contact_id AND f.kind = 'person'
      AND f.deleted_at IS NULL
    JOIN party_contact r ON r.id = l.related_id`;
  const asRow = (raw: RecordServiceRow): RelationRow =>
    ({
      ...raw,
      ...Object.fromEntries(
        RELATION_FLAGS.map((flag) => [flag, raw[flag] === 1])
      ),
    }) as RelationRow;
  const get = (id: string, isLive = true): RelationRow | null => {
    const raw = data.db
      .prepare(
        `SELECT ${select} FROM ${from} WHERE l.id = ?${isLive ? " AND l.deleted_at IS NULL" : ""}`
      )
      .get(id) as RecordServiceRow | undefined;
    return raw === undefined ? null : asRow(raw);
  };
  const linkOf = (id: string) =>
    party.links.get(id as never) as NonNullable<
      ReturnType<typeof party.links.get>
    >;

  /** Debts go to the payer's account; to the client's own when nobody else pays. */
  const setPayer = (clientId: string, payer: string | null): void => {
    const file = files.require(clientId);
    files.update(clientId, file["version"] as number, {
      account_id: party.accounts.ensure(
        (payer ?? file["contact_id"]) as ContactId
      ).id,
    });
  };
  /** One relative pays and one is called first: the mark leaves the others. */
  const clearOthers = (
    contactId: string,
    kept: string,
    flags: { readonly isPayer: boolean; readonly isPrimary: boolean }
  ): void => {
    for (const link of party.links.list(contactId as ContactId)) {
      const patch = {
        ...(flags.isPayer && link.isPayer ? { isPayer: false } : {}),
        ...(flags.isPrimary && link.isPrimary ? { isPrimary: false } : {}),
      };
      if (link.id !== kept && Object.keys(patch).length > 0)
        party.links.save({
          id: link.id,
          version: link.version,
          contactId: link.contactId,
          relatedId: link.relatedId,
          ...patch,
        });
    }
  };
  /** The relative's card: one with the same phone and name is the same person. */
  const cardOf = (
    name: string,
    phone: string | null,
    previous: RelationRow | null
  ): ContactId => {
    if (previous !== null) {
      const card = party.contacts.get(
        previous.related_id as ContactId
      ) as Contact;
      party.contacts.save({
        id: card.id,
        version: card.version,
        kind: card.kind,
        name,
        phone: phone ?? "",
      } as ContactInput);
      services.syncNames(card.id);
      return card.id;
    }
    const key = sortKeyTr(name.trim());
    const known =
      phone === null
        ? undefined
        : party.contacts
            .findByPhone(phone)
            .find(({ contact }) => sortKeyTr(contact.name) === key);
    return (
      known?.contact.id ??
      party.contacts.save({
        kind: "other",
        entity: "person",
        name,
        phone: phone ?? "",
        openAccount: false,
      }).id
    );
  };

  return {
    list: ({ search, filters, sort, offset, limit }) => {
      const direction = sort.direction === "desc" ? "DESC" : "ASC";
      const page = readPage<RecordServiceRow>(data.db, {
        select,
        from,
        where: allOf([
          { sql: "l.deleted_at IS NULL", params: [] },
          searchClause("r.search", search),
          inClause("f.id", filters["client"] ?? []),
        ]),
        orderBy: `${sort.field === "relation_kind" ? `l.kind ${direction}, r.name_sort` : `r.name_sort ${direction}`}, l.id`,
        offset,
        limit,
      });
      return { rows: page.rows.map(asRow), total: page.total };
    },
    get,
    save: ({ id, version, values }, before) => {
      const previous = before as RelationRow | null;
      const value = fieldOf(values, previous);
      if (previous !== null && previous.version !== version)
        throw new DataError(
          DATA_TEXTS.store.versionConflict,
          "VERSION_CONFLICT",
          { details: { currentVersion: previous.version } }
        );
      const clientId = value("client") as string;
      const file = files.require(clientId);
      if (file["kind"] === "animal")
        throw practiceError(
          "INVALID",
          "Hayvanın yakını sahibidir; sahibi hayvanın dosyasından değiştirin.",
          "client"
        );
      const contactId = file["contact_id"] as ContactId;
      if (previous !== null && previous.contact_id !== contactId)
        throw practiceError(
          "INVALID",
          "Yakın başka bir dosyaya taşınmaz; orada yeniden ekleyin.",
          "client"
        );
      const relatedId = cardOf(
        value("name") as string,
        value("phone") as string | null,
        previous
      );
      const isPayer = value("is_payer") as boolean;
      const link = party.links.save({
        ...(previous === null
          ? {}
          : { id: id as never, version: linkOf(previous.id).version }),
        contactId,
        relatedId,
        kind: value("relation_kind") as string,
        canBeInformed: value("can_be_informed") as boolean,
        canConsent: value("can_consent") as boolean,
        isPayer,
        isPrimary: value("is_primary") as boolean,
        note: (value("note") as string | null) ?? "",
      });
      clearOthers(contactId, link.id, {
        isPayer,
        isPrimary: link.isPrimary,
      });
      if (isPayer) setPayer(clientId, relatedId);
      else if (previous?.["is_payer"] === true) setPayer(clientId, null);
      return link.id;
    },
    remove: ({ id }, previous) => {
      party.links.remove(id as never, linkOf(id).version);
      if (previous["is_payer"] === true)
        setPayer(previous["client"] as string, null);
    },
    // A bond is made again: domain-party keeps the one that was taken off as history.
    restore: ({ id }) => {
      const gone = get(id, false) as RelationRow;
      const again = party.links.save({
        contactId: gone.contact_id as ContactId,
        relatedId: gone.related_id as ContactId,
        kind: gone["relation_kind"] as string,
        canBeInformed: gone["can_be_informed"] as boolean,
        canConsent: gone["can_consent"] as boolean,
        isPayer: gone["is_payer"] as boolean,
        isPrimary: gone["is_primary"] as boolean,
        note: (gone["note"] as string | null) ?? "",
      });
      if (again.isPayer) setPayer(gone["client"] as string, gone.related_id);
      return get(again.id) as RelationRow;
    },
  };
};

/** An institution: a company's card that wears the role, with the account of its share. */
const institutionRecord = ({
  clock,
  data,
  services,
}: PracticeWorld): RecordService =>
  contactRecordService(services.party, {
    context: data,
    today: clock.today,
    keyedBy: "account",
    kinds: Object.fromEntries(
      INSTITUTION_KINDS.map(({ value }) => [
        value,
        {
          entity: "company",
          roles: ["institution", `institution_${value}`],
          accountKind: value === "insurance" ? "insurance" : "corporate",
        },
      ])
    ),
    extension: {
      from: "JOIN json_each(c.roles) i ON i.value = 'institution'",
      select: `(SELECT COUNT(DISTINCT v.client_id) FROM practice_coverage v
        WHERE v.institution_account_id = a.id AND v.deleted_at IS NULL) AS clients`,
      remove: ({ accountId }) => {
        if (
          data.db
            .prepare(
              "SELECT 1 FROM practice_coverage WHERE institution_account_id = ? AND deleted_at IS NULL"
            )
            .get(accountId) !== undefined
        )
          throw practiceError(
            "BLOCKED",
            "Bir dosyada ödeyen olarak yazılı kurum silinmez; önce dosyalardan kaldırın."
          );
        if (
          data.db
            .prepare(
              `SELECT 1 FROM practice_price_list WHERE institution_account_id = ?1
                 AND deleted_at IS NULL
               UNION SELECT 1 FROM practice_coverage_rule WHERE institution_account_id = ?1
                 AND deleted_at IS NULL`
            )
            .get(accountId) !== undefined
        )
          throw practiceError(
            "BLOCKED",
            "Fiyat listesi ya da katkı payı kuralı olan kurum silinmez; önce onları kaldırın."
          );
        if (
          data.db
            .prepare(
              `SELECT 1 FROM practice_lab_order WHERE lab_account_id = ?
                 AND status IN ('sent', 'rework') AND deleted_at IS NULL`
            )
            .get(accountId) !== undefined
        )
          throw practiceError(
            "BLOCKED",
            "Gönderilen işi dönmemiş laboratuvar silinmez; önce işi teslim alın ya da iptal edin."
          );
      },
    },
  });

const coverageRecord = ({ data }: PracticeWorld): RecordService =>
  tableRecord(data, {
    table: PRACTICE_TABLE.coverage,
    select: `t.client_id AS client, t.institution_account_id AS institution,
      NULLIF(t.policy_no, '') AS policy_no, t.valid_from AS valid_from,
      t.valid_to AS valid_to, NULLIF(t.note, '') AS note`,
    name: "t.created_at",
    sorts: { valid_to: "COALESCE(t.valid_to, '9999-12-31')" },
    filters: {
      client: "t.client_id",
      institution: "t.institution_account_id",
      ends: (value) => {
        const { from, to } = value as {
          readonly from?: string | null;
          readonly to?: string | null;
        };
        return allOf([
          { sql: "t.valid_to IS NOT NULL", params: [] },
          from
            ? { sql: "t.valid_to >= ?", params: [from] }
            : { sql: "", params: [] },
          to
            ? { sql: "t.valid_to <= ?", params: [to] }
            : { sql: "", params: [] },
        ]);
      },
    },
    write: ({ value }) => {
      const from = value("valid_from") as string | null;
      const to = value("valid_to") as string | null;
      if (from !== null && to !== null && to < from)
        throw practiceError(
          "INVALID",
          "Bitiş başlangıçtan önce olamaz.",
          "valid_to"
        );
      return {
        client_id: value("client"),
        institution_account_id: value("institution"),
        policy_no: value("policy_no") ?? "",
        valid_from: from,
        valid_to: to,
        note: value("note") ?? "",
      };
    },
  });

const groupRecord = ({ clock, data }: PracticeWorld): RecordService => {
  const members = createStore(data, PRACTICE_TABLE.client_group_member);
  const membersOf = (groupId: string) =>
    members.list({ where: "group_id = ?", params: [groupId] });
  const record = tableRecord(data, {
    table: PRACTICE_TABLE.client_group,
    select: `t.name AS name, t.kind AS group_kind,
      (SELECT COUNT(*) FROM practice_client_group_member m
        WHERE m.group_id = t.id AND m.deleted_at IS NULL) AS member_count`,
    sorts: { group_kind: "t.kind" },
    filters: {
      kind: "t.kind",
      client: (value) => {
        const inner = inClause("m.client_id", value);
        return inner.sql === ""
          ? inner
          : {
              sql: `EXISTS (SELECT 1 FROM practice_client_group_member m
                WHERE m.group_id = t.id AND m.deleted_at IS NULL AND ${inner.sql})`,
              params: inner.params,
            };
      },
    },
    read: ({ id }) => ({
      members: membersOf(id).map((row) => row["client_id"]),
    }),
    write: ({ value }) => {
      if (new Set(value("members") as readonly string[]).size < 2)
        throw practiceError(
          "INVALID",
          "Grupta en az iki kişi olur.",
          "members"
        );
      const name = value("name") as string;
      return {
        kind: value("group_kind"),
        name,
        name_sort: sortKeyTr(name),
      };
    },
    saved: (id, { value }) => {
      const wanted = new Set(value("members") as readonly string[]);
      for (const row of membersOf(id))
        if (!wanted.delete(row["client_id"] as string))
          members.remove(row["id"] as string, row["version"] as number);
      for (const client of wanted)
        members.insert({
          group_id: id,
          client_id: client,
          joined_on: clock.today(),
        });
    },
  });
  return {
    ...record,
    restore: (item) => {
      const gone = data.db
        .prepare(
          `SELECT c.display_name AS name FROM practice_client_group_member m
           JOIN practice_client c ON c.id = m.client_id AND c.deleted_at IS NOT NULL
           WHERE m.group_id = ? AND m.deleted_at IS NULL LIMIT 1`
        )
        .get(item.id) as { name: string } | undefined;
      if (gone !== undefined)
        throw practiceError(
          "CONFLICT",
          `“${gone.name}” silinmiş; önce onun dosyasını geri getirin.`
        );
      return (record.restore as NonNullable<RecordService["restore"]>)(item);
    },
  };
};

export {
  animalRecord,
  clientRecord,
  coverageRecord,
  dossierRecord,
  groupRecord,
  institutionRecord,
  isFileInUse,
  ownerRecord,
  relationRecord,
};
