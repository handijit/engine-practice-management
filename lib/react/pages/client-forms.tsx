import { formatDateTime } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
import {
  TableCard,
  useNavigation,
  WriteButton,
} from "@handijitcom/app-kit/react";
import type { ResponseRow } from "@handijitcom/domain-dynamic-form";
import { DataTable, StatusBadge, UIVariant } from "@handijitcom/ui";
import type { ReactElement } from "react";

import type { MeasureKind } from "../dialogs/measurement";
import { useEngine } from "../kit";
import type { Named } from "../kit";
import type { Route } from "../routes";
import { MeasureCards } from "./client-measures";

/** Formlar: what was filled in; what was measured beside it, unless it has a tab of its own. */
const FormsTab = ({
  client,
  onFill,
  onEnter,
  onChanged,
}: {
  readonly client: Named;
  readonly onFill: () => void;
  readonly onEnter: (kind: MeasureKind) => void;
  readonly onChanged: () => void;
}): ReactElement => {
  const { call, profile } = useEngine();
  const navigation = useNavigation<Route>();
  const forms = useLoad(
    () =>
      call<{ rows: readonly ResponseRow[] }>("forms.response.list", {
        client: client.id,
      }),
    [client.id]
  );
  return (
    <>
      <TableCard
        title="Formlar"
        toolbar={
          <WriteButton
            type="button"
            variant={UIVariant.SECONDARY}
            onClick={onFill}
          >
            Form doldur
          </WriteButton>
        }
      >
        <DataTable<ResponseRow>
          label="Formlar"
          rows={[...(forms.data?.rows ?? [])]}
          getRowKey={(row) => row.id}
          isLoading={forms.isLoading}
          error={forms.error}
          emptyMessage="Henüz doldurulmuş form yok."
          onRowActivate={(row) =>
            navigation.navigate({ view: "form", id: row.id })
          }
          columns={[
            {
              key: "name",
              label: "Form",
              isAlwaysVisible: true,
              render: (row) => row.templateName,
            },
            {
              key: "at",
              label: "Tarih",
              render: (row) => formatDateTime(row.filledAt),
            },
            {
              key: "state",
              label: "Durum",
              render: (row) =>
                row.completedAt === null ? (
                  <StatusBadge tone="warning">Yarım</StatusBadge>
                ) : (
                  <StatusBadge tone="success">Tamamlandı</StatusBadge>
                ),
            },
          ]}
        />
      </TableCard>
      {!profile.hasMeasuresTab && (
        <MeasureCards client={client} onEnter={onEnter} onChanged={onChanged} />
      )}
    </>
  );
};

export { FormsTab };
