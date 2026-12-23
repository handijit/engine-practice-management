import { useLoad } from "@handijitcom/app-kit/program-react";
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
import { LIST_LIMIT, useEngine } from "../kit";
import type { Page, Row } from "../kit";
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
  const { call, lower, profile, term } = useEngine();
  const hasStock = profile.isModuleOn("stock");
  const navigation = useNavigation<Route>();
  const refColumn = useRefColumn();
  const [shown, setShown] = useState<string | null>(null);
  const load = useLoad(async () => {
    const ask = { filters: { client: [client] }, limit: LIST_LIMIT };
    const [encounters, appointments, usages] = await Promise.all([
      call<Page<Row>>("encounters.encounter:list", ask),
      call<Page<Row>>("calendar.appointment:list", ask),
      hasStock ? call<Page<Row>>("stock.usage:list", ask) : { rows: [] },
    ]);
    return {
      encounters: encounters.rows,
      appointments: appointments.rows,
      usages: usages.rows,
    };
  }, [client, hasStock]);
  const { encounters = [], appointments = [], usages = [] } = load.data ?? {};
  return (
    <PatternState
      isLoading={load.data === null}
      error={load.error}
      onRetry={load.reload}
      skeletonRows={4}
    >
      <TableCard title={term("encounter.plural")}>
        <DataTable<Row>
          label={term("encounter.plural")}
          rows={[...encounters]}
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
          rows={[...appointments]}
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
      {usages.length > 0 && (
        <TableCard title={term("usage.plural")}>
          <DataTable<Row>
            label={term("usage.plural")}
            rows={[...usages]}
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
            load.reload();
            onChanged();
          }}
        />
      )}
    </PatternState>
  );
};

export { VisitsTab };
