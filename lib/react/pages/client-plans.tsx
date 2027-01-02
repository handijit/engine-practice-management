import { formatDay } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
import {
  PatternState,
  TableCard,
  useNavigation,
  WriteButton,
} from "@handijitcom/app-kit/react";
import { DataTable, StatusBadge, toast, UIVariant } from "@handijitcom/ui";
import type { StatusTone } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { CancelDialog } from "../dialogs/cancel";
import { useState } from "react";

import { closed, RecordTable, rowActions } from "../cells";
import { useRefColumn } from "../columns";
import { GrantDialog, PackageSaleDialog } from "../dialogs/package-sale";
import { NewPlanDialog } from "../dialogs/plan";
import { act, LIST_LIMIT, RowButton, useEngine } from "../kit";
import type { Named, Page, Row } from "../kit";
import type { Route } from "../routes";
import { isPlanOpen, planColumns, usePlanDiscount } from "./PlansPage";

/** A right as `plans.entitlement.balance` answers it. */
type Right = {
  readonly id: string;
  readonly serviceName: string;
  readonly source: string;
  readonly saleId: string | null;
  readonly note: string;
  readonly startsOn: string;
  readonly expiresOn: string | null;
  readonly granted: number;
  readonly used: number;
  readonly remaining: number;
  readonly state: string;
  readonly canRemove: boolean;
  /** A package given up after some of it was used. */
  readonly canRestore: boolean;
};
const SOURCES: Readonly<Record<string, string>> = {
  package: "Paket",
  report: "Rapor",
  approval: "Kurum onayı",
};
const RIGHT_STATES: Readonly<
  Record<string, { readonly label: string; readonly tone: StatusTone }>
> = {
  active: { label: "Sürüyor", tone: "info" },
  pending: { label: "Başlamadı", tone: "neutral" },
  used_up: { label: "Bitti", tone: "neutral" },
  closed: { label: "Kapatıldı", tone: "neutral" },
  expired: { label: "Süresi geçti", tone: "danger" },
  cancelled: { label: "İptal", tone: "neutral" },
};

/** Planlar: what is going to be done, and the sessions bought or given before. */
const PlansTab = ({
  client,
  onChanged,
}: {
  readonly client: Named;
  readonly onChanged: () => void;
}): ReactElement => {
  const { call, lower, profile, term } = useEngine();
  const navigation = useNavigation<Route>();
  const refColumn = useRefColumn();
  const [dialog, setDialog] = useState<
    "grant" | "plan" | "sell" | { readonly sale: string } | null
  >(null);
  const load = useLoad(async () => {
    const [plans, balance] = await Promise.all([
      call<Page<Row>>("plans.plan:list", {
        filters: { client: [client.id] },
        limit: LIST_LIMIT,
      }),
      call<{ rights: readonly Right[] }>("plans.entitlement.balance", {
        client: client.id,
      }),
    ]);
    return { plans: plans.rows, rights: balance.rights };
  }, [client.id]);
  const { plans = [], rights = [] } = load.data ?? {};
  const discount = usePlanDiscount(load.reload);
  const open = (id: string): void => navigation.navigate({ view: "plan", id });
  const close = (): void => setDialog(null);
  const done = (said: string) => (): void => {
    toast.success(said);
    close();
    load.reload();
    onChanged();
  };
  /** Says a right is gone, and takes that back from where it is said. */
  const gone = (said: string, right: string): void => {
    toast.success(said, {
      action: {
        label: "Geri al",
        onClick: () =>
          void act(async () => {
            await call("plans.entitlement.restore", { right });
            done("Geri alındı.")();
          }),
      },
    });
    close();
    load.reload();
    onChanged();
  };
  const button = (label: string, next: "grant" | "plan" | "sell") => (
    <WriteButton
      type="button"
      isNew={next === "plan"}
      variant={UIVariant.SECONDARY}
      onClick={() => setDialog(next)}
    >
      {label}
    </WriteButton>
  );
  return (
    <PatternState
      isLoading={load.data === null}
      error={load.error}
      onRetry={load.reload}
      skeletonRows={4}
    >
      <TableCard
        title={term("plan.plural")}
        toolbar={button(`Yeni ${lower("plan")}`, "plan")}
      >
        <RecordTable<Row>
          record="plans.plan"
          onChanged={load.reload}
          canEdit={isPlanOpen}
          label={term("plan.plural")}
          // What a plan was before it was changed is read on its own page.
          rows={plans.filter(isPlanOpen)}
          emptyMessage={`Henüz ${lower("plan")} yok.`}
          onRowActivate={(row) => open(row.id)}
          columns={[
            ...planColumns(
              [],
              refColumn("staff", term("staff"), "employee"),
              discount,
              profile.plans
            ),
          ]}
        />
      </TableCard>
      <TableCard
        title={term("entitlement.plural")}
        toolbar={
          <span className="hd-practice-actions">
            {button("Hak yükle", "grant")}
            {button(`${term("package")} sat`, "sell")}
          </span>
        }
      >
        <DataTable<Right>
          label={term("entitlement.plural")}
          rows={[...rights]}
          getRowKey={(row) => row.id}
          emptyMessage="Satılmış paket ya da yüklenmiş hak yok."
          columns={closed("computed", [
            {
              key: "service",
              isWrapped: true,
              label: term("service"),
              isAlwaysVisible: true,
              render: (row) => row.serviceName,
            },
            {
              key: "source",
              isWrapped: true,
              label: "Neye göre",
              render: (row) =>
                [SOURCES[row.source], row.note].filter(Boolean).join(" · "),
            },
            {
              key: "remaining",
              label: "Kalan",
              isNumeric: true,
              isAlwaysVisible: true,
              render: (row) =>
                `${String(row.remaining)} / ${String(row.granted)}`,
            },
            {
              key: "until",
              label: "Bitiş",
              render: (row) =>
                row.expiresOn === null ? "Süresiz" : formatDay(row.expiresOn),
            },
            {
              key: "state",
              label: "Durum",
              render: ({ state }) => (
                <StatusBadge tone={RIGHT_STATES[state]?.tone ?? "neutral"}>
                  {RIGHT_STATES[state]?.label ?? ""}
                </StatusBadge>
              ),
            },
            {
              ...rowActions,
              render: ({ canRemove, canRestore, id, saleId, state }) =>
                canRestore ? (
                  <RowButton
                    label="İptali geri al"
                    onClick={() =>
                      act(async () => {
                        await call("plans.entitlement.restore", { right: id });
                        done("Paket yeniden kullanılıyor.")();
                      })
                    }
                  />
                ) : canRemove ? (
                  <RowButton
                    label="Sil"
                    onClick={() =>
                      act(async () => {
                        await call("plans.entitlement.remove", { right: id });
                        gone("Hak silindi.", id);
                      })
                    }
                  />
                ) : saleId !== null && ["active", "pending"].includes(state) ? (
                  <RowButton
                    label="Paketi iptal et"
                    onClick={() => setDialog({ sale: saleId })}
                  />
                ) : null,
            },
          ])}
        />
      </TableCard>
      {dialog === null ? null : dialog === "plan" ? (
        <NewPlanDialog
          client={client.id}
          onClose={close}
          onSaved={(id) => {
            close();
            open(id);
          }}
        />
      ) : dialog === "sell" ? (
        <PackageSaleDialog
          client={client}
          onClose={close}
          onDone={done(`${term("package")} satıldı.`)}
        />
      ) : dialog === "grant" ? (
        <GrantDialog
          client={client}
          onClose={close}
          onDone={done("Hak yüklendi.")}
        />
      ) : (
        <CancelDialog
          title="Paket iptal edilsin mi?"
          description="Kullanılmayan seanslar silinir; ücret, kullanılan kadarına iner. Taksitlendirildiyse ödeme planı da kalkar."
          submitLabel="Paketi iptal et"
          onClose={close}
          onCancel={async (said) => {
            const { right } = await call<{ right: string }>(
              "plans.package.cancel",
              { sale: dialog.sale, ...said }
            );
            close();
            load.reload();
            onChanged();
            gone("Paket iptal edildi.", right);
          }}
        />
      )}
    </PatternState>
  );
};

export { PlansTab };
