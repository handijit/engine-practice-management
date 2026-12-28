import type { Row } from "@handijitcom/data";
import { createStore } from "@handijitcom/data/sqlite";
import { percentOf, rescale } from "@handijitcom/decimal";
import type { ProductId } from "@handijitcom/domain-product";
import { productRecord } from "@handijitcom/domain-product/sqlite";
import {
  clientNameSql,
  COVERAGE_RULE,
  PACKAGE,
  practiceError,
  PRICE_LIST,
  PROCEDURE_TOPICS,
  SERVICE,
} from "@handijitcom/engine-practice-management";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  operation,
  operationTable,
  tableRecord,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { uniqueKey } from "@handijitcom/data";
import { hasFile } from "@handijitcom/domain-attachment";
import type { AttachmentDocument } from "@handijitcom/domain-attachment";
import { z } from "zod";

import { VISIT_JOINS } from "../calendar";
import { needFile } from "../client";
import { day, id } from "../input";
import { PRACTICE_TABLE } from "../schema";
import type { PracticeWorld } from "../world";

/** One of a line: the quantity prices are resolved for. */
const ONE = 10_000;

/** A paper a service asks for; its file is asked for too unless the service says otherwise. */
type Paper = { readonly title: string; readonly without_file: boolean };

/** What a document without its file still has to say, by the names of its fields on the screen. */
const unwritten = ({ expiresOn, number }: AttachmentDocument): string[] => [
  ...(number.trim() === "" ? ["Belge no"] : []),
  ...(expiresOn === null ? ["Son geçerlilik tarihi"] : []),
];

/** Whether a document meets a paper: by its file or, where they are enough, its number and last day. */
const isHeld = (
  { without_file: isWithoutFile }: Paper,
  document: AttachmentDocument
): boolean =>
  hasFile(document) || (isWithoutFile && unwritten(document).length === 0);

/** A service's papers. One kept as its bare title (before 1.2.0) needs its file. */
const papersOf = (row: Readonly<Record<string, unknown>>): Paper[] =>
  (JSON.parse(row["checklist_json"] as string) as (Paper | string)[]).map(
    (paper) =>
      typeof paper === "string" ? { title: paper, without_file: false } : paper
  );
/** The papers of a `rows` field as they are kept. */
const papersIn = (value: unknown): Paper[] =>
  (
    (value ?? []) as readonly { title: string; without_file?: boolean | null }[]
  ).map(({ title, without_file: isWithoutFile }) => ({
    title,
    without_file: isWithoutFile === true,
  }));

/** The stages of a service, kept as their titles. */
const stagesOf = (row: Readonly<Record<string, unknown>>): string[] =>
  JSON.parse(row["stage_chain_json"] as string) as string[];
/** A `rows` field of titles as it is kept. */
const titlesIn = (value: unknown): string[] =>
  ((value ?? []) as readonly { title: string }[]).map(({ title }) => title);

/** A service's or a package's card, its row beside it with the card's own id. */
const cardRecord = (
  { data, services: { products } }: PracticeWorld,
  {
    table,
    codePrefix,
    read,
    write,
    uses,
    canRestore = () => undefined,
  }: {
    readonly table: "package" | "service";
    readonly codePrefix: string;
    readonly read: (
      row: Readonly<Record<string, unknown>>
    ) => Readonly<Record<string, unknown>>;
    readonly write: (
      value: (field: string) => unknown
    ) => Readonly<Record<string, unknown>>;
    /** What stops the card's removal: a query over its id that names the user. */
    readonly uses: readonly string[];
    /** Throws when what the removed row stands on is gone. */
    readonly canRestore?: (row: Row) => void;
  }
): RecordService => {
  const store = createStore(data, PRACTICE_TABLE[table]);
  const name = PRACTICE_TABLE[table].name;
  const record = productRecord(data, products, {
    kinds: ["service"],
    codePrefix,
    extra: {
      read: ({ exemptionCode, id: cardId }) => ({
        exemption: exemptionCode,
        ...read(store.require(cardId)),
      }),
      input: (draft, { value }) => ({
        ...draft,
        exemptionCode: value("exemption") as string | null,
      }),
      // Services and packages are both service cards: each list has its own.
      filter: ({ discipline }) =>
        (
          data.db
            .prepare(
              `SELECT id FROM ${name} WHERE deleted_at IS NULL${
                Array.isArray(discipline)
                  ? " AND discipline IN (SELECT value FROM json_each(?))"
                  : ""
              }`
            )
            .all(
              ...(Array.isArray(discipline) ? [JSON.stringify(discipline)] : [])
            ) as { id: ProductId }[]
        ).map((row) => row.id),
      save: (cardId, { value, card }) => {
        const row = { product_id: cardId, ...write(value) };
        if (card === null) store.insert({ id: cardId, ...row });
        else
          store.update(cardId, store.require(cardId)["version"] as number, row);
      },
      restore: (cardId) => {
        const gone = store.get(cardId, { deleted: true }) as Row;
        canRestore(gone);
        store.restore(cardId, gone["version"] as number);
      },
    },
  });
  const remove = (item: { id: string; version: number }): void => {
    for (const sql of uses) {
      const user = data.db.prepare(sql).get(item.id) as
        { name: string } | undefined;
      if (user !== undefined)
        throw practiceError(
          "BLOCKED",
          `“${user.name}” bunu kullanıyor; önce oradan çıkarın ya da kullanımdan kaldırın.`
        );
    }
    record.remove(item);
    store.remove(item.id, store.require(item.id)["version"] as number);
  };
  return {
    ...record,
    remove,
    undoInsert: (item) => {
      remove(item);
    },
  };
};

/** The rule a service's card names: one that counts days after a service. */
const stepRule = (
  { services: { followups } }: PracticeWorld,
  ruleId: string | null
): string | null => {
  if (
    ruleId !== null &&
    followups.rules.list().find((rule) => rule.id === ruleId)?.trigger !==
      "service_done"
  )
    throw practiceError(
      "INVALID",
      "“Yapılan hizmetten sonra” türünde bir takip kuralı seçin.",
      "followup_rule"
    );
  return ruleId;
};

const serviceRecord = (world: PracticeWorld): RecordService =>
  cardRecord(world, {
    table: "service",
    codePrefix: "H-",
    read: (row) => ({
      duration: row["duration_min"],
      prep_time: row["prep_min"],
      discipline: row["discipline"] === "" ? null : row["discipline"],
      followup_rule: row["followup_rule_id"],
      supplies: JSON.parse(row["consumables_json"] as string) as unknown,
      checklist: papersOf(row),
      stages: stagesOf(row).map((title) => ({ title })),
      ...Object.fromEntries(
        PROCEDURE_TOPICS.map(({ field }) => [
          field,
          (
            JSON.parse(row["consent_json"] as string) as Readonly<
              Record<string, string>
            >
          )[field] ?? null,
        ])
      ),
    }),
    write: (value) => ({
      duration_min: value("duration"),
      prep_min: value("prep_time"),
      discipline: value("discipline") ?? "",
      followup_rule_id: stepRule(
        world,
        value("followup_rule") as string | null
      ),
      consumables_json: value("supplies") ?? [],
      checklist_json: papersIn(value("checklist")),
      stage_chain_json: titlesIn(value("stages")),
      consent_json: Object.fromEntries(
        PROCEDURE_TOPICS.flatMap(({ field }) => {
          const text = value(field);
          return typeof text === "string" && text !== "" ? [[field, text]] : [];
        })
      ),
    }),
    uses: [
      `SELECT p.name AS name FROM practice_package k JOIN product_product p ON p.id = k.product_id
        WHERE k.service_id = ? AND k.deleted_at IS NULL LIMIT 1`,
      `SELECT l.name AS name FROM product_price_list_line x
        JOIN product_price_list l ON l.id = x.price_list_id AND l.deleted_at IS NULL
        WHERE x.product_id = ? AND x.deleted_at IS NULL LIMIT 1`,
      `SELECT c.name AS name FROM practice_coverage_rule r
        JOIN party_account a ON a.id = r.institution_account_id
        JOIN party_contact c ON c.id = a.contact_id
        WHERE r.service_id = ? AND r.deleted_at IS NULL LIMIT 1`,
      // Work that is still to be done with it: its charge is written from the card.
      `SELECT ${clientNameSql("c")} AS name FROM practice_plan_item i
        JOIN practice_plan p ON p.id = i.plan_id AND p.deleted_at IS NULL
        JOIN practice_client c ON c.id = p.client_id
        WHERE i.service_id = ? AND i.deleted_at IS NULL
          AND i.status NOT IN ('declined', 'done', 'cancelled') LIMIT 1`,
      `SELECT COALESCE(${clientNameSql("c")}, g.name) AS name FROM practice_appointment t
        ${VISIT_JOINS}
        LEFT JOIN practice_client c ON c.id = t.client_id
        LEFT JOIN practice_client_group g ON g.id = t.group_id
        WHERE t.service_id = ? AND t.deleted_at IS NULL
          AND COALESCE(s.status, n.status) IN ('booked', 'planned', 'arrived') LIMIT 1`,
      `SELECT ${clientNameSql("c")} AS name FROM practice_waitlist w
        JOIN practice_client c ON c.id = w.client_id
        WHERE w.service_id = ? AND w.deleted_at IS NULL
          AND w.status IN ('open', 'offered') LIMIT 1`,
    ],
  });

const packageRecord = (world: PracticeWorld): RecordService =>
  cardRecord(world, {
    table: "package",
    codePrefix: "P-",
    read: (row) => ({
      service: row["service_id"],
      sessions: row["sessions"],
      valid_days: row["valid_days"],
    }),
    write: (value) => ({
      service_id: value("service"),
      sessions: value("sessions"),
      valid_days: value("valid_days"),
    }),
    uses: [],
    canRestore: (row) => {
      if (
        world.services.products.products.get(row["service_id"] as ProductId) ===
        null
      )
        throw practiceError(
          "CONFLICT",
          "Bu paketin hizmeti silinmiş; önce hizmeti geri getirin."
        );
    },
  });

/** An institution's list: domain-product's prices, and whose they are beside it. */
const priceListRecord = ({
  data,
  services: { products },
}: PracticeWorld): RecordService => {
  const lists = products.priceLists;
  const listOf = (row: { readonly id: string }): string =>
    (
      data.db
        .prepare(
          "SELECT price_list_id AS id FROM practice_price_list WHERE id = ?"
        )
        .get(row.id) as { id: string }
    ).id;
  const linesOf = (listId: string) =>
    data.db
      .prepare(
        // A service removed while the list was away has no price in it.
        `SELECT x.id AS id, x.version AS version, x.product_id AS service, x.price AS price
         FROM product_price_list_line x
         JOIN product_product p ON p.id = x.product_id AND p.deleted_at IS NULL
         WHERE x.price_list_id = ? AND x.deleted_at IS NULL ORDER BY x.created_at, x.id`
      )
      .all(listId) as {
      id: string;
      version: number;
      service: string;
      price: number;
    }[];
  const { get, list, save, remove, restore } = tableRecord(data, {
    table: PRACTICE_TABLE.price_list,
    joins: `JOIN product_price_list l ON l.id = t.price_list_id
      JOIN party_account a ON a.id = t.institution_account_id
      JOIN party_contact c ON c.id = a.contact_id`,
    select: `l.name AS name, t.institution_account_id AS institution,
      l.valid_from AS valid_from, l.valid_to AS valid_to,
      (SELECT COUNT(*) FROM product_price_list_line x
        JOIN product_product p ON p.id = x.product_id AND p.deleted_at IS NULL
        WHERE x.price_list_id = l.id AND x.deleted_at IS NULL) AS line_count`,
    search: "practice_fold(l.name || ' ' || c.name)",
    name: "l.name_sort",
    filters: { institution: "t.institution_account_id" },
    read: (row) => ({
      lines: linesOf(listOf(row)).map(({ service, price }) => ({
        service,
        price,
      })),
    }),
    write: ({ value, previous }) => {
      const lines = (value("lines") ?? []) as readonly {
        service: string;
        price: number;
      }[];
      if (new Set(lines.map(({ service }) => service)).size < lines.length)
        throw practiceError("INVALID", "Bir hizmet iki kez yazılmış.", "lines");
      const from = value("valid_from") as string | null;
      const to = value("valid_to") as string | null;
      if (from !== null && to !== null && to < from)
        throw practiceError(
          "INVALID",
          "Bitiş başlangıçtan önce olamaz.",
          "valid_to"
        );
      const known = previous === null ? null : listOf(previous);
      const listId = lists.save({
        id: known as never,
        ...(known === null
          ? {}
          : { version: lists.get(known as never)?.version as number }),
        name: value("name") as string,
        currency: "TRY",
        pricesIncludeVat: true,
        validFrom: from,
        validTo: to,
      });
      const kept = new Map(linesOf(listId).map((line) => [line.service, line]));
      for (const { service, price } of lines) {
        const line = kept.get(service);
        kept.delete(service);
        if (line?.price !== price)
          lists.saveLine({
            id: (line?.id ?? null) as never,
            ...(line === undefined ? {} : { version: line.version }),
            priceListId: listId,
            productId: service as ProductId,
            price: price as never,
          });
      }
      for (const { id: lineId } of kept.values())
        lists.removeLine(lineId as never);
      return {
        price_list_id: listId,
        institution_account_id: value("institution"),
      };
    },
  });
  return {
    get,
    list,
    save,
    remove: (item, previous) => {
      const listId = listOf(previous);
      remove(item, previous);
      lists.remove(listId as never);
    },
    restore: (item) => {
      lists.restore(listOf(item) as never);
      return restore(item);
    },
  };
};

type RuleRow = {
  readonly kind: "excluded" | "fixed" | "percent";
  readonly value: number | null;
};

const ruleRecord = ({ data }: PracticeWorld): RecordService =>
  tableRecord(data, {
    table: PRACTICE_TABLE.coverage_rule,
    joins: `JOIN party_account a ON a.id = t.institution_account_id
      JOIN party_contact c ON c.id = a.contact_id
      LEFT JOIN product_product p ON p.id = t.service_id`,
    select: `c.name || CASE WHEN p.id IS NULL THEN '' ELSE ' · ' || p.name END AS name,
      t.institution_account_id AS institution, t.service_id AS service,
      t.kind AS share_kind, CASE t.kind WHEN 'percent' THEN t.value END AS rate,
      CASE t.kind WHEN 'fixed' THEN t.value END AS amount`,
    search: "practice_fold(c.name || ' ' || COALESCE(p.name, ''))",
    // The rule of everything else stands under the services' own.
    name: "c.name_sort, p.name_sort IS NULL, p.name_sort",
    filters: { institution: "t.institution_account_id" },
    write: ({ value, previous }) => {
      const institution = value("institution") as string;
      const service = value("service") as string | null;
      if (
        data.db
          .prepare(
            `SELECT 1 FROM practice_coverage_rule WHERE institution_account_id = ?
              AND COALESCE(service_id, '') = ? AND id <> ? AND deleted_at IS NULL`
          )
          .get(institution, service ?? "", previous?.id ?? "") !== undefined
      )
        throw practiceError(
          "CONFLICT",
          "Bu kurumun bu hizmet için kuralı var; onu değiştirin.",
          "service"
        );
      const kind = value("share_kind") as RuleRow["kind"];
      return {
        institution_account_id: institution,
        service_id: service,
        kind,
        value: {
          percent: value("rate"),
          fixed: value("amount"),
          excluded: null,
        }[kind],
      };
    },
  });

/** What a service costs, and who pays which part of it. */
type ResolvedPrice = {
  readonly price: number;
  readonly vatRate: number;
  readonly source: "card" | "price_list";
  readonly institutionShare: number;
  readonly clientShare: number;
  /** The institution pays nothing of it by its rule. */
  readonly isExcluded: boolean;
};

type PracticePrices = {
  readonly resolve: (question: {
    readonly service: string;
    readonly institution?: string | null | undefined;
    readonly date: string;
  }) => ResolvedPrice;
  /** What an institution pays of an amount, for so many of a service. */
  readonly shareOf: (question: {
    readonly service: string;
    readonly institution: string | null;
    readonly total: number;
    readonly quantity: number;
  }) => number;
};

/** `services.price.resolve`, for the operation and the modules that charge. */
const createPrices = ({
  data,
  services: { products },
}: Pick<PracticeWorld, "data" | "services">): PracticePrices => {
  /** The service's own rule before the institution's general one. */
  const ruleOf = (
    institution: string | null,
    service: string
  ): RuleRow | undefined =>
    data.db
      .prepare(
        `SELECT kind, value FROM practice_coverage_rule
         WHERE institution_account_id = ? AND (service_id = ? OR service_id IS NULL)
           AND deleted_at IS NULL ORDER BY service_id IS NULL LIMIT 1`
      )
      .get(institution, service) as RuleRow | undefined;
  const shareOf: PracticePrices["shareOf"] = ({
    service,
    institution,
    total,
    quantity,
  }) => {
    const rule = ruleOf(institution, service);
    if (rule === undefined || rule.kind === "excluded") return 0;
    return rule.kind === "fixed"
      ? Math.min((rule.value as number) * quantity, total)
      : percentOf(total as never, rule.value as never);
  };
  return {
    shareOf,
    resolve: ({ service, institution = null, date }) => {
      const card = products.products.get(service as ProductId);
      if (card === null)
        throw practiceError("NOT_FOUND", "Hizmet bulunamadı.", "service");
      // Of the lists in force on the day, the one that began last.
      const list = data.db
        .prepare(
          `SELECT l.id AS id FROM practice_price_list t
         JOIN product_price_list l ON l.id = t.price_list_id AND l.deleted_at IS NULL
         JOIN product_price_list_line x ON x.price_list_id = l.id AND x.product_id = ?1
           AND x.deleted_at IS NULL
         WHERE t.institution_account_id = ?2 AND t.deleted_at IS NULL
           AND COALESCE(l.valid_from, ?3) <= ?3 AND COALESCE(l.valid_to, ?3) >= ?3
         ORDER BY l.valid_from DESC, l.created_at DESC LIMIT 1`
        )
        .get(service, institution, date) as { id: string } | undefined;
      const found = products.priceLists.resolve({
        productId: service as ProductId,
        priceListId: (list?.id ?? null) as never,
        date,
        quantity: ONE as never,
      });
      // A service always has its price (the record's own rule).
      const price = rescale(found.price as number, 4, 2);
      const share = shareOf({
        service,
        institution,
        total: price,
        quantity: 1,
      });
      return {
        price,
        vatRate: card.vat.sale.rate,
        source: found.source === "price_list" ? "price_list" : "card",
        institutionShare: share,
        // The kuruş left over is the client's (engine document section 3.4/4).
        clientShare: price - share,
        isExcluded: ruleOf(institution, service)?.kind === "excluded",
      };
    },
  };
};

/** `services`: what is done here, what it costs and what an institution pays of it. */
const servicesModule = (world: PracticeWorld): OperationTable => {
  const { bridge, data, operations, services } = world;
  const { attachments } = services;
  const prices = createPrices(world);
  const checklists = createStore(data, PRACTICE_TABLE.service);
  return {
    ...bridge(SERVICE, serviceRecord(world)),
    ...bridge(PACKAGE, packageRecord(world)),
    ...bridge(PRICE_LIST, priceListRecord(world)),
    ...bridge(COVERAGE_RULE, ruleRecord(world)),
    ...operationTable(operations, "services", {
      "services.price.resolve": operation({
        input: z.object({
          service: id,
          institution: id.nullable().optional(),
          date: day,
        }),
        run: prices.resolve,
      }),
      /** A service's papers, and which of them the file has and still counts. */
      "services.checklist": operation({
        input: z.object({ service: id, client: id }),
        run: ({ service, client }) => {
          const row = checklists.get(service);
          if (row === undefined)
            throw practiceError("NOT_FOUND", "Hizmet bulunamadı.");
          const today = world.clock.today();
          const documents = attachments.listDocuments({
            entity: { type: "practice.client", id: needFile(world, client).id },
          });
          return {
            items: papersOf(row).map((paper) => {
              const { title } = paper;
              const written = documents.filter(
                ({ category }) => uniqueKey(category) === uniqueKey(title)
              );
              const own = written.filter((document) => isHeld(paper, document));
              return {
                title,
                isThere: own.length > 0,
                /** Written down, but its file is still to be added. */
                lacksFile:
                  own.length === 0 && written.length > 0 && !paper.without_file,
                /** The fields still to be written, of the document that lacks the fewest. */
                lacks:
                  own.length === 0 && paper.without_file
                    ? (written
                        .map(unwritten)
                        .sort((a, b) => a.length - b.length)[0] ?? [])
                    : [],
                isExpired:
                  own.length > 0 &&
                  own.every(
                    ({ expiresOn }) => expiresOn !== null && expiresOn < today
                  ),
              };
            }),
          };
        },
      }),
    }),
  };
};

export type { PracticePrices, ResolvedPrice };
export { createPrices, servicesModule };
