import type { ProgramBridge } from "@handijitcom/app-kit";
import {
  createHelpScreenOf,
  DayStart,
  EngineProvider,
  FirstStart,
  ImportPage,
  ProgramFrame,
  ProgramSearch,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import type {
  FirstStartSetup,
  ProgramFrameProps,
} from "@handijitcom/app-kit/program-react";
import { PatternState } from "@handijitcom/app-kit/react";
import type { SearchHit } from "@handijitcom/app-kit/react";
import {
  recordsOf,
  SETUP_SETTING,
} from "@handijitcom/engine-practice-management";
import { SETTINGS_CHANNELS, SETUP_CHANNELS } from "@handijitcom/engine-kit";
import type {
  PracticeProgramDefinition,
  PracticeSetup,
} from "@handijitcom/engine-practice-management";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { FC, ReactNode } from "react";

import { createDocuments, DocumentsContext } from "./documents";
import { barOf } from "./bar";
import { helpOf } from "./help";
import { menuOf, searchTextOf, SETTINGS_ITEM, subjectOf } from "./menu";
import { BillingPage } from "./pages/BillingPage";
import { CalendarPage } from "./pages/CalendarPage";
import { ClientPage } from "./pages/ClientPage";
import { ClientsPage } from "./pages/ClientsPage";
import { CommissionMonthPage, CommissionPage } from "./pages/CommissionPage";
import { DayEndPage, DayEndsPage } from "./pages/DayEndPage";
import { DisposalPage } from "./pages/DisposalPage";
import { EmployeePage } from "./pages/EmployeePage";
import { EncounterPage } from "./pages/EncounterPage";
import { FormsPage } from "./pages/FormsPage";
import { InstitutionsPage } from "./pages/InstitutionsPage";
import { InvoicePage } from "./pages/InvoicePage";
import { LabWorkPage } from "./pages/LabWorkPage";
import { ReceptionPage } from "./pages/ReceptionPage";
import { PlanPage } from "./pages/PlanPage";
import { PlansPage } from "./pages/PlansPage";
import { PrivacyPage } from "./pages/PrivacyPage";
import { ServicesPage } from "./pages/ServicesPage";
import { GoodsPage, ReceiveGoodsPage } from "./pages/GoodsPage";
import { ProductPage } from "./pages/ProductPage";
import { StockCountPage } from "./pages/StockCountPage";
import { StockPage } from "./pages/StockPage";
import { StaffPage } from "./pages/StaffPage";
import { FollowupsPage } from "./pages/FollowupsPage";
import { FormPage } from "./pages/FormPage";
import { NewClientPage } from "./pages/NewClientPage";
import { PartyPage } from "./pages/PartyPage";
import { ProcedurePage } from "./pages/ProcedurePage";
import { ReportDetailScreen, ReportsScreen } from "./pages/ReportsScreen";
import { ServicePage } from "./pages/ServicePage";
import { SettingsScreen } from "./pages/SettingsScreen";
import { StatementPage } from "./pages/StatementPage";
import { TemplatePage } from "./pages/TemplatePage";
import { TodayPage } from "./pages/TodayPage";
import { refFiltersOf } from "./ref-filters";
import { isWriteRoute } from "./routes";
import type { Route } from "./routes";
import { SlotsContext } from "./slots";
import type { PracticeSlots } from "./slots";
import { toursOf } from "./tours";

type PracticeProgramProps = {
  readonly program: PracticeProgramDefinition;
  /** The page's `window.desktop` as a client (`createClient()` of electron/renderer). */
  readonly bridge: ProgramBridge;
  /** What the sector adds to the engine's screens. */
  readonly slots?:
    PracticeSlots | ((program: PracticeProgramDefinition) => PracticeSlots);
};

const NO_SLOTS: PracticeSlots = {};

/** The page of what the search found (`shell.search`). */
const routeOf = ({ kind, id }: SearchHit): Route | null =>
  kind === "client" || kind === "animal"
    ? { view: "client", id: String(id) }
    : kind === "owner" || kind === "institution"
      ? { view: kind, id: String(id) }
      : null;

/** The first start's question, its answer kept with the lists it brings. */
const setupOf = (
  { isMultiple = false, options, ...setup }: PracticeSetup,
  onSaved: (chosen: readonly string[]) => void
): FirstStartSetup => ({
  ...setup,
  options: options.map(({ value, label, description }) => ({
    value,
    label,
    ...(description === undefined ? {} : { description }),
  })),
  multiple: isMultiple,
  save: async (chosen, call) => {
    await call(SETUP_CHANNELS.setup, { chosen });
    onSaved(chosen);
  },
});

/** The write that brings the file to today, before the first screen reads it. */
const DAY_START = "shell.day.start";

/**
 * The screens once the day's work is done and the kind of practice the file was set up as is read,
 * both asked at once: a long wait says itself, a read that fails is tried again from the screen. Read
 * again after a restore: the other file may be another kind's.
 */
const Kind = ({
  isKnown,
  onRead,
  children,
}: {
  readonly isKnown: boolean;
  readonly onRead: (chosen: readonly string[]) => void;
  readonly children: ReactNode;
}): ReactNode => {
  const { call } = useEngine();
  const load = useLoad(
    () =>
      call<Readonly<Record<string, { value: readonly string[] }>>>(
        SETTINGS_CHANNELS.get,
        { keys: [SETUP_SETTING] }
      ),
    []
  );
  const chosen = load.data?.[SETUP_SETTING]?.value;
  useEffect(() => {
    if (chosen !== undefined) onRead(chosen);
  }, [chosen, onRead]);
  return (
    <DayStart channel={DAY_START}>
      {isKnown ? (
        children
      ) : load.error === null ? (
        <p className="hd-day-start" role="status">
          Dosyalarınız açılıyor…
        </p>
      ) : (
        <PatternState error={load.error} onRetry={load.reload}>
          {null}
        </PatternState>
      )}
    </DayStart>
  );
};

/** A whole program on the engine: app-kit's frame with the program's menu and screens. */
const PracticeProgram: FC<PracticeProgramProps> = ({
  program: base,
  bridge,
  slots: given = NO_SLOTS,
}) => {
  const [chosen, setChosen] = useState<readonly string[] | null>(
    base.setup === null ? [] : null
  );
  const readKind = useCallback((next: readonly string[]): void => {
    setChosen((now) => (now?.join() === next.join() ? now : next));
  }, []);
  const program = useMemo(() => base.as(chosen ?? []), [base, chosen]);
  const slots = useMemo(
    () => (typeof given === "function" ? given(program) : given),
    [given, program]
  );
  const glyph = program.glyph as ProgramFrameProps<Route>["glyph"];
  const items = useMemo(
    () => menuOf(program, slots.pages),
    [program, slots.pages]
  );
  const help = useMemo(
    () => [...helpOf(program), ...(slots.help ?? [])],
    [program, slots.help]
  );
  const tours = useMemo(
    () => [...toursOf(program, slots.pages), ...(slots.tours ?? [])],
    [program, slots.pages, slots.tours]
  );
  const records = useMemo(
    () => [...recordsOf(program), ...(slots.records ?? [])],
    [program, slots.records]
  );
  const refFilters = useMemo(() => refFiltersOf(records), [records]);
  const bar = useMemo(() => barOf(program), [program]);
  const documents = useMemo(() => createDocuments(bridge), [bridge]);
  const helpScreenOf = useMemo(
    () => createHelpScreenOf([...items, SETTINGS_ITEM]),
    [items]
  );
  const list = program
    .term(`${subjectOf(program)}.plural`)
    .toLocaleLowerCase("tr-TR");
  const screenOf = (route: Route): ReactNode => {
    switch (route.view) {
      case "today":
        return <TodayPage />;
      case "calendar":
        return (
          <CalendarPage
            {...(route.tab === undefined ? {} : { tab: route.tab })}
            {...(route.date === undefined ? {} : { date: route.date })}
          />
        );
      case "encounter":
        return (
          <EncounterPage
            key={route.id}
            id={route.id}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "clients":
        return (
          <ClientsPage
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "client":
        return (
          <ClientPage
            key={route.id}
            id={route.id}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "plans":
        return (
          <PlansPage {...(route.tab === undefined ? {} : { tab: route.tab })} />
        );
      case "plan":
        return (
          <PlanPage
            key={route.id}
            id={route.id}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "new-client":
        return (
          <NewClientPage
            {...(route.owner === undefined ? {} : { owner: route.owner })}
          />
        );
      case "owner":
      case "institution":
        return (
          <PartyPage
            key={route.id}
            kind={route.view}
            id={route.id}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "procedure":
        return <ProcedurePage key={route.id} id={route.id} />;
      case "form":
        return (
          <FormPage
            key={route.id}
            id={route.id}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "form-template":
        return (
          <TemplatePage
            key={route.id}
            id={route.id}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "employee":
        return (
          <EmployeePage
            key={route.id}
            id={route.id}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "service":
        return (
          <ServicePage
            key={route.id}
            id={route.id}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "disposal":
        return <DisposalPage key={route.id} id={route.id} />;
      case "reception":
        return (
          <ReceptionPage
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "labwork":
        return (
          <LabWorkPage
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "stock":
        return (
          <StockPage {...(route.tab === undefined ? {} : { tab: route.tab })} />
        );
      case "product":
        return <ProductPage key={route.id} id={route.id} />;
      case "goods":
        return <GoodsPage key={route.id} id={route.id} />;
      case "receive-goods":
        return (
          <ReceiveGoodsPage
            {...(route.product === undefined ? {} : { product: route.product })}
          />
        );
      case "stock-count":
        return <StockCountPage />;
      case "followups":
        return (
          <FollowupsPage
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "billing":
        return (
          <BillingPage
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "invoice":
        return <InvoicePage key={route.id} id={route.id} />;
      case "institution-statement":
        return (
          <StatementPage
            {...(route.id === undefined ? {} : { id: route.id })}
            {...(route.month === undefined ? {} : { month: route.month })}
          />
        );
      case "day-end":
        return <DayEndPage />;
      case "day-ends":
        return <DayEndsPage />;
      case "services":
        return (
          <ServicesPage
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "staff":
        return (
          <StaffPage {...(route.tab === undefined ? {} : { tab: route.tab })} />
        );
      case "commission":
        return <CommissionPage />;
      case "commission-month":
        return (
          <CommissionMonthPage
            key={route.month ?? "last"}
            {...(route.month === undefined ? {} : { month: route.month })}
          />
        );
      case "institutions":
        return (
          <InstitutionsPage
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "forms":
        return (
          <FormsPage {...(route.tab === undefined ? {} : { tab: route.tab })} />
        );
      case "privacy":
        return (
          <PrivacyPage
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "reports":
        return <ReportsScreen />;
      case "report":
        return <ReportDetailScreen key={route.id} id={route.id} />;
      case "import":
        return <ImportPage />;
      case "settings":
        // Not keyed by the section: a screen drawn anew would lose its unsaved fields.
        return (
          <SettingsScreen
            bridge={bridge}
            {...(route.section === undefined ? {} : { section: route.section })}
          />
        );
      default:
        return slots.pages
          ?.find(({ id }) => route.view === `sector:${id}`)
          ?.render(route.id);
    }
  };
  return (
    <ProgramFrame<Route>
      labels={{
        templates: {
          account: {
            customer: "Ad",
            debtorsEmpty: "Borcu olan yok.",
            goToCustomer: "Dosyaya git",
          },
        },
      }}
      encryption={{ texts: { opening: "Dosyalarınız açılıyor…" } }}
      name={program.name}
      glyph={glyph}
      bridge={bridge}
      initial={{ view: "today" }}
      items={items}
      settings={SETTINGS_ITEM}
      tabs
      bar={bar}
      search={
        <ProgramSearch<Route>
          routeOf={routeOf}
          placeholder={`${searchTextOf(program)} ara`}
          kindLabels={{
            client: program.term("client"),
            animal: program.term("animal"),
            owner: program.term("owner"),
            institution: program.term("institution"),
          }}
        />
      }
      help={help}
      tours={tours}
      helpScreenOf={helpScreenOf}
      isWriteRoute={isWriteRoute}
      firstRun={(done) => (
        <FirstStart
          name={program.name}
          glyph={glyph}
          objects={list}
          texts={{
            company: "Kurum",
            companyLead:
              "Yazdırdığınız belgelerin başında kurumunuzun adı yazar. Sonra Ayarlar > Kurum bilgisi'nden değiştirebilirsiniz.",
            companyName: "Kurum adı",
          }}
          {...(program.setup === null
            ? {}
            : { setup: setupOf(program.setup, setChosen) })}
          done={done}
        />
      )}
    >
      {(route) => (
        <EngineProvider
          profile={program}
          terms={program.lookup}
          records={records}
          refFilters={refFilters}
        >
          <DocumentsContext value={documents}>
            <SlotsContext value={slots}>
              {program.setup === null ? (
                <DayStart channel={DAY_START}>{screenOf(route)}</DayStart>
              ) : (
                <Kind isKnown={chosen !== null} onRead={readKind}>
                  {screenOf(route)}
                </Kind>
              )}
            </SlotsContext>
          </DocumentsContext>
        </EngineProvider>
      )}
    </ProgramFrame>
  );
};

export type { PracticeProgramProps };
export { PracticeProgram };
