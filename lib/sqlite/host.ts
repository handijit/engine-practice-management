import type { DataHost } from "@handijitcom/data/node";
import type { PracticeProgramDefinition } from "@handijitcom/engine-practice-management";
import {
  DATABASE_FILE,
  RECORDS,
} from "@handijitcom/engine-practice-management";
import type { RecordDefinition } from "@handijitcom/engine-kit";
import { registerReportFunctions } from "@handijitcom/report/sqlite";
import { createEngineDataHost } from "@handijitcom/engine-kit/sqlite";
import type {
  EngineModule,
  OperationTable,
  SamplePart,
  SetupScript,
} from "@handijitcom/engine-kit/sqlite";

import type { ReportDefinition } from "@handijitcom/report";

import { createAccounts } from "./account";
import { PRACTICE_MIGRATION_CHAIN } from "./chain";
import { createCommission } from "./commission";
import { createCalendar } from "./calendar";
import type { PracticeCalendar } from "./calendar";
import { createCancelling } from "./cancelled-money";
import type { CancelWork } from "./cancelled-money";
import { registerCareOutputs } from "./care-outputs";
import { createCharges, MANUAL_SALE } from "./charges";
import type { PracticeCharges } from "./charges";
import { needFile } from "./client";
import { createEncounters } from "./encounters";
import { createInstalments } from "./instalments";
import { createWriteGuard } from "./locks";
import { createInvoices } from "./invoices";
import { registerInvoiceOutputs } from "./invoice-outputs";
import { registerMoneyOutputs } from "./money-outputs";
import { createLabWork } from "./labwork";
import { createMoney } from "./money";
import { attachmentsModule } from "./modules/attachments";
import { billingModule } from "./modules/billing";
import { calendarModule } from "./modules/calendar";
import { closingModule } from "./modules/closing";
import { commissionModule } from "./modules/commission";
import { consentModule } from "./modules/consent";
import { coreModule } from "./modules/core";
import { barModule } from "./modules/bar";
import { dashboardModule } from "./modules/dashboard";
import { encountersModule } from "./modules/encounters";
import { followupsModule } from "./modules/followups";
import { formsModule } from "./modules/forms";
import { invoicesModule } from "./modules/invoices";
import { labworkModule } from "./modules/labwork";
import { manualDebtsModule } from "./modules/manual-debts";
import { messagingModule } from "./modules/messaging";
import { partyModule } from "./modules/party";
import { paymentsModule } from "./modules/payments";
import { plansModule } from "./modules/plans";
import { ensureQuoteSeries, quotesModule } from "./modules/quotes";
import { receptionModule } from "./modules/reception";
import { retentionModule } from "./modules/retention";
import { sampleModule } from "./modules/sample";
import type { PracticeSampleScript } from "./modules/sample";
import { createPrices, servicesModule } from "./modules/services";
import { shellModule } from "./modules/shell";
import { staffModule } from "./modules/staff";
import { stockModule } from "./modules/stock";
import { transferModule } from "./modules/transfer";
import { ensureExpenseKinds, treasuryModule } from "./modules/treasury";
import { registerOutputs } from "./outputs";
import { createPlans } from "./plans";
import { createReception } from "./reception";
import { createSessions } from "./sessions";
import type { PracticeSessions } from "./sessions";
import { createPracticeStock } from "./stock";
import type { PracticeStock } from "./stock";
import { createRights } from "./rights";
import type { PracticeRights } from "./rights";
import { ENGINE } from "./schema";
import { createWorld } from "./world";
import type { PracticeWorld } from "./world";

/** What the sector's own work does with the engine's: a vaccine given leaves the stock and is owed. */
type SectorEngine = {
  readonly rights: Pick<PracticeRights, "give" | "takeBack">;
  /** Work of the sector's own that no other record charges for; `work` is its record's id. */
  readonly charges: {
    readonly post: (
      work: string,
      charge: Omit<Parameters<PracticeCharges["post"]>[0], "source">
    ) => string;
    readonly cancel: (work: string, reason: string) => void;
  };
  /** Takes a client's work back, and asks what becomes of the money taken for it. */
  readonly cancelWork: <Result>(
    client: string,
    said: Parameters<CancelWork>[1],
    work: () => Result
  ) => Result;
  readonly sessions: PracticeSessions;
  /** A person's hours to come, by day; the open ones may be given up. */
  readonly hours: Pick<PracticeCalendar, "ahead" | "cancel">;
  readonly stock: Pick<PracticeStock, "giveBack" | "use">;
};

type PracticeDataHostOptions = {
  readonly program: PracticeProgramDefinition;
  /** The documents' stylesheet (`readDocumentCss()` of `@handijitcom/print/node`). */
  readonly stylesheet: string;
  /**
   * The sector's data part: its `paket_` tables, its operations, its reports, what a new file begins
   * with and its sample.
   */
  readonly sector?: {
    readonly modules?: readonly EngineModule[];
    readonly operations?: (
      world: PracticeWorld,
      engine: SectorEngine
    ) => OperationTable;
    /** The sector's own lists that go into the Excel file and that a spreadsheet can bring in. */
    readonly records?: readonly RecordDefinition[];
    /** Raporlar's own of the sector, under the engine's headings (`REPORT_GROUPS`). */
    readonly reports?: (
      term: PracticeProgramDefinition["term"],
      program: PracticeProgramDefinition
    ) => readonly ReportDefinition[];
    /** Writes the ready lists into a new file, once, before the first start asks anything. */
    readonly setup?: SetupScript;
    readonly sample?: PracticeSampleScript;
    /** The sector's tables that are whole only with the record they hang on, by their column. */
    readonly sampleParts?: readonly SamplePart[];
  };
  /** The clock in milliseconds; default `Date.now()`. */
  readonly now?: () => number;
};

/** What a full file still takes: the day's start, and what destroys records to make room. */
const TAKEN_WHEN_FULL = [
  "shell.day.start",
  "retention.dispose",
  "retention.resume",
  "retention.repeat",
] as const;

const NO_SAMPLE: PracticeSampleScript = () => undefined;

/**
 * The data process's host of a program on the engine. The file keeps health records, so it is
 * always encrypted (engine document section 1.4): `init` must carry the computer's `dataKey`.
 */
const createPracticeDataHost = ({
  program,
  stylesheet,
  sector = {},
  now,
}: PracticeDataHostOptions): DataHost =>
  createEngineDataHost({
    engine: ENGINE,
    databaseFile: DATABASE_FILE,
    encrypted: true,
    takenWhenFull: TAKEN_WHEN_FULL,
    onRestored: (engine, { destroyed }) => {
      const answer = engine.ops["retention.repeat"]?.({ destroyed }) as {
        readonly ok: boolean;
      };
      // Thrown, it is asked again at the next start.
      if (!answer.ok) throw new Error("retention.repeat was refused");
    },
    modules: PRACTICE_MIGRATION_CHAIN,
    records: RECORDS,
    beforeWrite: createWriteGuard(now ?? Date.now),
    isModuleOn: program.isModuleOn,
    text: program.text,
    ...(now === undefined ? {} : { now }),
    ...(sector.modules === undefined
      ? {}
      : { sector: { modules: sector.modules } }),
    operations: (engine) => {
      // `report_day`: the reports and the commission read a day out of an instant.
      registerReportFunctions(engine.db.raw);
      const world = createWorld(engine, {
        program,
        stylesheet,
        sectorTables: (sector.modules ?? []).flatMap(({ tables }) => tables),
      });
      const accounts = createAccounts(world);
      const plans = createPlans(world);
      const calendar = createCalendar(world);
      const rights = createRights(world.services);
      const encounters = createEncounters(world, {
        calendar,
        plans,
        rights,
      });
      const charges = createCharges(world, createPrices(world));
      const invoices = createInvoices(world, charges);
      const money = createMoney(world);
      const cancelWork = createCancelling(world, money);
      engine.context.transaction(() => {
        world.services.invoices.ensureSeries();
        ensureQuoteSeries(world);
        ensureExpenseKinds(world);
      });
      const stock = createPracticeStock(world);
      const startDay = (): void => {
        world.services.followCards();
        world.services.lookAgain();
      };
      const operations: OperationTable = {
        ...coreModule(world),
        ...attachmentsModule(world),
        ...partyModule(world, accounts),
        ...consentModule(world),
        ...formsModule(world),
        ...staffModule(world),
        ...servicesModule(world),
        ...plansModule(world, { cancelWork, plans, rights }),
        ...calendarModule(world, { calendar, cancelWork, plans, rights }),
        ...manualDebtsModule(world),
        ...encountersModule(world, encounters, cancelWork),
        ...closingModule(world, { charges, encounters, rights, stock }),
        ...messagingModule(world),
        ...followupsModule(world),
        ...quotesModule(world, plans),
        ...billingModule(world, { cancelWork, charges, plans, stock }),
        ...paymentsModule(world, {
          charges,
          money,
          instalments: createInstalments(world, { charges, money, plans }),
        }),
        ...treasuryModule(world),
        ...invoicesModule(world, invoices, cancelWork),
        ...commissionModule(world, createCommission(world)),
        ...stockModule(world, stock, { cancelWork, charges, money }),
        ...labworkModule(world, createLabWork(world, calendar)),
        ...receptionModule(world, createReception(world, { calendar, rights })),
        ...retentionModule(world),
        ...shellModule(world, { startDay, setup: sector.setup }),
        ...dashboardModule(
          world,
          () => sector.reports?.(world.program.term, world.program) ?? []
        ),
        ...barModule(world, () => operations),
        ...transferModule(world, sector.records),
        ...sampleModule(world, {
          script: sector.sample ?? NO_SAMPLE,
          startDay,
          modules: sector.modules ?? [],
          parts: sector.sampleParts ?? [],
        }),
        ...sector.operations?.(world, {
          rights,
          sessions: createSessions(world, charges, encounters),
          hours: calendar,
          charges: {
            post: (work, charge) =>
              charges.post({
                ...charge,
                source: { type: MANUAL_SALE, id: work },
              }),
            cancel: (work, why) => {
              for (const { id } of charges.ofSource({
                type: MANUAL_SALE,
                id: work,
              }))
                charges.cancel(id, why);
            },
          },
          cancelWork: (client, said, work) =>
            cancelWork(needFile(world, client).account_id, said, work),
          stock,
        }),
      };
      registerOutputs(world, accounts);
      registerCareOutputs(world, { calendar, encounters, plans }, operations);
      registerMoneyOutputs(world);
      registerInvoiceOutputs(world, invoices);
      world.outputs.install();
      return operations;
    },
  });

export type { PracticeDataHostOptions, SectorEngine };
export { createPracticeDataHost };
