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
import { DataTable, UIVariant } from "@handijitcom/ui";
import type { StatusTone } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { day, optionsOf, state, text, useRefColumn } from "../columns";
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
  readonly onBook: () => void;
  readonly onChanged: () => void;
}): ReactElement => {
  const { lower, profile, term } = useEngine();
  const hasStock = profile.isModuleOn("stock");
  const navigation = useNavigation<Route>();
  const refColumn = useRefColumn();
  const [shown, setShown] = useState<string | null>(null);
  const of = { filters: { client: [client] } };
  const encounters = useMoreList<Row>("encounters.encounter:list", of);
  const appointments = useMoreList<Row>("calendar.appointment:list", of);
  const usages = useMoreList<Row>(hasStock ? "stock.usage:list" : null, of);
  const lists = [encounters, appointments, ...(hasStock ? [usages] : [])];
  const reload = (): void => lists.forEach((list) => list.reload());
  /** The line under a list that is longer than it shows. */
  const rest = (list: MoreList<Row>, noun: string) =>
    list.more === undefined
      ? {}
      : { footer: <ListCount list={list} noun={noun} /> };
  return (
    <PatternState
      isLoading={lists.some(({ data }) => data === null)}
      error={lists.find(({ error }) => error !== null)?.error ?? null}
      onRetry={reload}
      skeletonRows={4}
    >
      <TableCard
        title={term("encounter.plural")}
        {...rest(encounters, lower("encounter"))}
      >
        <DataTable<Row>
          label={term("encounter.plural")}
          rows={[...(encounters.data?.rows ?? [])]}
          getRowKey={(row) => row.id}
          emptyMessage={`Henüz ${lower("encounter")} yok.`}
          onRowActivate={({ id }) =>
            navigation.navigate({ view: "encounter", id })
          }
          columns={[
            { ...day("date", "Tarih"), isAlwaysVisible: true },
            text("encounter_kind", "Tür"),
            refColumn("staff", term("staff"), "employee"),
            ...(profile.isModuleOn("diagnoses")
              ? [text("diagnoses", term("diagnosisCode"))]
              : []),
            day("next_control_on", term("control.next")),
            state("encounter_status", ENCOUNTER_STATUSES, ENCOUNTER_TONES),
          ]}
        />
      </TableCard>
      <TableCard
        title={term("appointment.plural")}
        {...rest(appointments, lower("appointment"))}
        toolbar={
          <WriteButton
            type="button"
            variant={UIVariant.SECONDARY}
            onClick={onBook}
          >
            Randevu ver
          </WriteButton>
        }
      >
        <DataTable<Row>
          label={term("appointment.plural")}
          rows={[...(appointments.data?.rows ?? [])]}
          getRowKey={(row) => row.id}
          emptyMessage={`Henüz ${lower("appointment")} yok.`}
          onRowActivate={({ id }) => setShown(id)}
          columns={[
            { ...day("date", "Tarih"), isAlwaysVisible: true },
            text("time", "Saat"),
            text("service_name", term("service")),
            refColumn("staff", term("staff"), "employee"),
            state("appointment_status", APPOINTMENT_STATUSES, VISIT_TONES),
          ]}
        />
      </TableCard>
      {(usages.data?.rows.length ?? 0) > 0 && (
        <TableCard
          title={term("usage.plural")}
          {...rest(usages, lower("usage"))}
        >
          <DataTable<Row>
            label={term("usage.plural")}
            rows={[...(usages.data?.rows ?? [])]}
            getRowKey={(row) => row.id}
            columns={[
              { ...day("used_on", "Tarih"), isAlwaysVisible: true },
              refColumn("product", term("product"), "product"),
              quantityColumn("quantity", "Miktar"),
              text("lots", "Lot"),
              refColumn("staff", term("staff"), "employee"),
              state(
                "usage_status",
                optionsOf(USAGE, "usage_status"),
                PAPER_TONES
              ),
            ]}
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
