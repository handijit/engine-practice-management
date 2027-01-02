import { formatMoney } from "@handijitcom/ui";
import {
  PLAN_KINDS,
  PLAN_STATUSES,
} from "@handijitcom/engine-practice-management";
import { useNavigation } from "@handijitcom/app-kit/react";
import type { ReactElement } from "react";
import { useState } from "react";

import {
  choice,
  day,
  money,
  name,
  state,
  textOf,
  useRefColumn,
  words,
} from "../columns";
import type { Column } from "../columns";
import { discountColumn } from "../dialogs/discount";
import { NewPlanDialog } from "../dialogs/plan";
import { useEngine } from "../kit";
import type { Row } from "../kit";
import { ListScreen, listTab } from "../list";
import { PLAN_TONES } from "../plans";
import type { PlansTab, Route } from "../routes";
import { useSlots } from "../slots";

/** What a plan's list says of it, on its own page and on its file's, which says whose it is. */
const planColumns = (
  whose: readonly Column[],
  staff: Column,
  discount: Column,
  {
    isPriced,
    kind,
  }: { readonly isPriced: boolean; readonly kind: string | null }
): readonly Column[] => [
  // Whose plan it is never changes; what kind it is, only where the program does not say it.
  ...[...whose, ...(isPriced ? pricedColumns(discount) : GIVEN_COLUMNS)].map(
    (column) =>
      column.key === "client" || (column.key === "plan_kind" && kind !== null)
        ? { ...column, readOnly: "page" as const }
        : column
  ),
  state("plan_status", PLAN_STATUSES, PLAN_TONES),
  staff,
];
/** İskonto of a plan, written where it stands. */
const usePlanDiscount = (onChanged: () => void): Column => {
  const { call } = useEngine();
  return discountColumn(async ({ id }, discount) => {
    await call("plans.discount.set", { plan: id, discount });
    onChanged();
  }, isDiscountOpen);
};
const isDiscountOpen = (row: Row): boolean =>
  !["superseded", "declined", "completed"].includes(String(row["plan_status"]));
/** A plan with a newer revision stays as it was. */
const isPlanOpen = (row: Row): boolean => row["plan_status"] !== "superseded";
const GIVEN_COLUMNS: readonly Column[] = [
  name("Başlık", "title"),
  day("presented_on", "Verildi"),
  {
    key: "revision",
    label: "Kaçıncı hâli",
    isNumeric: true,
    render: (row) => String(row["revision"]),
  },
];
const pricedColumns = (discount: Column): readonly Column[] => [
  name("Başlık", "title"),
  choice("plan_kind", "Tür", PLAN_KINDS),
  discount,
  {
    ...money("total", "Toplam"),
    // Agreed in part, both are said: the whole is not what is owed.
    render: (row) => {
      const [total, agreed] = [row["total"], row["accepted_total"]] as [
        number,
        number,
      ];
      return agreed > 0 && agreed < total
        ? `${formatMoney(agreed)} / ${formatMoney(total)}`
        : formatMoney(total);
    },
  },
  {
    ...money("open_total", "Kalan iş"),
    // Nothing is left to do of a plan nobody has said yes to.
    render: (row) =>
      ["draft", "presented", "declined"].includes(String(row["plan_status"]))
        ? "–"
        : formatMoney(row["open_total"] as number),
  },
];

type StatusList = readonly [PlansTab, string, readonly string[] | null, string];
const PRICED: readonly StatusList[] = [
  ["presented", "Sunulan", ["presented"], "Karar bekleyen plan yok."],
  [
    "partial",
    "Kısmen kabul",
    ["partially_accepted"],
    "Kısmen kabul edilmiş plan yok.",
  ],
  ["running", "Tedavide", ["accepted", "in_progress"], "Süren plan yok."],
];
/** Plans given as they are: no answer is waited for. */
const GIVEN: readonly StatusList[] = [
  ["running", "Süren", ["in_progress"], "Süren plan yok."],
  ["draft", "Hazırlanan", ["draft"], "Hazırlanan plan yok."],
  ["completed", "Biten", ["completed"], "Biten plan yok."],
];

/** Planlar: what waits for an answer, what is being done, what was put off. */
const PlansPage = ({
  tab: asked,
}: {
  readonly tab?: PlansTab;
}): ReactElement => {
  const { lower, profile, term } = useEngine();
  const { isPriced } = profile.plans;
  const tab = asked ?? (isPriced ? "presented" : "running");
  const navigation = useNavigation<Route>();
  const refColumn = useRefColumn();
  const slots = useSlots();
  const [isAdding, setAdding] = useState(false);
  const [revision, setRevision] = useState(0);
  const discount = usePlanDiscount(() => setRevision((round) => round + 1));
  const client = refColumn("client", term("client"), "client");
  const open = (id: string): void => navigation.navigate({ view: "plan", id });
  const lists: readonly StatusList[] = [
    ...(isPriced ? PRICED : GIVEN),
    ["all", "Tümü", null, ""],
  ];
  const tabs = lists.map(([id, label, status, empty]) =>
    listTab({
      id,
      label: id === "running" ? term("plan.running") : label,
      source: "plans.plan",
      ...(status === null ? {} : { filters: { status }, empty }),
      noun: lower("plan"),
      placeholder: "Başlık ya da ad",
      add: {
        label: `Yeni ${lower("plan")}`,
        onClick: () => setAdding(true),
      },
      columns: planColumns(
        [{ ...client, isAlwaysVisible: true }],
        refColumn("staff", term("staff"), "employee"),
        discount,
        profile.plans
      ),
      canEdit: isPlanOpen,
      onOpen: (row) => open(row.id),
    })
  );
  return (
    <>
      <ListScreen
        title={term("plan.menu")}
        activeId={tab}
        revision={revision}
        routeOf={(id) => ({ view: "plans", tab: id as PlansTab })}
        tabs={[
          ...tabs.slice(0, 3),
          ...(!isPriced
            ? []
            : [
                listTab({
                  id: "postponed",
                  label: "Bekletilen",
                  source: "plans.item",
                  filters: { status: ["postponed"] },
                  noun: "kalem",
                  empty: "Bekletilen kalem yok.",
                  placeholder: term("service"),
                  columns: [
                    client,
                    {
                      ...words("service_name", term("service")),
                      isAlwaysVisible: true,
                    },
                    words("plan_name", term("plan")),
                    money("total", "Tutar"),
                    words("reason", "Nedeni"),
                    day("remind_on", "Hatırlatma"),
                  ],
                  onOpen: (row) => open(textOf(row, "plan") as string),
                }),
              ]),
          ...tabs.slice(3),
          ...(slots.plansPageTabs ?? []),
        ]}
      />
      {isAdding && (
        <NewPlanDialog
          onClose={() => setAdding(false)}
          onSaved={(id) => {
            setAdding(false);
            open(id);
          }}
        />
      )}
    </>
  );
};

export { isDiscountOpen, isPlanOpen, planColumns, PlansPage, usePlanDiscount };
