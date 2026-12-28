import { SALES_INVOICE_TYPES } from "@handijitcom/domain-commercial-document";
import { documentRecordService } from "@handijitcom/domain-commercial-document/sqlite";
import type { RecordService } from "@handijitcom/engine-kit";
import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import {
  INSTITUTION_STATEMENT,
  INVOICE,
  omit,
  OUTPUT_NAMES,
  practiceError,
} from "@handijitcom/engine-practice-management";
import { z } from "zod";

import { cancelling, whyOf } from "../cancelled-money";
import type { CancelWork } from "../cancelled-money";
import { day, id } from "../input";
import type { PracticeInvoices } from "../invoices";
import { walkInCard } from "../walk-in";
import type { PracticeWorld } from "../world";

type StatementRow = {
  readonly charge: string;
  readonly on: string;
  readonly client: string;
  readonly name: string;
  readonly fileNo: string;
  readonly policyNo: string;
  readonly what: string;
  readonly total: number;
  readonly share: number;
  readonly open: number;
  readonly isInvoiced: boolean;
};

/** The days asked for, both included; an end left out is open. */
type Period = {
  readonly from?: string | undefined;
  readonly to?: string | undefined;
};
const isBackwards = ({ from = "", to = "9999" }: Period): boolean => to < from;

/** What an institution owes of a period, row by row (Kurum dönem dökümü). */
const institutionRows = (
  { data }: PracticeWorld,
  { isInvoiced }: PracticeInvoices,
  { account, from = "", to = "9999" }: Period & { readonly account: string }
): readonly StatementRow[] =>
  (
    data.db
      .prepare(
        `SELECT t.id AS charge, t.charged_on AS "on", t.client_id AS client,
           c.display_name AS name, c.file_no AS fileNo, p.name AS what, t.total AS total,
           t.institution_share AS share,
           COALESCE((SELECT v.policy_no FROM practice_coverage v WHERE v.client_id = t.client_id
             AND v.institution_account_id = t.institution_account_id AND v.deleted_at IS NULL
             AND COALESCE(v.valid_from, t.charged_on) <= t.charged_on
             ORDER BY COALESCE(v.valid_from, '') DESC, v.created_at DESC, v.id DESC
             LIMIT 1), '') AS policyNo,
           COALESCE((SELECT SUM(o.open_amount) FROM party_movement m
             JOIN party_open_item o ON o.movement_id = m.id
             WHERE m.source_type = 'practice.charge' AND m.source_id = t.id
               AND m.account_id = t.institution_account_id), 0) AS open
         FROM practice_charge t JOIN practice_client c ON c.id = t.client_id
         JOIN product_product p ON p.id = t.product_id
         WHERE t.institution_account_id = ? AND t.status = 'live' AND t.deleted_at IS NULL
           AND t.charged_on BETWEEN ? AND ? ORDER BY t.charged_on, c.display_name_sort, t.id`
      )
      .all(account, from, to) as unknown as Omit<StatementRow, "isInvoiced">[]
  ).map((row) => ({
    ...row,
    isInvoiced: isInvoiced(row.charge, account),
  }));

type WaitingRow = {
  readonly charge: string;
  readonly on: string;
  readonly what: string;
  /** What this account owes of it, paid or not. */
  readonly amount: number;
};

/** What an account's invoice may still be written of: no paper of any kind names it yet. */
const waitingRows = (
  { data }: PracticeWorld,
  { isInvoiced }: PracticeInvoices,
  account: string
): readonly WaitingRow[] =>
  (
    data.db
      .prepare(
        `SELECT t.id AS charge, t.charged_on AS "on", p.name AS what,
           CASE t.payer_account_id WHEN ?1 THEN t.client_share ELSE 0 END
             + CASE t.institution_account_id WHEN ?1 THEN t.institution_share ELSE 0 END AS amount
         FROM practice_charge t JOIN product_product p ON p.id = t.product_id
         WHERE (t.payer_account_id = ?1 OR t.institution_account_id = ?1)
           AND t.status = 'live' AND t.deleted_at IS NULL AND t.external_no = ''
         ORDER BY t.charged_on DESC, t.id`
      )
      .all(account) as unknown as WaitingRow[]
  ).filter(({ amount, charge }) => amount > 0 && !isInvoiced(charge, account));

const statementChoices = z.object({
  from: day.optional(),
  to: day.optional(),
  /** Without the names and the policies: only the file numbers. */
  anonymous: z.boolean().default(false),
});
type StatementChoices = z.infer<typeof statementChoices>;

const readChoices = (given: unknown): StatementChoices => {
  const { data: choices } = statementChoices.safeParse(given);
  if (choices === undefined || isBackwards(choices))
    throw practiceError("INVALID", "Dönemi seçin.", "from");
  return choices;
};

/** The name on an account's card. */
const holderOf = ({ services }: PracticeWorld, account: string): string => {
  const holder = services.party.accounts.get(account as never);
  if (holder === null) throw practiceError("NOT_FOUND", "Kurum bulunamadı.");
  return (services.party.contacts.get(holder.contactId) as { name: string })
    .name;
};

/** The institution's paper of a period, on A4 and as a sheet. */
const registerStatement = (
  world: PracticeWorld,
  invoices: PracticeInvoices
): void => {
  const { outputs, program } = world;
  const nameOf = (account: string): string => holderOf(world, account);
  const title = OUTPUT_NAMES["institution-statement"] as string;
  outputs.register({
    code: "institution-statement",
    layouts: { A4: INSTITUTION_STATEMENT },
    title: (account) => `${title} · ${nameOf(account)}`,
    data: (account, company, params) => {
      const { from, to, anonymous } = readChoices(params);
      const rows = institutionRows(world, invoices, { account, from, to });
      return {
        company,
        document: { title, subtitle: "" },
        institution: nameOf(account),
        // The paper says which days it is of, chosen or not.
        from: from ?? rows[0]?.on ?? world.clock.today(),
        to: to ?? world.clock.today(),
        hasNames: !anonymous,
        policyLabel: program.term("coverage.no"),
        rows: anonymous
          ? rows.map((row) => ({ ...row, name: "", policyNo: "" }))
          : rows,
        total: rows.reduce((sum, { total }) => sum + total, 0),
        share: rows.reduce((sum, { share }) => sum + share, 0),
      };
    },
    excel: (account, params) => {
      const { from, to, anonymous } = readChoices(params);
      const lira = (kurus: number): number => kurus / 100;
      return {
        tables: [
          {
            name: "Kurum dökümü",
            columns: [
              { header: "Tarih", kind: "date" },
              { header: "Dosya no" },
              ...(anonymous
                ? []
                : [{ header: "Ad" }, { header: program.term("coverage.no") }]),
              { header: "İşlem" },
              { header: "Tutar", kind: "money" },
              { header: "Kurum payı", kind: "money" },
              { header: "Kalan", kind: "money" },
            ],
            rows: institutionRows(world, invoices, { account, from, to }).map(
              (row) => [
                new Date(`${row.on}T00:00:00Z`),
                row.fileNo,
                ...(anonymous ? [] : [row.name, row.policyNo]),
                row.what,
                lira(row.total),
                lira(row.share),
                lira(row.open),
              ]
            ),
          },
        ],
      };
    },
  });
};

/** `billing`: the invoices, their e-documents and the institutions' periods. */
const invoicesModule = (
  world: PracticeWorld,
  invoices: PracticeInvoices,
  cancelWork: CancelWork
): OperationTable => {
  const { bridge, operations, outputs, services } = world;
  const { documents, invoices: papers } = services;
  registerStatement(world, invoices);

  // Without a restore: a removed draft is prepared again from its charges, which may have
  // another invoice by then.
  const record = omit(
    documentRecordService(documents, {
      types: [...SALES_INVOICE_TYPES],
      row: (document) => ({
        lacks_e_document:
          document.finalizedAt !== null &&
          document.status !== "cancelled" &&
          document.eDocumentNumber === null,
      }),
      filters: {
        "no-e-document": {
          query: (value) => ({ lacksEDocument: value === true }),
        },
      },
    }),
    "restore"
  );
  const invoice = { invoice: id };

  return {
    ...bridge(INVOICE, record as unknown as RecordService),
    ...operationTable(operations, "billing", {
      "billing.invoice.draft": operation({
        input: z.object({
          account: id,
          charges: z
            .array(id)
            .min(1, "Faturaya girecek ücreti seçin.")
            .max(500),
          /** The card it is made out to; the one who pays when none is named. */
          recipient: id.nullable().default(null),
        }),
        undo: "Fatura taslağı hazırlandı",
        run: ({ account, charges, recipient }) => {
          const { id: draft, version } = invoices.draft(
            account,
            charges,
            recipient
          );
          return { id: draft, version };
        },
      }),
      /** The cards an invoice may be made out to: people, their relatives, owners, institutions. */
      "billing.invoice.recipients": operation({
        input: z.object({
          search: z.string().default(""),
          limit: z.number().int().min(1).max(100).default(20),
        }),
        run: ({ search, limit }) => {
          const { rows, total } = services.party.contacts.list({
            ...(search === "" ? {} : { query: search }),
            limit,
          });
          return {
            total,
            rows: rows
              .filter(({ id: card }) => card !== walkInCard(world))
              .map(({ id: card, name, phone, roles }) => ({
                id: card,
                name,
                detail: roles.includes("institution")
                  ? world.program.term("institution")
                  : phone,
              })),
          };
        },
      }),
      /** The charges an account's invoice may still be written of, the newest first. */
      "billing.invoice.waiting": operation({
        input: z.object({ account: id }),
        run: ({ account }) => waitingRows(world, invoices, account),
      }),
      "billing.invoice.issue": operation({
        input: z.object({
          ...invoice,
          version: z.number().int().min(1),
          /** Why its lines without VAT have none, for those that do not say it. */
          exemption: z.string().nullable().default(null),
        }),
        write: true,
        run: ({ exemption, invoice: draft, version }) => {
          invoices.need(draft);
          const issued = papers.issue(draft, version, { exemption });
          outputs.render({ output: "invoice", record: issued.id });
          return { id: issued.id, number: issued.number };
        },
      }),
      /** Why a draft's lines have no VAT, before it is issued. */
      "billing.invoice.exemption": operation({
        input: z.object({
          ...invoice,
          version: z.number().int().min(1),
          exemption: z.string(),
          lines: z.array(id).optional(),
        }),
        write: true,
        run: ({ exemption, invoice: draft, lines, version }) => {
          invoices.need(draft);
          const { id: written, version: next } = papers.exempt(
            draft,
            version,
            exemption,
            lines
          );
          return { id: written, version: next };
        },
      }),
      "billing.invoice.cancel": operation({
        input: z.object(invoice),
        write: true,
        run: ({ invoice: issued }) => {
          const { id: cancelled, number } = invoices.cancel(issued);
          return { id: cancelled, number };
        },
      }),
      "billing.invoice.return": operation({
        input: z.object({
          ...invoice,
          /** The charges given back; all that is left when none is chosen. */
          charges: z.array(id).max(500).nullable().default(null),
          ...cancelling,
        }),
        write: true,
        run: ({ invoice: issued, charges, ...said }) => {
          const { document, cancelled } = cancelWork(
            invoices.payerOf(invoices.need(issued)),
            said,
            () => invoices.giveBack(issued, { charges, reason: whyOf(said) })
          );
          outputs.render({ output: "invoice", record: document.id });
          return { id: document.id, number: document.number, cancelled };
        },
      }),
      "billing.invoice.open": operation({
        input: z.object(invoice),
        run: ({ invoice: chosen }) => {
          const document = invoices.need(chosen);
          const payer = invoices.payerOf(document);
          return {
            document,
            /** Who pays it, when it is made out to somebody else. */
            payer:
              payer === document.accountId
                ? null
                : { account: payer, name: holderOf(world, payer) },
            open:
              document.status === "cancelled" ? 0 : invoices.openOf(document),
            returned: papers.returnState(chosen),
            related: papers.related(chosen),
            /** The lines that can still be given back, by the charge each was written from. */
            returnable:
              document.finalizedAt === null ||
              document.status === "cancelled" ||
              document.type !== SALES_INVOICE_TYPES[0]
                ? []
                : documents
                    .remaining(chosen, SALES_INVOICE_TYPES[1])
                    .flatMap(({ lineId, remaining }) => {
                      const line = document.lines.find(
                        ({ id: each }) => each === lineId
                      );
                      return line?.origin == null || Number(remaining) <= 0
                        ? []
                        : [
                            {
                              charge: line.origin.id,
                              what: line.description,
                              amount: line.payableAmount,
                            },
                          ];
                    }),
          };
        },
      }),
      "billing.invoice.eInvoice.check": operation({
        input: z.object(invoice),
        run: ({ invoice: chosen }) => papers.check(chosen),
      }),
      "billing.invoice.eInvoice": operation({
        input: z.object(invoice),
        run: ({ invoice: chosen }) => papers.file(chosen),
      }),
      "billing.invoice.eArchive.portal": operation({
        input: z.object(invoice),
        run: ({ invoice: chosen }) => papers.portal(chosen),
      }),
      "billing.invoice.eDocument": operation({
        input: z.object({
          ...invoice,
          number: z.string().trim().max(40),
          uuid: z.string().trim().max(40),
        }),
        write: true,
        run: ({ invoice: chosen, number, uuid }) => {
          papers.recordEDocument(chosen, {
            number: number === "" ? null : number,
            uuid: uuid === "" ? null : uuid,
          } as never);
          return { id: chosen };
        },
      }),
      "billing.institution.statement": operation({
        input: z.object({
          account: id,
          from: day.optional(),
          to: day.optional(),
        }),
        run: (period) => {
          if (isBackwards(period))
            throw practiceError(
              "INVALID",
              "Bitiş başlangıçtan önce olamaz.",
              "to"
            );
          const rows = institutionRows(world, invoices, period);
          const sum = (of: (row: StatementRow) => number): number =>
            rows.reduce((total, row) => total + of(row), 0);
          return {
            rows,
            paper: world.settings.read("billing.paper"),
            total: sum(({ total }) => total),
            share: sum(({ share }) => share),
            open: sum(({ open }) => open),
          };
        },
      }),
    }),
  };
};

export type { StatementRow };
export { institutionRows, invoicesModule };
