import { formatDay, todayIso } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
import { WriteFormDialog } from "@handijitcom/app-kit/react";
import {
  Alert,
  Button,
  DataTable,
  FormGrid,
  FormGridItem,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { closed } from "../cells";
import { textOf } from "../columns";
import { LIST_LIMIT, RecordChoice, unfilled, useEngine, useSave } from "../kit";
import type { Named, Page, Row } from "../kit";
import { useNames } from "../pages/records-page";
import { OneOf } from "./labwork";

type Known = {
  /** Today's appointment, when there is one: it is marked as come. */
  readonly visit: {
    readonly id: string;
    readonly time: string;
    readonly service: Named | null;
  } | null;
  readonly policies: readonly {
    readonly id: string;
    readonly institution: unknown;
    readonly policyNo: string | null;
  }[];
};

/** Kabul et: who came, to whom and for what; the number is given and its slip may be printed. */
const AdmitDialog = ({
  onClose,
  onDone,
}: {
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call, lower, print, term } = useEngine();
  const institutionOf = useNames("party.institution");
  const [client, setClient] = useState<Named | null>(null);
  const [staff, setStaff] = useState<Named | null>(null);
  const [services, setServices] = useState<readonly Named[]>([]);
  /** Undefined: the newest policy in force. */
  const [coverage, setCoverage] = useState<string | null | undefined>();
  const save = useSave(["client", "staff", "services", "coverage"]);
  const known = useLoad(async (): Promise<Known | null> => {
    if (client === null) return null;
    const today = todayIso();
    const [visits, policies] = await Promise.all([
      call<Page<Row>>("calendar.appointment:list", {
        filters: {
          client: [client.id],
          date: { from: today, to: today },
          status: ["planned", "confirmed", "arrived"],
        },
        limit: 1,
      }),
      call<Page<Row>>("party.coverage:list", {
        filters: { client: [client.id] },
        limit: LIST_LIMIT,
      }),
    ]);
    const [visit] = visits.rows;
    const isInForce = (row: Row): boolean =>
      (textOf(row, "valid_from") ?? today) <= today &&
      (textOf(row, "valid_to") ?? today) >= today;
    return {
      visit:
        visit === undefined
          ? null
          : {
              id: visit.id,
              time: textOf(visit, "time") ?? formatDay(today),
              service:
                textOf(visit, "service") === null
                  ? null
                  : {
                      id: textOf(visit, "service") as string,
                      name: textOf(visit, "service_name") ?? "",
                    },
            },
      policies: policies.rows.filter(isInForce).map((row) => ({
        id: row.id,
        institution: row["institution"],
        policyNo: textOf(row, "policy_no"),
      })),
    };
  }, [client?.id]);
  const visit = known.data?.visit ?? null;
  const policies = (known.data?.policies ?? []).map(
    ({ id, institution, policyNo }) => ({
      id,
      name: [institutionOf(institution), policyNo].filter(Boolean).join(" · "),
    })
  );
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`${term("client")} kabul et`}
      submitLabel="Kabul et"
      isSubmitting={save.isSaving}
      isDirty={client !== null || staff !== null || services.length > 0}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(
          async () => {
            const { id, queueNo } = await call<{
              id: string;
              queueNo: number;
            }>("reception.admit", {
              client: client?.id,
              staff: staff?.id ?? null,
              services: services.map(({ id: service }) => ({ service })),
              ...(coverage === undefined ? {} : { coverage }),
              appointment: visit?.id ?? null,
            });
            toast.success(`Sıra no ${String(queueNo)} verildi.`, {
              action: {
                label: "Fişi yazdır",
                onClick: () => void print({ output: "queue-slip", record: id }),
              },
            });
          },
          unfilled("client", client?.id ?? "", "Kimin geldiğini seçin.")
        );
        if (isDone) onDone();
      }}
      size="standard"
      testId="admit-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <RecordChoice
            channel="party.dossier"
            label={term("client")}
            value={client}
            onChange={(next) => {
              setClient(next);
              setCoverage(undefined);
            }}
            error={save.fieldError("client")}
            isRequired
          />
        </FormGridItem>
        {visit !== null && (
          <FormGridItem span={12}>
            <Alert tone="info" variant="inline">
              {[`Bugün ${visit.time} randevusu var`, visit.service?.name]
                .filter(Boolean)
                .join(" · ")}
              . Kabul edince geldi olarak işaretlenir.
            </Alert>
          </FormGridItem>
        )}
        <FormGridItem span={12}>
          <RecordChoice
            channel="staff.employee"
            filters={{ active: true }}
            label={term("staff")}
            value={staff}
            onChange={setStaff}
            placeholder="Ad"
            hint={
              visit === null
                ? "Boşsa ilk boş olan görür."
                : "Boşsa randevudaki kişi."
            }
            error={save.fieldError("staff")}
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <RecordChoice
            key={services.length}
            channel="services.service"
            filters={{ active: true }}
            label={`${term("service")} ekle`}
            value={null}
            placeholder="Ad ya da kod"
            hint="Yazarsanız ücreti şimdi alınabilir; boşsa ücret iş bitince yazılır."
            onChange={(added) => {
              if (added !== null && !services.some(({ id }) => id === added.id))
                setServices([...services, added]);
            }}
            error={save.fieldError("services")}
          />
        </FormGridItem>
        {services.length > 0 && (
          <FormGridItem span={12}>
            <DataTable<Named>
              label={term("service.plural")}
              rows={[...services]}
              getRowKey={(row) => row.id}
              columns={closed("page", [
                {
                  key: "name",
                  label: term("service"),
                  isAlwaysVisible: true,
                  render: (row) => row.name,
                },
                {
                  key: "actions",
                  srLabel: "İşlemler",
                  isAlwaysVisible: true,
                  render: (row) => (
                    <Button
                      type="button"
                      variant={UIVariant.GHOST}
                      size={UISize.XSMALL}
                      onClick={() =>
                        setServices(services.filter(({ id }) => id !== row.id))
                      }
                    >
                      Çıkar
                    </Button>
                  ),
                },
              ])}
            />
          </FormGridItem>
        )}
        {policies.length > 0 && (
          <FormGridItem span={12}>
            <OneOf
              label={term("coverage")}
              none={`${term("institution")} ödemesin`}
              options={policies}
              value={
                coverage === undefined ? (policies[0]?.id ?? null) : coverage
              }
              onChange={setCoverage}
              hint={`Payı ${lower("institution")} öder; kalanı ${lower("client")} öder.`}
              error={save.fieldError("coverage")}
            />
          </FormGridItem>
        )}
      </FormGrid>
    </WriteFormDialog>
  );
};

export { AdmitDialog };
