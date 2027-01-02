import { debtParts, formatDay, todayIso } from "@handijitcom/app-kit";
import {
  readAll,
  loadTiles,
  useLoad,
  useSeen,
} from "@handijitcom/app-kit/program-react";
import {
  HomePage,
  StartChecklist,
  TableCard,
  useNavigation,
} from "@handijitcom/app-kit/react";
import type { HomeListItem } from "@handijitcom/app-kit/react";
import { COMPANY_CHANNELS } from "@handijitcom/engine-kit";
import { APPOINTMENT_STATUSES } from "@handijitcom/engine-practice-management";
import { DataTable, formatMoney } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { closed } from "../cells";
import { state, text, words } from "../columns";
import { BookingDialog } from "../dialogs/booking";
import { PricesDialog } from "../dialogs/prices";
import { statusBadge, useEngine } from "../kit";
import type { ClientRow, Page, Row } from "../kit";
import { subjectOf } from "../menu";
import type { Route } from "../routes";
import { useSlots } from "../slots";
import { VISIT_TONES } from "../visit";
import { VisitDrawer } from "../visit-drawer";

type Debtor = {
  readonly accountId: string;
  readonly contactId: string;
  readonly client: string | null;
  readonly isInstitution: boolean;
  readonly name: string;
  readonly balance: number;
  readonly overdueAmount: number;
  readonly overdueDays: number;
};
type OpenForm = {
  readonly id: string;
  readonly name: string;
  readonly client: string;
  readonly client_name: string;
};
type Status = { readonly dueCount: number; readonly unfinished: number };

/** How many of each kind stand in the waiting list. */
const WAITING = 5;

/** The page of whoever owes: a file, an owner of animals or an institution. */
const debtorRoute = (row: Debtor): Route => ({
  ...(row.isInstitution
    ? { view: "institution", id: row.accountId }
    : row.client === null
      ? { view: "owner", id: row.contactId }
      : { view: "client", id: row.client }),
  tab: "account",
});

/** Bugün: the day's appointments, who waits, who is to be called and who is late to pay. */
const TodayPage = (): ReactElement => {
  const { call, lower, profile, term } = useEngine();
  const navigation = useNavigation<Route>();
  const slots = useSlots();
  const checklistSeen = useSeen("checklist");
  const pricesSeen = useSeen("prices");
  const subject = subjectOf(profile);
  const files = `party.${subject}:list`;
  const [visit, setVisit] = useState<string | null>(null);
  const [isBooking, setBooking] = useState(false);
  const [isPricing, setPricing] = useState(false);
  const today = { from: todayIso(), to: todayIso() };
  const hasReception = profile.isModuleOn("reception");
  /** Read only by a program that has the module. */
  const counted = (
    module: string,
    channel: string,
    filters: Readonly<Record<string, unknown>>,
    limit = 1
  ): Promise<Page<Row> | null> =>
    profile.isModuleOn(module)
      ? call<Page<Row>>(channel, { filters, limit })
      : Promise.resolve(null);
  const load = useLoad(
    () =>
      loadTiles({
        visits: () =>
          readAll<Row>(call, "calendar.appointment:list", {
            filters: {
              date: today,
              status: ["planned", "confirmed", "arrived", "done", "no_show"],
            },
            sort: { field: "date", direction: "asc" },
          }),
        // Whoever came and was not seen yet: at the desk, or marked on the appointment.
        here: () =>
          hasReception
            ? call<Page<Row>>("reception.visit:list", {
                filters: { date: today, status: ["waiting"] },
                limit: WAITING,
              })
            : call<Page<Row>>("calendar.appointment:list", {
                filters: { date: today, status: ["arrived"] },
                sort: { field: "date", direction: "asc" },
                limit: WAITING,
              }),
        calls: () =>
          call<Page<unknown>>("followups.list", { view: "due", limit: 1 }),
        lateWork: () =>
          counted("labwork", "labwork.order:list", { late: true }, WAITING),
        critical: () =>
          counted("stock", "catalog.product:list", { critical: true }),
        lots: () =>
          counted("stock", "stock.lot:list", { status: ["expired", "soon"] }),
        prospects: () =>
          call<Page<ClientRow>>(files, {
            filters: { status: ["prospect"] },
            limit: WAITING,
          }),
        late: () =>
          call<Page<Debtor>>("party.account.debtors", {
            overdue: true,
            limit: WAITING,
          }),
        forms: () =>
          call<Page<OpenForm>>("forms.response.open", { limit: WAITING }),
        retention: () => call<Status>("retention.status"),
        clients: () => call<Page<unknown>>(files, { limit: 1 }),
        staff: () => call<Page<unknown>>("staff.employee:list", { limit: 1 }),
        services: () =>
          call<Page<Row>>("services.service:list", { limit: 200 }),
        texts: () => call<Page<unknown>>("consent.notice:list", { limit: 1 }),
        company: () =>
          call<{ address: string | null; phone: string | null }>(
            COMPANY_CHANNELS.get
          ),
      }),
    []
  );
  const data = load.data;
  const newFile = {
    label: `Yeni ${lower(subject)}`,
    isWrite: true,
    onClick: () => navigation.navigate({ view: "new-client" }),
  };
  /** One row for a list that waits as a whole. */
  const whole = (
    id: string,
    total: number,
    title: string,
    meta: string,
    status: NonNullable<HomeListItem["status"]>,
    route: Route
  ): HomeListItem[] =>
    total === 0
      ? []
      : [
          {
            id,
            title: `${String(total)} ${title}`,
            meta,
            status,
            onOpen: () => navigation.navigate(route),
          },
        ];
  const waiting: HomeListItem[] = [
    ...(data?.here?.rows ?? []).map((row): HomeListItem => ({
      id: row.id,
      ...(hasReception
        ? {
            title: `Sıra ${String(row["queue_no"])}`,
            references: [
              {
                label: String(row["client_name"]),
                onOpen: () =>
                  navigation.navigate({
                    view: "client",
                    id: String(row["client"]),
                  }),
              },
            ],
            meta: `${String(row["arrived_time"])} geldi`,
          }
        : {
            title: String(row["who"]),
            meta: `${String(row["time"])} randevusu`,
          }),
      status: { label: "Bekliyor", tone: "warning" },
      onOpen: () =>
        hasReception
          ? navigation.navigate({ view: "reception" })
          : setVisit(row.id),
    })),
    ...(data?.late?.rows ?? []).map((row): HomeListItem => ({
      id: row.accountId,
      title: row.name,
      meta: debtParts(row).late ?? `${String(row.overdueDays)} gün gecikti`,
      amount: formatMoney(row.balance),
      status: { label: "Vadesi geçti", tone: "danger" },
      onOpen: () => navigation.navigate(debtorRoute(row)),
    })),
    ...(data?.forms?.rows ?? []).map((row): HomeListItem => ({
      id: row.id,
      title: row.name,
      references: [
        {
          label: row.client_name,
          onOpen: () => navigation.navigate({ view: "client", id: row.client }),
        },
      ],
      status: { label: "Yarım form", tone: "warning" },
      onOpen: () => navigation.navigate({ view: "form", id: row.id }),
    })),
    ...(data?.prospects?.rows ?? []).map((row): HomeListItem => ({
      id: row.id,
      title: [row.name, row.owner_name].filter(Boolean).join(" · "),
      meta: `Dosya ${row.file_no}`,
      status: statusBadge("prospect"),
      onOpen: () => navigation.navigate({ view: "client", id: row.id }),
    })),
    ...(data?.lateWork?.rows ?? []).map((row): HomeListItem => ({
      id: row.id,
      title: `Laboratuvar: ${String(row["work_type"])}`,
      references: [
        {
          label: String(row["client_name"]),
          onOpen: () =>
            navigation.navigate({ view: "client", id: String(row["client"]) }),
        },
      ],
      meta: `${formatDay(String(row["expected_on"]))} günü bekleniyordu`,
      status: { label: "Gecikti", tone: "danger" },
      onOpen: () => navigation.navigate({ view: "labwork", tab: "late" }),
    })),
    ...whole(
      "critical",
      data?.critical?.total ?? 0,
      `${lower("product")} azaldı`,
      "Kritik seviyenin altında",
      { label: "Stok", tone: "danger" },
      { view: "stock", tab: "critical" }
    ),
    ...whole(
      "lots",
      data?.lots?.total ?? 0,
      `${lower("lot.acc")} kontrol edin`,
      "Son kullanma tarihi geçti ya da 30 gün içinde",
      { label: "SKT", tone: "warning" },
      { view: "stock", tab: "lots" }
    ),
    ...whole(
      "retention",
      data?.retention?.dueCount ?? 0,
      "dosyanın saklama süresi doldu",
      "KVKK sayfasında imha edin ya da süreyi uzatın",
      { label: "KVKK", tone: "neutral" },
      { view: "privacy" }
    ),
  ];
  const checklist = [
    {
      id: "company",
      label: "Kurum bilgilerinizi girin",
      hint: "Yazdırdığınız her belgenin başında adınız ve adresiniz yazar.",
      isDone: data?.company?.address != null || data?.company?.phone != null,
      onSelect: () =>
        navigation.navigate({ view: "settings", section: "company" }),
    },
    {
      id: "consents",
      label: "Aydınlatma metninizi yayınlayın",
      hint: "Hazır metni tamamlayın; her yeni dosyada kaydı istenir.",
      isDone: (data?.texts?.total ?? 0) > 0,
      onSelect: () => navigation.navigate({ view: "privacy", tab: "texts" }),
    },
    {
      id: "staff",
      label: `${term("staff.plural")} kimler, yazın`,
      hint: "Dosyada sorumlu kişi seçilir.",
      isDone: (data?.staff?.total ?? 0) > 0,
      onSelect: () => navigation.navigate({ view: "staff" }),
    },
    {
      id: "services",
      label: "Hizmetlerinizi ve fiyatlarını yazın",
      hint: "Excel listeniz varsa Ayarlar › İçe ve dışa aktarma'dan alın.",
      // The program came with a price for each: they are the practice's own once it says so.
      isDone:
        pricesSeen.isSeen !== false ||
        (data?.services?.rows ?? []).some(({ version }) => version > 1),
      onSelect: () => setPricing(true),
    },
    {
      id: "client",
      label: `İlk ${lower("dossier.acc")} açın`,
      hint: `Yeni ${lower(subject)} düğmesiyle.`,
      isDone: (data?.clients?.total ?? 0) > 0,
      onSelect: newFile.onClick,
    },
  ];
  const isStarting =
    data !== null &&
    checklistSeen.isSeen === false &&
    checklist.some((item) => !item.isDone);
  const steps = isStarting && (
    <StartChecklist
      items={checklist}
      onDismiss={() => void checklistSeen.markSeen()}
    />
  );
  // The day's appointments come before the first steps once there are any.
  const isBusy = (data?.visits ?? []).length > 0;
  return (
    <>
      <HomePage
        primaryAction={{
          label: "Randevu ver",
          isNew: true,
          isWrite: true,
          onClick: () => setBooking(true),
        }}
        tiles={[
          {
            id: "visits",
            label: "Bugünkü randevu",
            count: (data?.visits ?? []).filter(
              (row) => row["appointment_status"] !== "no_show"
            ).length,
            tone: "info",
            hint: "Takvimi aç",
            onOpen: () =>
              navigation.navigate({ view: "calendar", isToday: true }),
          },
          {
            id: "here",
            label: "Bekleyen",
            count: data?.here?.total ?? 0,
            tone: "warning",
            onOpen: () =>
              navigation.navigate(
                hasReception
                  ? { view: "reception" }
                  : { view: "calendar", isToday: true }
              ),
          },
          {
            id: "calls",
            label: "Aranacak",
            count: data?.calls?.total ?? 0,
            tone: "warning",
            onOpen: () => navigation.navigate({ view: "followups" }),
          },
          {
            id: "late",
            label: "Geciken ödeme",
            count: data?.late?.total ?? 0,
            tone: "danger",
            // What only institutions owe is on their own page.
            onOpen: () =>
              navigation.navigate(
                data?.late?.rows.every(({ isInstitution }) => isInstitution) ===
                  true && data.late.total > 0
                  ? { view: "institutions" }
                  : { view: "clients", tab: "debtors" }
              ),
          },
          ...(slots.homeTiles ?? []),
        ]}
        nextUp={waiting}
        nextUpTitle="Bekleyenler"
        emptyNextUp={{
          text: "Bekleyen iş yok.",
          tip: "Gelenler, ödemesi gecikenler, yarım kalan formlar ve ön kayıtlar burada görünür.",
        }}
        aside={
          <>
            <TableCard title="Bugünkü randevular">
              <DataTable<Row>
                label="Bugünkü randevular"
                rows={[...(data?.visits ?? [])]}
                getRowKey={(row) => row.id}
                emptyMessage="Bugün randevu yok."
                onRowActivate={(row) => setVisit(row.id)}
                columns={closed("page", [
                  { ...text("time", "Saat"), isAlwaysVisible: true },
                  { ...words("who", term("client")), isAlwaysVisible: true },
                  {
                    ...state(
                      "appointment_status",
                      APPOINTMENT_STATUSES,
                      VISIT_TONES
                    ),
                    isAlwaysVisible: true,
                  },
                ])}
              />
            </TableCard>
            {isBusy && steps}
          </>
        }
        checklist={!isBusy && steps}
        isLoading={load.isLoading && data === null}
        error={load.error}
        onRetry={load.reload}
        testId="today"
      />
      {isPricing && (
        <PricesDialog
          onClose={() => setPricing(false)}
          onDone={async () => {
            await pricesSeen.markSeen();
            setPricing(false);
            load.reload();
          }}
        />
      )}
      {isBooking && (
        <BookingDialog
          ask={{}}
          onClose={() => setBooking(false)}
          onBooked={() => {
            setBooking(false);
            load.reload();
          }}
        />
      )}
      {visit !== null && (
        <VisitDrawer
          id={visit}
          onClose={() => setVisit(null)}
          onChanged={load.reload}
        />
      )}
    </>
  );
};

export { TodayPage };
