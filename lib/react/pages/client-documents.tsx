import { readAll, useLoad } from "@handijitcom/app-kit/program-react";
import { ContentCard } from "@handijitcom/app-kit/react";
import { AttachmentPanel } from "@handijitcom/domain-attachment/react";
import { StatusBadge, TotalsList } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { entityOf, useDocuments } from "../documents";
import { RecordChoice, useEngine, useLoadOf } from "../kit";
import type { Named, Row } from "../kit";

type Item = {
  readonly title: string;
  readonly isThere: boolean;
  readonly lacksFile: boolean;
  readonly lacks: readonly string[];
  readonly isExpired: boolean;
};

/** Belgeler: the file's papers, and which of a service's papers are still missing. */
const DocumentsTab = ({
  client,
}: {
  readonly client: string;
}): ReactElement => {
  const { call, lower, profile, term } = useEngine();
  const { api } = useDocuments();
  const [service, setService] = useState<Named | null>(null);
  // The panel says when the documents changed: the service's list is read again.
  const [round, setRound] = useState(0);
  // Every paper the services ask for is a type a document may have.
  const services = useLoad(
    () =>
      readAll<Row>(call, "services.service:list", {
        filters: { active: true },
      }),
    []
  );
  const papers = [
    ...new Set(
      (services.data ?? []).flatMap((row) =>
        (row["checklist"] as readonly { readonly title: string }[]).map(
          ({ title }) => title
        )
      )
    ),
  ];
  const checklist = useLoadOf(
    () =>
      service === null
        ? Promise.resolve(null)
        : call<{ items: readonly Item[] }>("services.checklist", {
            service: service.id,
            client,
          }),
    `${client}|${service?.id ?? ""}`,
    round
  );
  const items = checklist.data?.items ?? [];
  return (
    <>
      <ContentCard>
        <AttachmentPanel
          api={api}
          entity={entityOf(client)}
          hasOpenButton
          categories={[
            ...new Set([...papers, ...profile.lists.documentTypes]),
          ].map((title) => ({ value: title, label: title }))}
          viewerNote="Yalnız görüntüleme içindir, teşhis için kullanılmaz."
          onChange={() => setRound((value) => value + 1)}
        />
      </ContentCard>
      {papers.length > 0 && (
        <ContentCard title="Gereken belgeler">
          <RecordChoice
            channel="services.service"
            label={term("service")}
            value={service}
            onChange={setService}
            hint={`Seçtiğiniz ${lower("service")} için istenen belgelerden eksik olanları gösterir.`}
          />
          {service !== null && checklist.data !== null && (
            <TotalsList
              items={
                items.length === 0
                  ? [{ term: "Bu hizmet belge istemiyor.", description: "" }]
                  : items.map(
                      ({ title, isExpired, isThere, lacks, lacksFile }) => ({
                        term: title,
                        description: isExpired ? (
                          <StatusBadge tone="danger">Süresi geçti</StatusBadge>
                        ) : isThere ? (
                          <StatusBadge tone="success">Var</StatusBadge>
                        ) : (
                          <StatusBadge tone="warning">
                            {lacksFile
                              ? "Dosyası eklenmedi"
                              : lacks.length > 0
                                ? `Eksik: ${lacks.join(", ")}`
                                : "Eksik"}
                          </StatusBadge>
                        ),
                      })
                    )
              }
            />
          )}
        </ContentCard>
      )}
    </>
  );
};

export { DocumentsTab };
