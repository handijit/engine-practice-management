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
} from "@handijitcom/engine-practice-management";
import { DataTable, UIVariant } from "@handijitcom/ui";
import type { StatusTone } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { day, state, text, useRefColumn } from "../columns";
import { LIST_LIMIT, useEngine } from "../kit";
import type { Page, Row } from "../kit";
import type { Route } from "../routes";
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
  const { call, lower, term } = useEngine();
  const navigation = useNavigation<Route>();
  const refColumn = useRefColumn();
  const [shown, setShown] = useState<string | null>(null);
  const load = useLoad(async () => {
    const ask = { filters: { client: [client] }, limit: LIST_LIMIT };
    const [encounters, appointments] = await Promise.all([
      call<Page<Row>>("encounters.encounter:list", ask),
      call<Page<Row>>("calendar.appointment:list", ask),
    ]);
    return { encounters: encounters.rows, appointments: appointments.rows };
  }, [client]);
  const { encounters = [], appointments = [] } = load.data ?? {};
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
            text("diagnoses", term("diagnosisCode")),
            day("next_control_on", "Sonraki kontrol"),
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
