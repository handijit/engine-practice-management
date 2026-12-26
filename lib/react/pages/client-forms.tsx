import { formatDateTime, formatDay } from "@handijitcom/app-kit";
import {
  ListCount,
  useLoad,
  useMoreList,
} from "@handijitcom/app-kit/program-react";
import {
  TableCard,
  useNavigation,
  WriteButton,
} from "@handijitcom/app-kit/react";
import type { ResponseRow } from "@handijitcom/domain-dynamic-form";
import { DataTable, StatusBadge, UIVariant } from "@handijitcom/ui";
import type { ReactElement } from "react";

import { closed } from "../cells";
import type { MeasureKind } from "../dialogs/measurement";
import { useEngine } from "../kit";
import type { Named } from "../kit";
import type { Route } from "../routes";
import { MeasureCards } from "./client-measures";
import { scoreText } from "../score";
import type { Score } from "../score";

type Scale = {
  readonly id: string;
  readonly name: string;
  readonly at: string;
  readonly scores: readonly Score[];
};
type ScoreLine = {
  readonly key: string;
  readonly form: string;
  readonly at: string;
  readonly name: string;
  readonly score: Score;
};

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
  const { call, print, profile } = useEngine();
  const navigation = useNavigation<Route>();
  const forms = useMoreList<ResponseRow>("forms.response.list", {
    client: client.id,
  });
  const scales = useLoad(
    () =>
      call<{ rows: readonly Scale[] }>("forms.scores", { client: client.id }),
    [client.id]
  );
  const scored = scales.data?.rows ?? [];
  return (
    <>
      <TableCard
        title="Formlar"
        toolbar={
          <WriteButton
            type="button"
            isNew
            variant={UIVariant.SECONDARY}
            onClick={onFill}
          >
            Form doldur
          </WriteButton>
        }
        {...(forms.more === undefined
          ? {}
          : { footer: <ListCount list={forms} /> })}
      >
        <DataTable<ResponseRow>
          label="Formlar"
          rows={[...(forms.data?.rows ?? [])]}
          getRowKey={(row) => row.id}
          isLoading={forms.data === null}
          error={forms.error}
          emptyMessage="Henüz doldurulmuş form yok."
          onRowActivate={(row) =>
            navigation.navigate({ view: "form", id: row.id })
          }
          columns={closed("page", [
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
          ])}
        />
      </TableCard>
      {scored.length > 0 && (
        <TableCard
          title="Puanlar"
          toolbar={
            <WriteButton
              isWrite={false}
              type="button"
              variant={UIVariant.SECONDARY}
              onClick={() =>
                print({ output: "scale-summary", record: client.id })
              }
            >
              Ölçek özetini yazdır
            </WriteButton>
          }
        >
          <DataTable<ScoreLine>
            label="Puanlar"
            rows={scored.flatMap(({ at, id, name, scores }) =>
              scores.map((score) => ({
                key: `${id}·${score.name}`,
                form: id,
                at,
                name,
                score,
              }))
            )}
            getRowKey={({ key }) => key}
            emptyMessage="Puan yok."
            onRowActivate={({ form }) =>
              navigation.navigate({ view: "form", id: form })
            }
            columns={closed("computed", [
              {
                key: "name",
                label: "Form",
                isAlwaysVisible: true,
                render: (row) => row.name,
              },
              { key: "score", label: "Puan", render: (row) => row.score.name },
              {
                key: "at",
                label: "Tarih",
                render: (row) => formatDay(row.at),
              },
              {
                key: "value",
                label: "Sonuç",
                isNumeric: true,
                render: (row) => scoreText(row.score),
              },
            ])}
          />
        </TableCard>
      )}
      {!profile.hasMeasuresTab && (
        <MeasureCards client={client} onEnter={onEnter} onChanged={onChanged} />
      )}
    </>
  );
};

export { FormsTab };
