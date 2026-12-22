import type { ProgramBridge } from "@handijitcom/app-kit";
import {
  createHelpScreenOf,
  DayStart,
  EngineProvider,
  FirstStart,
  ImportPage,
  ProgramFrame,
  ProgramSearch,
} from "@handijitcom/app-kit/program-react";
import type {
  FirstStartSetup,
  ProgramFrameProps,
} from "@handijitcom/app-kit/program-react";
import type { SearchHit } from "@handijitcom/app-kit/react";
import { ALL_RECORDS } from "@handijitcom/engine-practice-management";
import { SETUP_CHANNELS } from "@handijitcom/engine-kit";
import type {
  PracticeProgramDefinition,
  PracticeSetup,
} from "@handijitcom/engine-practice-management";
import { useMemo, useState } from "react";
import type { FC, ReactNode } from "react";

import { createDocuments, DocumentsContext } from "./documents";
import { helpOf } from "./help";
import { menuOf, SETTINGS_ITEM, subjectOf } from "./menu";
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
import type { Route } from "./routes";
import { SlotsContext } from "./slots";
import type { PracticeSlots } from "./slots";
import { toursOf } from "./tours";

type PracticeProgramProps = {
  readonly program: PracticeProgramDefinition;
  /** The page's `window.desktop` as a client (`createClient()` of electron/renderer). */
  readonly bridge: ProgramBridge;
  /** What the sector adds to the engine's screens. */
  readonly slots?: PracticeSlots;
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
const setupOf = ({
  isMultiple = false,
  ...setup
}: PracticeSetup): FirstStartSetup => ({
  ...setup,
  multiple: isMultiple,
  save: (chosen, call) => call(SETUP_CHANNELS.setup, { chosen }),
});

/** A whole program on the engine: app-kit's frame with the program's menu and screens. */
const PracticeProgram: FC<PracticeProgramProps> = ({
  program,
  bridge,
  slots = NO_SLOTS,
}) => {
  const glyph = program.glyph as ProgramFrameProps<Route>["glyph"];
  // An import may be taken back from its message while another screen is open: that screen is
  // then drawn again and reads what is left.
  const [imports, setImports] = useState(0);
  const items = useMemo(
    () => menuOf(program, slots.pages),
    [program, slots.pages]
  );
  const help = useMemo(
    () => [...helpOf(program), ...(slots.help ?? [])],
    [program, slots.help]
  );
  const tours = useMemo(
    () => [...toursOf(program), ...(slots.tours ?? [])],
    [program, slots.tours]
  );
  const records = useMemo(
    () => [...ALL_RECORDS, ...(slots.records ?? [])],
    [slots.records]
  );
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
        return <TodayPage key={imports} />;
      case "calendar":
        return (
          <CalendarPage
            key={imports}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
            {...(route.date === undefined ? {} : { date: route.date })}
          />
        );
      case "encounter":
        return <EncounterPage key={route.id} id={route.id} />;
      case "clients":
        return (
          <ClientsPage
            key={imports}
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
        return <NewClientPage />;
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
        return <FormPage key={route.id} id={route.id} />;
      case "form-template":
        return <TemplatePage key={route.id} id={route.id} />;
      case "employee":
        return <EmployeePage key={route.id} id={route.id} />;
      case "service":
        return <ServicePage key={route.id} id={route.id} />;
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
          <StockPage
            key={imports}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "product":
        return <ProductPage key={route.id} id={route.id} />;
      case "goods":
        return <GoodsPage key={route.id} id={route.id} />;
      case "receive-goods":
        return <ReceiveGoodsPage />;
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
            key={imports}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "invoice":
        return <InvoicePage key={route.id} id={route.id} />;
      case "institution-statement":
        return (
          <StatementPage
            {...(route.id === undefined ? {} : { id: route.id })}
          />
        );
      case "day-end":
        return <DayEndPage />;
      case "day-ends":
        return <DayEndsPage />;
      case "services":
        return (
          <ServicesPage
            key={imports}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "staff":
        return (
          <StaffPage
            key={imports}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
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
            key={imports}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "forms":
        return (
          <FormsPage
            key={imports}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "privacy":
        return (
          <PrivacyPage
            key={imports}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "reports":
        return <ReportsScreen />;
      case "report":
        return <ReportDetailScreen key={route.id} id={route.id} />;
      case "import":
        return (
          <ImportPage
            onDone={(outcome) => {
              if (outcome !== "cancelled") setImports((count) => count + 1);
            }}
          />
        );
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
      search={
        <ProgramSearch<Route>
          routeOf={routeOf}
          placeholder="Ad, telefon ya da dosya no ara"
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
          {...(program.setup === null ? {} : { setup: setupOf(program.setup) })}
          done={done}
        />
      )}
    >
      {(route) => (
        <EngineProvider
          profile={program}
          terms={program.lookup}
          records={records}
        >
          <DocumentsContext value={documents}>
            <SlotsContext value={slots}>
              <DayStart channel="shell.day.start">{screenOf(route)}</DayStart>
            </SlotsContext>
          </DocumentsContext>
        </EngineProvider>
      )}
    </ProgramFrame>
  );
};

export type { PracticeProgramProps };
export { PracticeProgram };
