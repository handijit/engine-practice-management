import type {
  AccountId,
  Contact,
  ContactId,
  PhoneOwner,
} from "@handijitcom/domain-party";
import { createStore } from "@handijitcom/data/sqlite";
import {
  ANIMAL,
  CLIENT,
  CONSENT_RECORD,
  COVERAGE,
  DOSSIER,
  GROUP,
  INSTITUTION,
  OWNER,
  practiceError,
  RELATION,
} from "@handijitcom/engine-practice-management";
import { checkRecordInput, EngineError } from "@handijitcom/engine-kit";
import type {
  FieldMap,
  RecordDefinition,
  RecordService,
  RecordServiceRow,
} from "@handijitcom/engine-kit";
import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import type { PracticeAccounts } from "../account";
import type { TimelineEntry } from "../hooks";
import { answers, day, id } from "../input";
import {
  animalRecord,
  clientRecord,
  coverageRecord,
  dossierRecord,
  groupRecord,
  institutionRecord,
  isFileInUse,
  ownerRecord,
  relationRecord,
} from "../party-records";
import { PRACTICE_TABLE } from "../schema";
import { createFileUnmerge } from "../unmerge";
import type { PracticeWorld } from "../world";
import { staffNameOf } from "../names";

/** A record's fields as its form gives them. */
const values = z.record(z.string(), z.unknown());

/** The end of time in ISO 8601: the newest entries come first. */
const NOW_OR_LATER = "9998-12-31T23:59:59.999Z";

/** What one read of the debtors gives at most. */
const MOST_DEBTORS = 2000;

/** `party`: the files, whom they are tied to, who pays, and one file made of two. */
const partyModule = (
  world: PracticeWorld,
  account: PracticeAccounts
): OperationTable => {
  const { bridge, clock, data, hooks, operations, services } = world;
  const { party } = services;
  const files = createStore(data, PRACTICE_TABLE.client);
  const unmerge = createFileUnmerge(world, {
    party,
    lookAgain: services.lookAgain,
  });
  /** A card that is changed is changed on the draft invoices too. */
  const followed = (record: RecordService): RecordService => ({
    ...record,
    save: (save, previous) => {
      const saved = record.save(save, previous);
      if (previous !== null) services.followCards();
      return saved;
    },
  });
  /** Nobody waits for the deceased: their hours and their calls end with the word. */
  const minded = (record: RecordService): RecordService => ({
    ...record,
    save: (save, previous) => {
      const wasDeceased = previous?.["client_status"] === "deceased";
      const saved = record.save(save, previous);
      const isDeceased = files.require(saved)["status"] === "deceased";
      if (isDeceased !== wasDeceased)
        hooks.events.emit({
          type: isDeceased
            ? "practice.client.deceased"
            : "practice.client.living",
          clientId: saved,
        });
      return saved;
    },
  });
  const records = {
    ...bridge(CLIENT, minded(followed(clientRecord(world)))),
    ...bridge(OWNER, followed(ownerRecord(world))),
    ...bridge(ANIMAL, minded(followed(animalRecord(world)))),
    ...bridge(INSTITUTION, followed(institutionRecord(world))),
    ...bridge(DOSSIER, dossierRecord(world)),
    ...bridge(RELATION, followed(relationRecord(world))),
    ...bridge(COVERAGE, coverageRecord(world)),
    ...bridge(GROUP, groupRecord(world)),
  };

  const fileOf = (clientId: string) => {
    const file = files.get(clientId);
    if (file === undefined)
      throw practiceError("NOT_FOUND", "Dosya bulunamadı; silinmiş olabilir.");
    return file;
  };
  /** The file as its own record reads it. */
  const rowOf = (clientId: string): RecordServiceRow =>
    world
      .record(fileOf(clientId)["kind"] === "animal" ? ANIMAL.id : CLIENT.id)
      .get(clientId) as RecordServiceRow;
  const contactOf = (contactId: string): Contact =>
    party.contacts.get(contactId as ContactId) as Contact;
  const list = (
    record: string,
    clientId: string
  ): readonly RecordServiceRow[] =>
    world.record(record).list({
      search: "",
      filters: { client: [clientId] },
      sort: { field: "", direction: "desc" },
      offset: 0,
      limit: 100,
    }).rows;

  /** Writes a new record as its own save does, its fields read by its definition; answers its id. */
  const added = <F extends FieldMap>(
    definition: RecordDefinition<F>,
    input: z.infer<typeof values>
  ): string => {
    const checked = checkRecordInput(definition, input);
    if (checked.issues.length > 0)
      throw new EngineError(
        (checked.issues[0] as { message: string }).message,
        "INVALID",
        { fields: checked.issues }
      );
    return world
      .record(definition.id)
      .save({ id: null, version: null, values: checked.values }, null);
  };

  const ownerOf = ({
    name,
    phone,
  }: Readonly<Record<string, unknown>>): PhoneOwner | null =>
    typeof phone !== "string" || phone === ""
      ? null
      : party.contacts.phoneOwner(phone, { name: String(name ?? "") });
  /** The same person opened twice has two accounts: asked before it is written. */
  const askSame = (
    typed: Readonly<Record<string, unknown>>,
    isOwner: boolean
  ): void => {
    const known = ownerOf(typed);
    if (known === null || (!isOwner && !known.sameName)) return;
    const { id: contact, name, roles } = known.contact;
    const file = isOwner ? null : services.clientOf(contact);
    if (isOwner ? !roles.includes("owner") : file === null) return;
    throw new EngineError(
      isOwner
        ? `Bu telefon ${name} adına kayıtlı. Onun hayvanıysa listeden seçin. Ayrı bir kişi olarak kaydedilsin mi?`
        : `Bu ad ve telefonla bir dosya var: ${name}. Yine de yeni dosya açılsın mı?`,
      "CONFLICT",
      { details: { accept: "same_phone" } }
    );
  };

  return {
    ...records,
    ...operationTable(operations, "party", {
      /** A new file with all that is known of it: whole, or nothing of it when a part is refused. */
      "party.enroll": operation({
        input: z.object({
          /** The person, or the animal. */
          client: values,
          /** An animal's: one already known, or a new one. */
          owner: z.union([id, values]).nullable().default(null),
          relation: values.nullable().default(null),
          coverage: values.nullable().default(null),
          /** The notice they were given; `given_by` is the relative who listened for a child. */
          told: z
            .object({ notice: id, channel: z.enum(["signature", "verbal"]) })
            .nullable()
            .default(null),
          accept: answers,
        }),
        undo: "Dosya açıldı",
        run: ({ accept, client, owner, relation, coverage, told }) => {
          if (typeof owner !== "string" && !accept.includes("same_phone"))
            askSame(owner ?? client, owner !== null);
          const file =
            owner === null
              ? added(CLIENT, client)
              : added(ANIMAL, {
                  ...client,
                  owner:
                    typeof owner === "string" ? owner : added(OWNER, owner),
                });
          const relative =
            relation === null
              ? null
              : added(RELATION, { ...relation, client: file });
          if (coverage !== null) added(COVERAGE, { ...coverage, client: file });
          if (told !== null)
            added(CONSENT_RECORD, {
              client: file,
              notice: told.notice,
              given_channel: told.channel,
              given_by: relation?.["can_consent"] === true ? relative : null,
            });
          return { id: file };
        },
      }),
      "party.open": operation({
        input: z.object({ client: id }),
        run: ({ client }) => {
          const file = fileOf(client);
          const row = rowOf(client);
          const own = contactOf(file["contact_id"] as string);
          const accountId = file["account_id"] as string;
          const payer = party.accounts.get(accountId as AccountId);
          const today = clock.today();
          const isValid = (each: RecordServiceRow): boolean =>
            (each["valid_from"] === null ||
              (each["valid_from"] as string) <= today) &&
            (each["valid_to"] === null ||
              (each["valid_to"] as string) >= today);
          return {
            client: row,
            kind: file["kind"],
            contact: {
              id: own.id,
              name: own.name,
              phone: own.phoneE164 === "" ? null : own.phoneE164,
            },
            payer:
              payer === null || payer.contactId === own.id
                ? null
                : { account: payer.id, name: contactOf(payer.contactId).name },
            accountId,
            isEmpty: !isFileInUse(world, client, own.id),
            account: account.state(accountId),
            primaryStaff: staffNameOf(
              world,
              row["primary_staff"] as string | null
            ),
            relations: list(RELATION.id, client),
            coverages: list(COVERAGE.id, client).map((each) => ({
              ...each,
              institution_name: contactOf(
                (
                  party.accounts.get(each["institution"] as AccountId) as {
                    contactId: string;
                  }
                ).contactId
              ).name,
              is_valid: isValid(each),
            })),
            groups: list(GROUP.id, client).map((each) => ({
              id: each.id,
              name: each["name"],
            })),
            ...Object.assign(
              {},
              ...hooks.clientSummary.map((more) => more(client))
            ),
          };
        },
      }),
      "party.timeline": operation({
        input: z.object({
          client: id,
          kinds: z.array(z.string()).optional(),
          before: z.string().optional(),
          limit: z.number().int().min(1).max(100_000).default(50),
        }),
        run: ({ client, kinds, before = NOW_OR_LATER, limit }) => {
          fileOf(client);
          const entries: TimelineEntry[] = hooks.timeline
            .filter(({ kind }) => kinds === undefined || kinds.includes(kind))
            .flatMap(({ find }) => find(client, { before, limit: limit + 1 }))
            .sort((a, b) => b.at.localeCompare(a.at));
          return {
            kinds: hooks.timeline.map(({ kind, label }) => ({ kind, label })),
            rows: entries.slice(0, limit),
            hasMore: entries.length > limit,
          };
        },
      }),
      /** The owners a new one's phone is already written for. */
      "party.owner.find": operation({
        input: z.object({ phone: z.string() }),
        run: ({ phone }) => {
          const known = ownerOf({ phone });
          return known === null
            ? []
            : [
                {
                  id: known.contact.id,
                  name: known.contact.name,
                  phone: known.contact.phoneE164,
                },
              ];
        },
      }),
      "party.duplicates.find": operation({
        input: z.object({
          name: z.string().optional(),
          phone: z.string().optional(),
          taxNumber: z.string().optional(),
          email: z.string().optional(),
          exclude: id.optional(),
        }),
        run: ({ exclude, ...asked }) =>
          party.contacts
            .suggestDuplicates({
              order: "priority",
              ...Object.fromEntries(
                Object.entries(asked).filter(([, text]) => text !== undefined)
              ),
              ...(exclude === undefined
                ? {}
                : { excludeId: fileOf(exclude)["contact_id"] as ContactId }),
            })
            .flatMap(({ contact, reasons }) => {
              const keys = services.clientOf(contact.id);
              if (keys === null) return [];
              const row = rowOf(keys.clientId);
              return [
                {
                  id: row.id,
                  version: row.version,
                  name: row["name"],
                  phone: row["phone"],
                  file_no: row["file_no"],
                  birth_date: row["birth_date"],
                  balance: row["balance"],
                  last_visit: row["last_visit"],
                  reasons,
                },
              ];
            }),
      }),
      "party.duplicates.merge": operation({
        input: z.object({ keep: id, merge: id, version: z.number().int() }),
        write: true,
        run: ({ keep, merge, version }) => {
          if (keep === merge)
            throw practiceError("INVALID", "İki ayrı dosya seçin.", "merge");
          const kept = fileOf(keep);
          const going = fileOf(merge);
          if (rowOf(merge).version !== version)
            throw practiceError(
              "CONFLICT",
              "Birleştirilecek dosya bu arada değişti; sayfayı yenileyip yeniden deneyin."
            );
          if (kept["kind"] !== going["kind"])
            throw practiceError(
              "INVALID",
              "Bir kişinin dosyası bir hayvanınkiyle birleşmez.",
              "merge"
            );
          if (kept["kind"] === "animal") {
            if (kept["contact_id"] !== going["contact_id"])
              throw practiceError(
                "INVALID",
                "Sahipleri ayrı; önce iki dosyanın sahibini aynı yapın.",
                "merge"
              );
            unmerge.note(merge, keep, () => services.mergeFiles(merge, keep));
          } else
            party.contacts.merge({
              keepId: kept["contact_id"] as ContactId,
              mergeId: going["contact_id"] as ContactId,
              mergeVersion: contactOf(going["contact_id"] as string).version,
            });
          services.followCards();
          return rowOf(keep);
        },
      }),
      /** The last file merged into this one that can still come back. */
      "party.duplicates.merged": operation({
        input: z.object({ client: id }),
        run: ({ client }) => {
          const merged = unmerge.last(client);
          return merged && { id: merged.id, name: merged.name };
        },
      }),
      "party.duplicates.unmerge": operation({
        input: z.object({ keep: id, merge: id }),
        write: true,
        run: ({ keep, merge }) => {
          const merged = unmerge.last(keep);
          if (merged?.id !== merge)
            throw practiceError(
              "CONFLICT",
              "Bu birleştirme geri alınamıyor; sayfayı yenileyip yeniden deneyin."
            );
          unmerge.take(keep, merged);
          services.followCards();
          return rowOf(merge);
        },
      }),
      "party.activate": operation({
        input: z.object({ client: id }),
        undo: "Ön kayıt aktif oldu",
        run: ({ client }) => {
          const file = fileOf(client);
          if (file["status"] !== "prospect")
            throw practiceError(
              "WRONG_STATUS",
              "Yalnız ön kayıt aktif yapılır."
            );
          files.update(client, file["version"] as number, { status: "active" });
          return rowOf(client);
        },
      }),
      "party.account.state": operation({
        input: z.object({ account: id }),
        run: ({ account: accountId }) => account.state(accountId),
      }),
      /** Whose account it is: the card it opens, and the files whose debts are written to it. */
      "party.account.holder": operation({
        input: z.object({ account: id }),
        run: ({ account: accountId }) => {
          const holder = party.accounts.get(accountId as AccountId);
          if (holder === null)
            throw practiceError("NOT_FOUND", "Kayıt bulunamadı.");
          const { name, roles } = contactOf(holder.contactId);
          const paidFor = data.db
            .prepare(
              `SELECT id, display_name AS name FROM practice_client
               WHERE account_id = ? AND deleted_at IS NULL ORDER BY display_name_sort, id`
            )
            .all(accountId) as { id: string; name: string }[];
          const own = services.clientOf(holder.contactId);
          // A relative who pays nothing is on the page of whose relative they are.
          const kin = party.links
            .relatedTo(holder.contactId)
            .map(({ contactId }) => services.clientOf(contactId))
            .find((keys) => keys !== null);
          const file = own?.clientId ?? paidFor[0]?.id ?? kin?.clientId ?? null;
          return {
            name,
            isInstitution: roles.includes("institution"),
            // Whom the practice pays: what is owed to them is a payment, not money given back.
            isSupplier: ["institution_laboratory", "institution_supplier"].some(
              (role) => roles.includes(role)
            ),
            files: paidFor.map(({ id: fileId, name: fileName }) => ({
              id: fileId,
              name: fileName,
            })),
            page: roles.includes("institution")
              ? { view: "institution", id: accountId }
              : roles.includes("owner")
                ? { view: "owner", id: holder.contactId }
                : file === null
                  ? null
                  : { view: "client", id: file },
          };
        },
      }),
      "party.account.statement": operation({
        input: z.object({
          account: id,
          from: day.optional(),
          to: day.optional(),
        }),
        run: ({ account: accountId, from, to }) =>
          account.statement(accountId, {
            cancelled: true,
            ...(from === undefined ? {} : { from }),
            ...(to === undefined ? {} : { to }),
          }),
      }),
      "party.account.debtors": operation({
        input: z.object({
          search: z.string().default(""),
          overdue: z.boolean().default(false),
          /** False: people only; what the institutions owe is read on their own page. */
          institutions: z.boolean().default(true),
          offset: z.number().int().min(0).default(0),
          limit: z.number().int().min(1).max(500).default(100),
        }),
        run: ({ search, overdue, institutions, offset, limit }) => {
          const read = (from: number, count: number) =>
            party.ledger.debtors({
              today: clock.today(),
              search,
              overdueOnly: overdue,
              offset: from,
              limit: count,
            });
          const people = () => {
            const owing = new Set(
              (
                data.db
                  .prepare(
                    `SELECT c.id AS id FROM party_contact c JOIN json_each(c.roles) r
                     WHERE r.value = 'institution' AND c.deleted_at IS NULL`
                  )
                  .all() as { id: string }[]
              ).map((row) => row.id)
            );
            const rows: ReturnType<typeof read>["rows"][number][] = [];
            for (let from = 0, total = 1; from < total; from += MOST_DEBTORS) {
              const part = read(from, MOST_DEBTORS);
              total = part.total;
              rows.push(
                ...part.rows.filter((row) => !owing.has(row.contactId))
              );
            }
            return {
              total: rows.length,
              amount: rows.reduce((sum, { balance }) => sum + balance, 0),
              rows: rows.slice(offset, offset + limit),
            };
          };
          const page = institutions ? read(offset, limit) : people();
          return {
            total: page.total,
            /** What the people of the list owe together; null when institutions stand in it. */
            amount: "amount" in page ? page.amount : null,
            rows: page.rows.map((row) => {
              const contact = contactOf(row.contactId);
              return {
                ...row,
                client: services.clientOf(row.contactId)?.clientId ?? null,
                isInstitution: contact.roles.includes("institution"),
                phone: contact.phoneE164 === "" ? null : contact.phoneE164,
              };
            }),
          };
        },
      }),
    }),
  };
};

export { partyModule };
