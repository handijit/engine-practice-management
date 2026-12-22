import {
  loadTiles,
  useLoad,
  useSeen,
} from "@handijitcom/app-kit/program-react";
import {
  HomePage,
  StartChecklist,
  useNavigation,
} from "@handijitcom/app-kit/react";
import type { HomeListItem } from "@handijitcom/app-kit/react";
import { COMPANY_CHANNELS } from "@handijitcom/engine-kit";
import { formatMoney } from "@handijitcom/ui";
import type { ReactElement } from "react";

import { statusBadge, useEngine } from "../kit";
import type { ClientRow, Page } from "../kit";
import { subjectOf } from "../menu";
import type { Route } from "../routes";
import { useSlots } from "../slots";

type Debtor = {
  readonly accountId: string;
  readonly contactId: string;
  readonly client: string | null;
  readonly isInstitution: boolean;
  readonly name: string;
  readonly balance: number;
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

/** Bugün: who is not yet a client, who is late to pay, what is half done; one main action. */
const TodayPage = (): ReactElement => {
  const { call, lower, profile, term } = useEngine();
  const navigation = useNavigation<Route>();
  const slots = useSlots();
  const checklistSeen = useSeen("checklist");
  const subject = subjectOf(profile);
  const files = `party.${subject}:list`;
  const load = useLoad(
    () =>
      loadTiles({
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
          call<Page<unknown>>("services.service:list", { limit: 1 }),
        texts: () => call<Page<unknown>>("consent.notice:list", { limit: 1 }),
        company: () =>
          call<{ address: string | null; phone: string | null }>(
            COMPANY_CHANNELS.get
          ),
      }),
    []
  );
  const data = load.data;
  const settings = (section: "company" | "consents" | "services" | "staff") =>
    navigation.navigate({ view: "settings", section });
  const newFile = {
    label: `Yeni ${lower(subject)}`,
    isWrite: true,
    onClick: () => navigation.navigate({ view: "new-client" }),
  };
  const waiting: HomeListItem[] = [
    ...(data?.late?.rows ?? []).map((row): HomeListItem => ({
      id: row.accountId,
      title: row.name,
      meta: `${formatMoney(row.balance)} borç · ${String(row.overdueDays)} gün gecikti`,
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
      title: row.name,
      meta: `Dosya ${row.file_no}`,
      status: statusBadge("prospect"),
      onOpen: () => navigation.navigate({ view: "client", id: row.id }),
    })),
  ];
  const checklist = [
    {
      id: "company",
      label: "Kurum bilgilerinizi girin",
      hint: "Yazdırdığınız her belgenin başında adınız ve adresiniz yazar.",
      isDone: data?.company?.address != null || data?.company?.phone != null,
      onSelect: () => settings("company"),
    },
    {
      id: "consents",
      label: "Aydınlatma metninizi yayınlayın",
      hint: "Hazır metni tamamlayın; her yeni dosyada kaydı istenir.",
      isDone: (data?.texts?.total ?? 0) > 0,
      onSelect: () => settings("consents"),
    },
    {
      id: "staff",
      label: `${term("staff.plural")} kimler, yazın`,
      hint: "Dosyada sorumlu kişi seçilir.",
      isDone: (data?.staff?.total ?? 0) > 0,
      onSelect: () => settings("staff"),
    },
    {
      id: "services",
      label: "Hizmetlerinizi ve fiyatlarını yazın",
      hint: "Excel listeniz varsa Ayarlar'dan içe aktarın.",
      isDone: (data?.services?.total ?? 0) > 0,
      onSelect: () => settings("services"),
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
  return (
    <HomePage
      primaryAction={newFile}
      tiles={[
        {
          id: "prospects",
          label: "Ön kayıt",
          count: data?.prospects?.total ?? 0,
          tone: "warning",
          onOpen: () =>
            navigation.navigate({ view: "clients", tab: "prospect" }),
        },
        {
          id: "late",
          label: "Geciken ödeme",
          count: data?.late?.total ?? 0,
          tone: "danger",
          onOpen: () =>
            navigation.navigate({ view: "clients", tab: "debtors" }),
        },
        {
          id: "retention",
          label: "Saklama süresi dolan",
          count: data?.retention?.dueCount ?? 0,
          tone: "neutral",
          onOpen: () =>
            navigation.navigate({ view: "settings", section: "retention" }),
        },
        ...(slots.homeTiles ?? []),
      ]}
      nextUp={waiting}
      nextUpTitle="Bekleyenler"
      emptyNextUp={{
        text: "Bekleyen iş yok.",
        tip: "Ödemesi gecikenler, yarım kalan formlar ve ön kayıtlar burada görünür.",
      }}
      {...(isStarting
        ? {
            checklist: (
              <StartChecklist
                items={checklist}
                onDismiss={() => void checklistSeen.markSeen()}
              />
            ),
          }
        : {})}
      isLoading={load.isLoading && data === null}
      error={load.error}
      onRetry={load.reload}
      testId="today"
    />
  );
};

export { TodayPage };
