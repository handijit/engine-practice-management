import { discountName, todayIso } from "@handijitcom/app-kit";
import type { Discount } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
import {
  DiscountField,
  WholeNumberInput,
  WriteFormDialog,
} from "@handijitcom/app-kit/react";
import {
  Alert,
  Button,
  Checkbox,
  DataTable,
  DateField,
  Field,
  FormGrid,
  FormGridItem,
  formatMoney,
  MoneyInput,
  QuantityInput,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { textOf } from "../columns";
import {
  LIST_LIMIT,
  RecordChoice,
  unfilled,
  useAdding,
  useEngine,
  useSave,
} from "../kit";
import type { Named, Page, Row } from "../kit";
import { QTY, quantityText } from "../stock";
import { HINT as DISCOUNT_HINT } from "./discount";

/** What ends: an encounter that is open, or an appointment or an admission together with its own. */
type Ending = {
  readonly encounter?: string;
  readonly appointment?: string;
  readonly reception?: string;
};
/** `encounters.closing`. */
type Start = {
  readonly needsStaff: boolean;
  readonly client: string | null;
  readonly clientName: string;
  readonly nextControlOn: string | null;
  /** What was taken off the whole of it before it was opened again. */
  readonly discount: Discount | null;
  readonly services: readonly {
    readonly service: string;
    readonly name: string;
    readonly quantity: number;
  }[];
  readonly planItems: readonly string[];
  readonly supplies:
    | readonly {
        readonly product: string;
        readonly name: string;
        readonly unit: string;
        readonly quantity: number;
        readonly price: number | null;
      }[]
    | null;
};
/** `encounters.preview`. */
type Preview = {
  readonly problem: string | null;
  readonly lines: readonly {
    readonly service: string;
    readonly name: string;
    readonly planItem: string | null;
    readonly charged: number;
    readonly fromPackage: number;
    readonly given: number;
    readonly left: number | null;
    readonly isUnowed: boolean;
    /** Its debt was written before, with its instalments. */
    readonly isOwed: boolean;
    readonly unitPrice: number | null;
    readonly discount: number;
    readonly client: number;
    readonly institution: number;
    readonly institutionName: string | null;
  }[];
  readonly supplies: readonly {
    readonly product: string;
    readonly name: string;
    readonly quantity: number;
    readonly onHand: number;
    readonly isShort: boolean;
  }[];
  /** Taken off all of it. */
  readonly discount: number;
  readonly client: number;
  readonly institutions: readonly {
    readonly name: string;
    readonly amount: number;
  }[];
};
type Line = Preview["lines"][number];

type Done = Named & {
  readonly quantity: string;
  /** Left out until it is written: the list's, or what was agreed before. */
  readonly price?: number | null;
};
type Used = Named & {
  readonly unit: string;
  readonly quantity: number | null;
  readonly isCharged: boolean;
  /** For one, in kuruş, where it is charged. */
  readonly price: number | null;
};

const removeColumn = <Item extends Named>(
  onRemove: (row: Item) => void
): {
  key: string;
  srLabel: string;
  isAlwaysVisible: true;
  render: (row: Item) => ReactElement;
} => ({
  key: "actions",
  srLabel: "İşlemler",
  isAlwaysVisible: true,
  render: (row) => (
    <Button
      type="button"
      variant={UIVariant.GHOST}
      size={UISize.XSMALL}
      onClick={() => onRemove(row)}
    >
      Çıkar
    </Button>
  ),
});

/** Who a service is written to, in one line. */
const payersOf = (line: Line | undefined, client: string): string =>
  line === undefined
    ? ""
    : [
        line.charged > 0 ? "Kabulde yazıldı" : null,
        line.fromPackage > 0
          ? `Paketten düşer, kalan ${String(line.left ?? 0)}`
          : null,
        line.isUnowed ? "Rapordan düşer, kimseye borç yazılmaz" : null,
        line.institution > 0
          ? `${line.institutionName ?? ""} ${formatMoney(line.institution)}`
          : null,
        line.client > 0 ? `${client} ${formatMoney(line.client)}` : null,
        line.client > 0 && line.discount > 0
          ? `${formatMoney(line.discount)} iskontolu`
          : null,
      ]
        .filter((part) => part !== null)
        .join(" · ") || "Ücretsiz";

/** What is worth asking before it ends: nobody owes anything, or the stock does not have it. */
const doubtsOf = (
  { client, institutions, lines, supplies }: Preview,
  hasServices: boolean
): readonly string[] => [
  ...(client === 0 &&
  institutions.every(({ amount }) => amount === 0) &&
  !lines.some(
    ({ charged, fromPackage, isOwed, isUnowed }) =>
      isOwed || isUnowed || charged > 0 || fromPackage > 0
  )
    ? [
        hasServices
          ? "Ücret yazılmayacak."
          : "Hizmet seçilmedi, ücret yazılmayacak.",
      ]
    : []),
  ...lines
    .filter(({ isUnowed }) => isUnowed)
    .map(
      ({ name }) =>
        `“${name}” rapordan düşecek ama dosyada kurum yazılı olmadığı için kimseye borç yazılmayacak.`
    ),
  ...supplies
    .filter(({ isShort }) => isShort)
    .map(
      ({ name, onHand, quantity }) =>
        `“${name}”: stokta ${quantityText(onHand)} var, ${quantityText(quantity)} yazdınız.`
    ),
];

/** The step itself, on what is known of it before anybody says it. */
const ClosingForm = ({
  canBook,
  ending,
  onClose,
  onClosed,
  start,
}: {
  readonly canBook: boolean;
  readonly ending: Ending & { readonly staff?: string };
  readonly onClose: () => void;
  readonly onClosed: (isBooking: boolean) => void;
  readonly start: Start;
}): ReactElement => {
  const { call, lower, profile, term } = useEngine();
  const hasStock = profile.isModuleOn("stock");
  const [done, setDone] = useState<readonly Done[]>(
    start.services.map(({ name, quantity, service }) => ({
      id: service,
      name,
      quantity: String(quantity),
    }))
  );
  const [items, setItems] = useState(start.planItems);
  /** What was written over what the services use by their cards; null takes one out. */
  const [written, setWritten] = useState<
    Readonly<Record<string, Partial<Used> | null>>
  >({});
  const [others, setOthers] = useState<readonly Used[]>(
    (start.supplies ?? []).map(({ product, ...supply }) => ({
      ...supply,
      id: product,
      isCharged: supply.price !== null,
    }))
  );
  const [control, setControl] = useState(start.nextControlOn ?? "");
  const [discount, setDiscount] = useState(start.discount);
  const [isBooking, setBooking] = useState(false);
  /** What was asked before it ends; pressing again is the answer. */
  const [asked, setAsked] = useState<string | null>(null);
  const adding = useAdding();
  const save = useSave(["services", "supplies", "discount", "nextControlOn"]);
  const planned = useLoad(
    () =>
      call<Page<Row>>("plans.item:list", {
        filters: {
          client: [start.client],
          status: ["accepted", "in_progress"],
        },
        limit: LIST_LIMIT,
      }),
    [start.client]
  );
  const planRows = planned.data?.rows ?? [];
  const services = [
    ...done.map(({ id, price, quantity }) => ({
      service: id,
      quantity: Number(quantity),
      ...(price === undefined ? {} : { price }),
    })),
    ...planRows
      .filter(({ id }) => items.includes(id))
      .map((row) => ({
        service: row["service"] as string,
        quantity: Number(row["quantity"]),
        planItem: row.id,
      })),
  ];
  const isWhole = services.every(({ quantity }) => quantity >= 1);
  const counted = services.map((each) => ({
    ...each,
    quantity: Math.max(1, each.quantity || 1),
  }));
  /** Opened again, it uses what it had used; only what is done now for the first time adds to it. */
  const asking =
    start.supplies === null
      ? counted
      : counted.filter(
          (each) =>
            !start.services.some(({ service }) => service === each.service) &&
            !("planItem" in each && start.planItems.includes(each.planItem))
        );
  const recipe = useLoad(
    () =>
      hasStock && asking.length > 0
        ? call<
            readonly {
              product: string;
              name: string;
              unit: string;
              quantity: number;
            }[]
          >("stock.recipe", {
            services: asking.map(({ quantity, service }) => ({
              quantity,
              service,
            })),
          })
        : Promise.resolve([]),
    [JSON.stringify(asking)]
  );
  const asks = (recipe.data ?? []).map(({ product, ...line }): Used => ({
    ...line,
    id: product,
    isCharged: false,
    price: null,
  }));
  const isWritten = Object.keys(written).length + others.length > 0;
  const shown = [
    ...asks.filter((ask) => !others.some(({ id }) => id === ask.id)),
    ...others,
  ].flatMap((each): Used[] => {
    const over = written[each.id];
    return over === null ? [] : [{ ...each, ...over }];
  });
  const change = (id: string, part: Partial<Used>): void =>
    setWritten((now) => ({ ...now, [id]: { ...now[id], ...part } }));
  const what = {
    discount,
    services: counted,
    ...(!isWritten
      ? {}
      : {
          supplies: shown.flatMap(({ id, isCharged, price, quantity }) =>
            quantity === null || quantity === 0
              ? []
              : [{ product: id, quantity, price: isCharged ? price : null }]
          ),
        }),
  };
  const key = JSON.stringify(what);
  const preview = useLoad(
    () => call<Preview>("encounters.preview", { ...ending, ...what }),
    [key]
  );
  const { data: seen } = preview;
  const lineOf = (service: string): Line | undefined =>
    seen?.lines.find(
      (line) => line.service === service && line.planItem === null
    );
  const cardOf = async (
    product: string
  ): Promise<Pick<Used, "price" | "unit">> => {
    const card = await call<Row>("catalog.product:get", product);
    const price = card["sale_price"];
    return {
      unit: textOf(card, "unit") ?? "",
      price:
        typeof price === "number" && price > 0 ? Math.round(price / 100) : null,
    };
  };
  /** Given by hand, it is written to the debt where it has a price; one press takes it off. */
  const add = async (product: Named): Promise<void> => {
    const card = await cardOf(product.id);
    setOthers((now) => [
      ...now.filter(({ id }) => id !== product.id),
      { ...product, ...card, quantity: QTY, isCharged: card.price !== null },
    ]);
    setWritten((now) => ({ ...now, [product.id]: {} }));
  };
  const doubts =
    seen === null || seen.problem !== null
      ? []
      : doubtsOf(seen, services.length > 0);
  const isAsking = asked === key && doubts.length > 0;
  const unpriced = shown.find(
    ({ isCharged, price }) => isCharged && price === null
  );
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`${term("encounter")} bitiyor · ${start.clientName}`}
      submitLabel={isAsking ? "Evet, bitir" : "Bitir"}
      isSubmitting={save.isSaving}
      error={save.error}
      reads={[planned, recipe, adding.read, preview]}
      {...(seen === null || seen.problem !== null
        ? {}
        : {
            footerNote: [
              ...(seen.discount === 0
                ? []
                : [
                    `${discountName(discount)}: −${formatMoney(seen.discount)}`,
                  ]),
              `${start.clientName}: ${formatMoney(seen.client)}`,
              ...seen.institutions.map(
                ({ amount, name }) => `${name}: ${formatMoney(amount)}`
              ),
            ].join(" · "),
          })}
      onSubmit={async () => {
        const problems = [
          ...(isWhole
            ? []
            : [{ field: "services", message: "Her hizmetin adedini yazın." }]),
          ...(unpriced === undefined
            ? []
            : [
                {
                  field: "supplies",
                  message: `“${unpriced.name}” için ücreti yazın.`,
                },
              ]),
        ];
        if (problems.length === 0 && doubts.length > 0 && !isAsking) {
          setAsked(key);
          return;
        }
        const isDone = await save.run(
          () =>
            call("encounters.close", {
              ...ending,
              ...what,
              services,
              nextControlOn: control === "" ? null : control,
            }),
          problems
        );
        if (isDone) onClosed(isBooking);
      }}
      size="standard"
      testId="encounter-close-dialog"
    >
      <FormGrid>
        {save.error === null && seen !== null && seen.problem !== null && (
          <FormGridItem span={12}>
            <Alert tone="warning">{seen.problem}</Alert>
          </FormGridItem>
        )}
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
                        formatMoney((row["net"] as number | null) ?? 0),
                        // Agreed with instalments: ending it asks for nothing more.
                        (row["charged"] as number | null) === null
                          ? null
                          : "borcu yazılı",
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
            isPriced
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
                  key: "price",
                  label: "Birim ücret",
                  isAlwaysVisible: true,
                  render: (row) => {
                    const line = lineOf(row.id);
                    // What is paid from elsewhere has no price to be written here.
                    return line !== undefined &&
                      line.unitPrice === null &&
                      line.charged + line.fromPackage + line.given > 0 ? (
                      "–"
                    ) : (
                      <MoneyInput
                        aria-label={`${row.name}, birim ücret`}
                        minorDigits={2}
                        currency="TL"
                        value={
                          row.price === undefined
                            ? (line?.unitPrice ?? null)
                            : row.price
                        }
                        onChange={(price) =>
                          setDone(
                            done.map((each) =>
                              each.id === row.id ? { ...each, price } : each
                            )
                          )
                        }
                      />
                    );
                  },
                },
                {
                  key: "payer",
                  label: "Kime yazılacak",
                  isAlwaysVisible: true,
                  render: (row) => payersOf(lineOf(row.id), start.clientName),
                },
                removeColumn((row) =>
                  setDone(done.filter(({ id }) => id !== row.id))
                ),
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
                      onChange={(quantity) => change(row.id, { quantity })}
                    />
                  ),
                },
                {
                  key: "charged",
                  label: "Ödeyen",
                  isAlwaysVisible: true,
                  render: (row) => (
                    <Checkbox
                      label="Borca yaz"
                      checked={row.isCharged}
                      onChange={(event) => {
                        const isCharged = event.target.checked;
                        change(row.id, { isCharged });
                        if (isCharged && row.price === null)
                          void adding.add(async () => {
                            const { price } = await cardOf(row.id);
                            change(row.id, { price });
                          });
                      }}
                    />
                  ),
                },
                {
                  key: "price",
                  label: "Birim ücret",
                  isAlwaysVisible: true,
                  render: (row) =>
                    row.isCharged ? (
                      <MoneyInput
                        aria-label={`${row.name}, birim ücret`}
                        minorDigits={2}
                        currency="TL"
                        value={row.price}
                        onChange={(price) => change(row.id, { price })}
                      />
                    ) : (
                      "–"
                    ),
                },
                removeColumn(({ id }) =>
                  setWritten((now) => ({ ...now, [id]: null }))
                ),
              ]}
            />
          </FormGridItem>
        )}
        {hasStock && (
          <FormGridItem span={12}>
            <RecordChoice
              key={shown.length}
              channel="catalog.product"
              isPriced
              label="Başka malzeme ya da ürün ekle"
              value={null}
              placeholder="Ad ya da barkod"
              onChange={(added) => {
                if (added !== null && !shown.some(({ id }) => id === added.id))
                  void adding.add(() => add(added));
              }}
              error={save.fieldError("supplies")}
            />
          </FormGridItem>
        )}
        {(discount !== null || done.length > 0 || shown.length > 0) && (
          <FormGridItem span={6}>
            <Field
              label="İskonto"
              hint={DISCOUNT_HINT}
              error={save.fieldError("discount")}
            >
              {(props) => (
                <DiscountField
                  {...props}
                  value={discount}
                  onChange={setDiscount}
                />
              )}
            </Field>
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
        {canBook && (
          <FormGridItem span={12}>
            <Checkbox
              label="Bitince sonraki randevuyu da ver"
              checked={isBooking}
              onChange={(event) => setBooking(event.target.checked)}
            />
          </FormGridItem>
        )}
        {isAsking && (
          <FormGridItem span={12}>
            <Alert tone="warning">{`${doubts.join(" ")} Böyle bitsin mi?`}</Alert>
          </FormGridItem>
        )}
      </FormGrid>
    </WriteFormDialog>
  );
};

/**
 * Bitir: what was done, what was used, when to come again; the charge and the stock follow. The same
 * step ends an encounter from its own page, an appointment from the calendar and an admission from
 * the desk, so that none of them ends without saying who will owe how much.
 */
const EncounterCloseDialog = ({
  canBook = true,
  ending,
  onClose,
  onClosed,
}: {
  readonly canBook?: boolean;
  readonly ending: Ending;
  readonly onClose: () => void;
  /** `isBooking`: the next appointment is to be given now. */
  readonly onClosed: (isBooking: boolean) => void;
}): ReactElement => {
  const { call, term } = useEngine();
  const [staff, setStaff] = useState<Named | null>(null);
  const save = useSave(["staff"]);
  const load = useLoad(
    () =>
      call<Start>("encounters.closing", {
        ...ending,
        ...(staff === null ? {} : { staff: staff.id }),
      }),
    [JSON.stringify(ending), staff?.id]
  );
  const start = load.data;
  if (start !== null && !start.needsStaff)
    return (
      <ClosingForm
        canBook={canBook}
        ending={{ ...ending, ...(staff === null ? {} : { staff: staff.id }) }}
        onClose={onClose}
        onClosed={onClosed}
        start={start}
      />
    );
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`${term("encounter")} bitiyor`}
      submitLabel="Bitir"
      reads={[load]}
      error={save.error}
      onSubmit={async () => {
        // The step itself opens as soon as somebody is chosen.
        await save.run(
          () => Promise.resolve(),
          unfilled("staff", staff?.id ?? "", "Kimin gördüğünü seçin.")
        );
      }}
      size="standard"
      testId="encounter-close-dialog"
    >
      {start !== null && (
        <RecordChoice
          channel="staff.employee"
          filters={{ active: true }}
          label={term("staff")}
          placeholder="Ad"
          value={staff}
          onChange={setStaff}
          error={save.fieldError("staff")}
          isRequired
        />
      )}
    </WriteFormDialog>
  );
};

export type { Ending };
export { EncounterCloseDialog };
