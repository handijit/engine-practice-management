import { formatDateTime, todayIso } from "@handijitcom/app-kit";
import { ListCount, useMoreList } from "@handijitcom/app-kit/program-react";
import type { MoreList } from "@handijitcom/app-kit/program-react";
import {
  PatternState,
  TableCard,
  useNavigation,
  WriteButton,
} from "@handijitcom/app-kit/react";
import {
  APPOINTMENT_STATUSES,
  ENCOUNTER_STATUSES,
  USAGE,
} from "@handijitcom/engine-practice-management";
import { addDays } from "@handijitcom/date";
import { DataTable, UIVariant } from "@handijitcom/ui";
import type { StatusTone } from "@handijitcom/ui";
import type { ReactElement, ReactNode } from "react";
import { useState } from "react";

import { closed } from "../cells";
import {
  day,
  money,
  optionsOf,
  owed,
  state,
  text,
  useRefColumn,
  words,
} from "../columns";
import { useEngine } from "../kit";
import type { Row } from "../kit";
import type { Route } from "../routes";
import { PAPER_TONES, quantityColumn } from "../stock";
import { VISIT_TONES } from "../visit";
import { VisitDrawer } from "../visit-drawer";

const ENCOUNTER_TONES: Readonly<Record<string, StatusTone>> = {
  open: "info",
  closed: "success",
};

/** Görüşmeler: what was written of each time the file was seen, and its appointments. */
const VisitsTab = ({
  client,
  onBook,
  onChanged,
}: {
  readonly client: string;
  /** Undefined: nobody gives this file an hour (the deceased). */
  readonly onBook?: (() => void) | undefined;
  readonly onChanged: () => void;
}): ReactElement => {
  const { lower, profile, term } = useEngine();
  const hasStock = profile.isModuleOn("stock");
  const navigation = useNavigation<Route>();
  const refColumn = useRefColumn();
  const [shown, setShown] = useState<string | null>(null);
  const of = { filters: { client: [client] } };
  const today = todayIso();
  const encounters = useMoreList<Row>("encounters.encounter:list", of);
  const coming = useMoreList<Row>("calendar.appointment:list", {
    filters: { client: [client], date: { from: today } },
    sort: { field: "date", direction: "asc" },
  });
  const past = useMoreList<Row>("calendar.appointment:list", {
    filters: { client: [client], date: { to: addDays(today, -1) } },
  });
  const usages = useMoreList<Row>(hasStock ? "stock.usage:list" : null, of);
  const lists = [encounters, coming, past, ...(hasStock ? [usages] : [])];
  const reload = (): void => lists.forEach((list) => list.reload());
  /** The line under a list that is longer than it shows. */
  const rest = (list: MoreList<Row>) =>
    list.more === undefined ? {} : { footer: <ListCount list={list} /> };
  /** The hours of the file, one list for what is to come and one for what is over. */
  const hours = (
    title: string,
    list: MoreList<Row>,
    {
      emptyMessage,
      toolbar,
    }: { readonly emptyMessage?: string; readonly toolbar?: ReactNode }
  ): ReactElement => (
    <TableCard title={title} {...rest(list)} toolbar={toolbar}>
      <DataTable<Row>
        label={title}
        rows={[...(list.data?.rows ?? [])]}
        getRowKey={(row) => row.id}
        {...(emptyMessage === undefined ? {} : { emptyMessage })}
        onRowActivate={({ id }) => setShown(id)}
        columns={closed("page", [
          { ...day("date", "Tarih"), isAlwaysVisible: true },
          text("time", "Saat"),
          words("service_name", term("service")),
          refColumn("staff", term("staff"), "employee"),
          state("appointment_status", APPOINTMENT_STATUSES, VISIT_TONES),
        ])}
      />
    </TableCard>
  );
  return (
    <PatternState
      isLoading={lists.some(({ data }) => data === null)}
      error={lists.find(({ error }) => error !== null)?.error ?? null}
      onRetry={reload}
      skeletonRows={4}
    >
      <TableCard title={term("encounter.plural")} {...rest(encounters)}>
        <DataTable<Row>
          label={term("encounter.plural")}
          rows={[...(encounters.data?.rows ?? [])]}
          getRowKey={(row) => row.id}
          emptyMessage={`Henüz ${lower("encounter")} yok.`}
          onRowActivate={({ id }) =>
            navigation.navigate({ view: "encounter", id })
          }
          columns={closed("page", [
            {
              key: "started_at",
              label: "Tarih",
              isAlwaysVisible: true,
              render: (row) => formatDateTime(String(row["started_at"])),
            },
            text("encounter_kind", "Tür"),
            words("services", term("service.plural")),
            money("total", "Tutar"),
            owed,
            refColumn("staff", term("staff"), "employee"),
            ...(profile.isModuleOn("diagnoses")
              ? [words("diagnoses", term("diagnosisCode"))]
              : []),
            day("next_control_on", term("control.next")),
            state("encounter_status", ENCOUNTER_STATUSES, ENCOUNTER_TONES),
          ])}
        />
      </TableCard>
      {hours(term("appointment.plural"), coming, {
        emptyMessage: `İleriye ${lower("appointment")} yok.`,
        toolbar: onBook !== undefined && (
          <WriteButton
            type="button"
            isNew
            variant={UIVariant.SECONDARY}
            onClick={onBook}
          >
            Randevu ver
          </WriteButton>
        ),
      })}
      {(past.data?.rows.length ?? 0) > 0 &&
        hours(`Geçmiş ${lower("appointment.plural")}`, past, {})}
      {(usages.data?.rows.length ?? 0) > 0 && (
        <TableCard title={term("usage.plural")} {...rest(usages)}>
          <DataTable<Row>
            label={term("usage.plural")}
            rows={[...(usages.data?.rows ?? [])]}
            getRowKey={(row) => row.id}
            columns={closed("log", [
              { ...day("used_on", "Tarih"), isAlwaysVisible: true },
              refColumn("product", term("product"), "product"),
              quantityColumn("quantity", "Miktar"),
              money("total", "Tutar"),
              text("lots", "Lot"),
              refColumn("staff", term("staff"), "employee"),
              state(
                "usage_status",
                optionsOf(USAGE, "usage_status"),
                PAPER_TONES
              ),
            ])}
          />
        </TableCard>
      )}
      {shown !== null && (
        <VisitDrawer
          id={shown}
          onClose={() => setShown(null)}
          onChanged={() => {
            reload();
            onChanged();
          }}
        />
      )}
    </PatternState>
  );
};

export { VisitsTab };
