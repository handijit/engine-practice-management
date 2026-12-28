import type { Pct2 } from "@handijitcom/decimal";
import {
  createStore,
  mergeRecords,
  readCompany,
} from "@handijitcom/data/sqlite";
import { createAttachmentStore } from "@handijitcom/domain-attachment/sqlite";
import { BILLING_SCHEDULE_MOVEMENT_KINDS } from "@handijitcom/domain-billing-schedule";
import { createBillingScheduleService } from "@handijitcom/domain-billing-schedule/sqlite";
import type { BillingScheduleService } from "@handijitcom/domain-billing-schedule/sqlite";
import { SALES_INVOICE_TYPES } from "@handijitcom/domain-commercial-document";
import type { PartyInput } from "@handijitcom/domain-commercial-document";
import {
  COMMERCIAL_DOCUMENT_TABLES,
  createCommercialDocumentService,
  createSalesInvoices,
} from "@handijitcom/domain-commercial-document/sqlite";
import type {
  CommercialDocumentService,
  SalesInvoices,
} from "@handijitcom/domain-commercial-document/sqlite";
import { createCommissionService } from "@handijitcom/domain-commission/sqlite";
import { createCustomFieldStore } from "@handijitcom/domain-custom-field/sqlite";
import { createDynamicFormService } from "@handijitcom/domain-dynamic-form/sqlite";
import { createEmployeeService } from "@handijitcom/domain-employee/sqlite";
import { createEntitlementService } from "@handijitcom/domain-entitlement/sqlite";
import type { Account, AccountId, Contact } from "@handijitcom/domain-party";
import { createPartyStore } from "@handijitcom/domain-party/sqlite";
import type { PartyStore } from "@handijitcom/domain-party/sqlite";
import { createProductService } from "@handijitcom/domain-product/sqlite";
import {
  createSchedulingService,
  staffResources,
} from "@handijitcom/domain-scheduling/sqlite";
import type { StaffResources } from "@handijitcom/domain-scheduling/sqlite";
import { createStockService } from "@handijitcom/domain-stock/sqlite";
import { createTreasuryService } from "@handijitcom/domain-treasury/sqlite";
import type { TreasuryService } from "@handijitcom/domain-treasury/sqlite";
import {
  COMMISSION_WORDS,
  PRACTICE_RECORD_TYPES,
  RESOURCE_KINDS,
} from "@handijitcom/engine-practice-management";
import type { PracticeProgramDefinition } from "@handijitcom/engine-practice-management";
import type { TableDefinition } from "@handijitcom/data";
import type { EngineContext } from "@handijitcom/engine-kit/sqlite";
import { sortKeyTr } from "@handijitcom/tr";

import { createDraftNames } from "./draft-names";
import type { ClientKeys, PracticeHooks } from "./hooks";
import { createFollowups } from "./followups";
import type { PracticeFollowups } from "./followups";
import { PRACTICE_TABLE, PRACTICE_TABLES } from "./schema";

/** The columns of `tables` that name a record of `table`. */
const referencesTo = (
  table: string,
  tables: readonly TableDefinition[] = PRACTICE_TABLES
) =>
  tables.flatMap(({ columns, name }) =>
    Object.entries(columns).flatMap(([column, { references }]) =>
      references === table ? [{ table: name, column }] : []
    )
  );

const ACCOUNT_REFERENCES = referencesTo("party_account");

type Mover = {
  readonly moveSubject: (type: string, from: string, to: string) => unknown;
};

/** The domain packages' services of one open file. */
type PracticeServices = {
  readonly party: PartyStore;
  readonly treasury: TreasuryService;
  readonly billingSchedule: BillingScheduleService;
  readonly documents: CommercialDocumentService;
  /** The sales invoices and their e-documents (ORTAK section 13). */
  readonly invoices: SalesInvoices;
  readonly followups: PracticeFollowups;
  /** The night's look at whom to call, in a program that calls. */
  readonly lookAgain: () => void;
  readonly attachments: ReturnType<typeof createAttachmentStore>;
  readonly customFields: ReturnType<typeof createCustomFieldStore>;
  readonly forms: ReturnType<typeof createDynamicFormService>;
  readonly employee: ReturnType<typeof createEmployeeService>;
  readonly products: ReturnType<typeof createProductService>;
  readonly stock: ReturnType<typeof createStockService>;
  readonly scheduling: ReturnType<typeof createSchedulingService>;
  /** The staff in the calendar, each a resource with their hours. */
  readonly plan: StaffResources;
  readonly entitlement: ReturnType<typeof createEntitlementService>;
  readonly commission: ReturnType<typeof createCommissionService>;
  /** The person's file on a card, with the card's own account; null without one. */
  readonly clientOf: (contactId: string) => ClientKeys | null;
  /** One file of two: every link of the one that goes moves to the one that stays. */
  readonly mergeFiles: (fromId: string, toId: string) => void;
  /** Whether a live row of the engine names the file. */
  readonly isFileUsed: (clientId: string) => boolean;
  /** Whether a live row of the engine, of the sector or of the calendar names one of the staff. */
  readonly isStaffUsed: (staffId: string) => boolean;
  /** Writes a card's name on the files that carry it, after the card changed. */
  readonly syncNames: (contactId: string) => void;
  /** Makes the draft invoices say what the cards say, after one changed or two became one. */
  readonly followCards: () => void;
  /** Tells the services a second card's decisions moved; the privacy service sets it. */
  readonly onContactMerge: ((from: string, to: string) => void)[];
};

/** Makes the domain packages' services over the file, each told what the others need. */
const createServices = (
  { data, events }: EngineContext,
  hooks: PracticeHooks,
  /** The sector's own: what names a file in them moves and stays with it as the engine's does. */
  sectorTables: readonly TableDefinition[],
  {
    followups: followupKinds,
    isModuleOn,
    text,
  }: Pick<PracticeProgramDefinition, "followups" | "isModuleOn" | "text">,
  /** The company's VAT rate as it is now, for a card and a group without one. */
  companyRate: () => Pct2 | null
): PracticeServices => {
  const ownTables = [...PRACTICE_TABLES, ...sectorTables];
  const isNamedIn = (
    references: ReturnType<typeof referencesTo>,
    id: string
  ): boolean =>
    references.some(
      ({ table, column }) =>
        data.db
          .prepare(
            `SELECT 1 FROM ${table} t WHERE t.${column} = ? AND t.deleted_at IS NULL${
              // A removed group keeps its members' rows for its way back; they hold nobody.
              table === PRACTICE_TABLE.client_group_member.name
                ? ` AND EXISTS (SELECT 1 FROM ${PRACTICE_TABLE.client_group.name} g
                    WHERE g.id = t.group_id AND g.deleted_at IS NULL)`
                : ""
            } LIMIT 1`
          )
          .get(id) !== undefined
    );
  const clientReferences = referencesTo(PRACTICE_TABLE.client.name, ownTables);
  const staffReferences = referencesTo("employee_staff", ownTables);
  const onEvent = events.emit;
  const clients = createStore(data, PRACTICE_TABLE.client);
  const members = createStore(data, PRACTICE_TABLE.client_group_member);
  const onContactMerge: ((from: string, to: string) => void)[] = [];

  const clientOf = (contactId: string): ClientKeys | null =>
    (data.db
      .prepare(
        `SELECT c.id AS clientId, c.contact_id AS contactId, a.id AS accountId
         FROM practice_client c JOIN party_account a ON a.contact_id = c.contact_id
           AND a.deleted_at IS NULL
         WHERE c.contact_id = ? AND c.kind = 'person' AND c.deleted_at IS NULL
         ORDER BY a.created_at, a.id LIMIT 1`
      )
      .get(contactId) as ClientKeys | undefined) ?? null;

  /** Whom an account is of: an account has its contact as long as it lives. */
  const contactOf = (accountId: string): Contact =>
    party.contacts.get(
      (party.accounts.get(accountId as AccountId) as Account).contactId
    ) as Contact;

  /** A card as an invoice names it. */
  const partyOf = (accountId: string): PartyInput => {
    const contact = contactOf(accountId);
    return { ...contact, phone: contact.phoneE164 };
  };

  const syncNames: PracticeServices["syncNames"] = (contactId) => {
    const keys = clientOf(contactId);
    if (keys === null) return;
    const file = clients.require(keys.clientId);
    const { name } = party.contacts.get(contactId as never) as Contact;
    if (file["display_name"] === name) return;
    clients.update(keys.clientId, file["version"] as number, {
      display_name: name,
      display_name_sort: sortKeyTr(name),
    });
  };

  /**
   * Two files of one person become one. What the file that goes knows and the other does not is
   * kept: an allergy written on one of them is never lost.
   */
  const mergeFiles = (fromId: string, toId: string): void => {
    const from = clients.require(fromId);
    const to = clients.require(toId);
    const notes = [to["alert_note"], from["alert_note"]] as string[];
    clients.update(toId, to["version"] as number, {
      alert_note: [...new Set(notes.filter((note) => note !== ""))].join("\n"),
      birth_date: to["birth_date"] ?? from["birth_date"],
      sex: to["sex"] === "unknown" ? from["sex"] : to["sex"],
      primary_staff_id: to["primary_staff_id"] ?? from["primary_staff_id"],
      species: to["species"] ?? from["species"],
      neutered:
        (to["neutered"] ?? "unknown") === "unknown"
          ? from["neutered"]
          : to["neutered"],
      ...Object.fromEntries(
        ["source", "breed", "color", "passport_no"].map((field) => [
          field,
          to[field] === "" ? from[field] : to[field],
        ])
      ),
    });
    // Both in one group is one membership; the one that goes would meet it.
    const groups = new Set(
      members
        .list({ where: "client_id = ?", params: [toId] })
        .map((row) => row["group_id"])
    );
    for (const row of members.list({
      where: "client_id = ?",
      params: [fromId],
    }))
      if (groups.has(row["group_id"]))
        members.remove(row["id"] as string, row["version"] as number);
    for (const mover of movers)
      mover.moveSubject(PRACTICE_RECORD_TYPES.client, fromId, toId);
    mergeRecords(data, {
      table: PRACTICE_TABLE.client,
      fromId,
      toId,
      references: clientReferences,
    });
    // No two live files have one chip: it comes when the other is gone.
    if (to["microchip"] === "" && from["microchip"] !== "")
      clients.update(toId, clients.require(toId)["version"] as number, {
        microchip: from["microchip"],
      });
    hooks.events.emit({ type: "practice.client.merged", fromId, toId });
  };

  /**
   * Who pays for the one file: the relative the kept one names, else the other's. Only one
   * relative pays and one is called first; the marks of the others go.
   */
  const mergePayers = (going: ClientKeys, kept: ClientKeys): void => {
    const file = clients.require(kept.clientId);
    const theirs = clients.require(going.clientId)["account_id"] as string;
    const isOwn = file["account_id"] === kept.accountId;
    const accountId =
      isOwn && theirs !== going.accountId
        ? theirs
        : (file["account_id"] as string);
    clients.update(kept.clientId, file["version"] as number, {
      account_id: accountId,
    });
    const payer = party.accounts.get(accountId as AccountId)?.contactId;
    let hasPrimary = false;
    for (const link of [kept, going].flatMap(({ contactId }) =>
      party.links.list(contactId as never)
    )) {
      const isPayer = link.isPayer && link.relatedId === payer;
      const isPrimary = link.isPrimary && !hasPrimary;
      hasPrimary ||= link.isPrimary;
      if (isPayer !== link.isPayer || isPrimary !== link.isPrimary)
        party.links.save({
          id: link.id,
          version: link.version,
          contactId: link.contactId,
          relatedId: link.relatedId,
          isPayer,
          isPrimary,
        });
    }
  };

  const mergeContacts = (from: string, to: string): void => {
    const going = clientOf(from);
    const kept = clientOf(to);
    if (going !== null && kept !== null) mergePayers(going, kept);
    if (going !== null && kept !== null)
      mergeFiles(going.clientId, kept.clientId);
    // An owner's animals, or the one file there is.
    for (const row of clients.list({
      where: "contact_id = ?",
      params: [from],
    }))
      clients.update(row["id"] as string, row["version"] as number, {
        contact_id: to,
      });
    for (const mover of movers)
      mover.moveSubject(PRACTICE_RECORD_TYPES.contact, from, to);
    for (const move of onContactMerge) move(from, to);
  };

  /** The payer of a file, a policy's institution, a coverage rule: the engine's own columns. */
  const mergeAccounts = (from: string, to: string): void => {
    treasury.movePartyAccount(from as never, to as never);
    documents.movePartyAccount(from, to);
    billingSchedule.movePartyAccount(from as never, to as never);
    for (const mover of movers)
      mover.moveSubject(PRACTICE_RECORD_TYPES.account, from, to);
    // Both institutions had a rule for the service: the one that stays keeps its own.
    const rules = createStore(data, PRACTICE_TABLE.coverage_rule);
    const scopes = new Set(
      rules
        .list({ where: "institution_account_id = ?", params: [to] })
        .map((row) => row["service_id"])
    );
    for (const row of rules.list({
      where: "institution_account_id = ?",
      params: [from],
    }))
      if (scopes.has(row["service_id"]))
        rules.remove(row["id"] as string, row["version"] as number);
    for (const { table, column } of ACCOUNT_REFERENCES) {
      const store = createStore(
        data,
        PRACTICE_TABLES.find(({ name }) => name === table) as never
      );
      for (const row of store.list({
        where: `${column} = ?`,
        params: [from],
      }))
        store.update(row["id"] as string, row["version"] as number, {
          [column]: to,
        });
    }
  };

  const treasury = createTreasuryService(data, {
    ledger: () => party.ledger,
    onEvent,
    requireReversalReason: true,
    // 1.000 TL: a day end that far from the count is asked about.
    ask: { overDebt: true, largeDifference: 100_000 as never },
  });
  const party = createPartyStore(data, {
    cash: treasury.cashBridge,
    kinds: BILLING_SCHEDULE_MOVEMENT_KINDS,
    onEvent,
    // A card is not only a patient's: it may own an animal or be a child's parent.
    isContactInUse: (contactId) =>
      clients.count({ where: "contact_id = ?", params: [contactId] }) > 0 ||
      party.links.relatedTo(contactId).length > 0
        ? "Başka bir dosyada sahip ya da yakın olarak geçen kişi silinmez."
        : null,
    onContactMerge: mergeContacts,
    onAccountMerge: mergeAccounts,
    onContactUnmerge: () => lookAgain(),
    // A file and a draft invoice that go back are found by the words they go back to.
    tables: [...PRACTICE_TABLES, ...Object.values(COMMERCIAL_DOCUMENT_TABLES)],
  });
  const billingSchedule = createBillingScheduleService(data, {
    ledger: party.ledger,
    onEvent,
    texts: {
      errors: {
        planPaid:
          "Planın ödenmiş taksiti var; önce o tahsilatı geri alın, sonra planı iptal edin.",
      },
    },
  });
  const documents = createCommercialDocumentService(data, {
    ledger: () => party.ledger,
    partyOf,
    unpostedTypes: [...SALES_INVOICE_TYPES, "proforma"],
    onEvent,
  });
  const employee = createEmployeeService(data, {
    contacts: party.contacts,
    onEvent,
  });
  const calls = createFollowups(data, followupKinds, text);
  // What the rules find is nobody's work: it does not hold a merge that is taken back.
  const followups: PracticeFollowups = {
    ...calls,
    look: (clientId) =>
      party.contacts.derived(() => {
        calls.look(clientId);
      }),
    lookAll: () => party.contacts.derived(calls.lookAll),
  };
  const lookAgain = (): void => {
    if (isModuleOn("followups")) followups.lookAll();
  };
  const attachments = createAttachmentStore(data);
  const customFields = createCustomFieldStore(data);
  // The whole file is held in memory: long forms take a third of the room this way.
  const forms = createDynamicFormService(data, {
    onEvent,
    answersTogether: true,
  });
  const products = createProductService(data, {
    onEvent,
    companyRate,
  });
  const stock = createStockService(data, {
    onEvent,
    // Work never waits for the stock; a lot still never goes below zero.
    negativeStock: () => "allow",
  });
  const scheduling = createSchedulingService(data, {
    onEvent,
    resources: Object.fromEntries(
      RESOURCE_KINDS.map(({ value }) => [
        value,
        {
          capacity: ({ attributes }) => attributes["capacity"] as number,
        },
      ])
    ),
  });
  const entitlement = createEntitlementService(data, {
    onEvent,
    texts: {
      errors: {
        packageClosed:
          "Bu paket iptal edilmiş. Önce dosyanın planlar sekmesinde paketin satırındaki “İptali geri al”a basın.",
      },
    },
  });
  const commission = createCommissionService(data, {
    staff: employee.staff as never,
    texts: COMMISSION_WORDS,
    onEvent,
  });
  const movers: readonly Mover[] = [
    attachments,
    commission,
    employee,
    entitlement,
    forms,
    followups,
    products,
    scheduling,
    stock,
  ];
  return {
    party,
    treasury,
    billingSchedule,
    documents,
    invoices: createSalesInvoices(documents, {
      contactOf,
      company: () => readCompany(data),
      eInvoice: true,
      // A person, an owner or an institution: whoever pays.
      customer: { name: "Ödeyen", of: "ödeyenin" },
    }),
    followups,
    lookAgain,
    attachments,
    customFields,
    forms,
    employee,
    products,
    stock,
    scheduling,
    plan: staffResources(data, scheduling, {
      subjectType: PRACTICE_RECORD_TYPES.staff,
    }),
    entitlement,
    commission,
    clientOf,
    mergeFiles,
    isFileUsed: (clientId) => isNamedIn(clientReferences, clientId),
    isStaffUsed: (staffId) =>
      isNamedIn(staffReferences, staffId) ||
      // The calendar keeps no holding of an appointment that is gone.
      data.db
        .prepare(
          `SELECT 1 FROM scheduling_allocation h
           JOIN scheduling_resource r ON r.id = h.resource_id
           WHERE r.subject_type = '${PRACTICE_RECORD_TYPES.staff}' AND r.subject_id = ? LIMIT 1`
        )
        .get(staffId) !== undefined,
    syncNames,
    followCards: createDraftNames(data, documents, party, partyOf),
    onContactMerge,
  };
};

export type { PracticeServices };
export { createServices };
