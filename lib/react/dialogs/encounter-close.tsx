import { todayIso } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
import { WholeNumberInput, WriteFormDialog } from "@handijitcom/app-kit/react";
import {
  Button,
  Checkbox,
  DataTable,
  DateField,
  Field,
  FormGrid,
  FormGridItem,
  formatMoney,
  QuantityInput,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { textOf } from "../columns";
import { LIST_LIMIT, RecordChoice, useEngine, useSave } from "../kit";
import type { Named, Page, Row } from "../kit";

type Done = Named & { readonly quantity: string };
type Used = Named & { readonly unit: string; readonly quantity: number | null };
type Closing = {
  readonly id: string;
  readonly client: string;
  readonly clientName: string;
  readonly nextControlOn: string | null;
  readonly visit: {
    readonly service: string;
    readonly serviceName: string;
    readonly planItem: string | null;
  } | null;
};

/** One of a supply, in qty4. */
const ONE = 10_000;

/** Bitir: what was done, what was used, when to come again; the charge and the stock follow. */
const EncounterCloseDialog = ({
  encounter,
  onClose,
  onClosed,
}: {
  readonly encounter: Closing;
  readonly onClose: () => void;
  /** `isBooking`: the next appointment is to be given now. */
  readonly onClosed: (isBooking: boolean) => void;
}): ReactElement => {
  const { call, lower, profile, term } = useEngine();
  const { visit } = encounter;
  const hasStock = profile.isModuleOn("stock");
  const [done, setDone] = useState<readonly Done[]>(
    visit === null || visit.planItem !== null
      ? []
      : [{ id: visit.service, name: visit.serviceName, quantity: "1" }]
  );
  const [items, setItems] = useState<readonly string[]>(
    visit?.planItem == null ? [] : [visit.planItem]
  );
  /** What was written over what the services use by their cards; null takes one out. */
  const [amounts, setAmounts] = useState<
    Readonly<Record<string, Used["quantity"] | "out">>
  >({});
  const [others, setOthers] = useState<readonly Used[]>([]);
  const [control, setControl] = useState(encounter.nextControlOn ?? "");
  const [isBooking, setBooking] = useState(false);
  const save = useSave(["services", "supplies", "nextControlOn"]);
  const planned = useLoad(
    () =>
      call<Page<Row>>("plans.item:list", {
        filters: {
          client: [encounter.client],
          status: ["accepted", "in_progress"],
        },
        limit: LIST_LIMIT,
      }),
    [encounter.client]
  );
  const planRows = planned.data?.rows ?? [];
  const services = [
    ...done.map(({ id, quantity }) => ({
      service: id,
      quantity: Number(quantity),
    })),
    ...planRows
      .filter(({ id }) => items.includes(id))
      .map((row) => ({
        service: row["service"] as string,
        quantity: Number(row["quantity"]),
        planItem: row.id,
      })),
  ];
  const recipe = useLoad(
    () =>
      hasStock && services.length > 0
        ? call<
            readonly {
              product: string;
              name: string;
              unit: string;
              quantity: number;
            }[]
          >("stock.recipe", {
            services: services.map(({ service, quantity }) => ({
              service,
              quantity: Math.max(1, quantity || 1),
            })),
          })
        : Promise.resolve([]),
    [JSON.stringify(services)]
  );
  const asks: readonly Used[] = (recipe.data ?? []).map(
    ({ product, ...line }) => ({ ...line, id: product })
  );
  const isWritten = Object.keys(amounts).length + others.length > 0;
  const shown = [
    ...asks,
    ...others.filter((other) => !asks.some(({ id }) => id === other.id)),
  ].flatMap((each) => {
    const written = amounts[each.id];
    return written === "out"
      ? []
      : [written === undefined ? each : { ...each, quantity: written }];
  });
  const isWhole = services.every(({ quantity }) => quantity >= 1);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`${term("encounter")} bitiyor · ${encounter.clientName}`}
      submitLabel="Bitir"
      isSubmitting={save.isSaving}
      error={save.error}
      reads={[planned, recipe]}
      onSubmit={async () => {
        const isDone = await save.run(
          () =>
            call("encounters.close", {
              encounter: encounter.id,
              services,
              ...(!isWritten
                ? {}
                : {
                    supplies: shown.flatMap(({ id, quantity }) =>
                      quantity === null || quantity === 0
                        ? []
                        : [{ product: id, quantity }]
                    ),
                  }),
              nextControlOn: control === "" ? null : control,
            }),
          isWhole
            ? []
            : [{ field: "services", message: "Her hizmetin adedini yazın." }]
        );
        if (isDone) onClosed(isBooking);
      }}
      size="standard"
      testId="encounter-close-dialog"
    >
      <FormGrid>
        {planRows.length > 0 && (
          <FormGridItem span={12}>
            <Field label="Plandan yapılanlar">
              {() => (
                <span className="hd-practice-column">
                  {planRows.map((row) => (
                    <Checkbox
                      key={row.id}
                      label={[
                        textOf(row, "service_name"),
                        textOf(row, "area"),
                        textOf(row, "stage"),
                        formatMoney((row["total"] as number | null) ?? 0),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                      checked={items.includes(row.id)}
                      onChange={(event) =>
                        setItems(
                          event.target.checked
                            ? [...items, row.id]
                            : items.filter((id) => id !== row.id)
                        )
                      }
                    />
                  ))}
                </span>
              )}
            </Field>
          </FormGridItem>
        )}
        <FormGridItem span={12}>
          <RecordChoice
            key={done.length}
            channel="services.service"
            label={`Yapılan ${lower("service")} ekle`}
            value={null}
            placeholder="Ad ya da kod"
            onChange={(added) => {
              if (added !== null && !done.some(({ id }) => id === added.id))
                setDone([...done, { ...added, quantity: "1" }]);
            }}
            error={save.fieldError("services")}
          />
        </FormGridItem>
        {done.length > 0 && (
          <FormGridItem span={12}>
            <DataTable<Done>
              label={`Yapılan ${lower("service.plural")}`}
              rows={[...done]}
              getRowKey={(row) => row.id}
              columns={[
                {
                  key: "name",
                  label: term("service"),
                  isAlwaysVisible: true,
                  render: (row) => row.name,
                },
                {
                  key: "quantity",
                  label: "Adet",
                  isAlwaysVisible: true,
                  render: (row) => (
                    <WholeNumberInput
                      aria-label={`${row.name}, adet`}
                      value={row.quantity}
                      onChange={(quantity) =>
                        setDone(
                          done.map((each) =>
                            each.id === row.id ? { ...each, quantity } : each
                          )
                        )
                      }
                    />
                  ),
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
                        setDone(done.filter(({ id }) => id !== row.id))
                      }
                    >
                      Çıkar
                    </Button>
                  ),
                },
              ]}
            />
          </FormGridItem>
        )}
        {hasStock && (isWritten || asks.length > 0) && (
          <FormGridItem span={12}>
            <DataTable<Used>
              label="Kullanılan malzeme"
              rows={[...shown]}
              getRowKey={(row) => row.id}
              emptyMessage="Malzeme düşülmeyecek."
              columns={[
                {
                  key: "name",
                  label: "Kullanılan malzeme",
                  isAlwaysVisible: true,
                  render: (row) => row.name,
                },
                {
                  key: "quantity",
                  label: "Miktar",
                  isAlwaysVisible: true,
                  render: (row) => (
                    <QuantityInput
                      aria-label={`${row.name}, miktar`}
                      unitDigits={4}
                      {...(row.unit === "" ? {} : { unit: row.unit })}
                      value={row.quantity}
                      onChange={(quantity) =>
                        setAmounts((now) => ({ ...now, [row.id]: quantity }))
                      }
                    />
                  ),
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
                        setAmounts((now) => ({ ...now, [row.id]: "out" }))
                      }
                    >
                      Çıkar
                    </Button>
                  ),
                },
              ]}
            />
          </FormGridItem>
        )}
        {hasStock && (
          <FormGridItem span={12}>
            <RecordChoice
              key={shown.length}
              channel="catalog.product"
              label="Başka malzeme ekle"
              value={null}
              placeholder="Ad ya da barkod"
              onChange={(added) => {
                if (added === null || shown.some(({ id }) => id === added.id))
                  return;
                setOthers((now) => [
                  ...now.filter(({ id }) => id !== added.id),
                  { ...added, unit: "", quantity: ONE },
                ]);
                setAmounts((now) => ({ ...now, [added.id]: ONE }));
              }}
              error={save.fieldError("supplies")}
            />
          </FormGridItem>
        )}
        <FormGridItem span={6}>
          <Field
            label={term("control.next")}
            hint="O gün Takip'te aranacaklar arasına düşer."
            error={save.fieldError("nextControlOn")}
          >
            {(props) => (
              <DateField
                {...props}
                min={todayIso()}
                value={control}
                onChange={(event) => setControl(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={12}>
          <Checkbox
            label="Bitince sonraki randevuyu da ver"
            checked={isBooking}
            onChange={(event) => setBooking(event.target.checked)}
          />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

export { EncounterCloseDialog };
