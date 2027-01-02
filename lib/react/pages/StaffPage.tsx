import { formatDay } from "@handijitcom/app-kit";
import {
  ProgramRecordDialog,
  RecordListSettings,
} from "@handijitcom/app-kit/program-react";
import { useNavigation } from "@handijitcom/app-kit/react";
import { COMMISSION_BASES } from "@handijitcom/engine-practice-management";
import { formatMoney, formatPercent, formatPhone } from "@handijitcom/ui";
import type { ReactElement } from "react";

import { labelOf, useEngine } from "../kit";
import type { PanelTab } from "../list";
import type { Route, StaffTab } from "../routes";
import { nameColumn, RecordsPage, usedColumn, useNames } from "./records-page";
import type { NamedRow } from "./records-page";

/** Kurallar: what of a person's work is theirs. */
const CommissionRules = (): ReactElement => {
  const personOf = useNames("staff.employee");
  return (
    <RecordListSettings<NamedRow>
      record="commission_rule"
      label="Hakediş kuralları"
      addLabel="Yeni hakediş kuralı"
      emptyMessage="Henüz hakediş kuralı yok; kural yazılmadan hakediş hesaplanmaz."
      columns={[
        nameColumn,
        {
          key: "employee",
          isWrapped: true,
          label: "Kimin",
          render: (row) =>
            row["employee"] === null ? "Herkes" : personOf(row["employee"]),
        },
        {
          key: "share",
          readOnly: "page",
          label: "Payı",
          render: (row) =>
            row["method"] === "percent"
              ? formatPercent(Number(row["rate"]) / 100)
              : `İş başına ${formatMoney(Number(row["amount"]))}`,
        },
        {
          key: "basis",
          label: "Hangi tutardan",
          render: (row) => labelOf(COMMISSION_BASES, row["basis"]),
        },
        usedColumn,
      ]}
    />
  );
};
const RULES: PanelTab & { readonly id: StaffTab } = {
  id: "rules",
  label: "Kurallar",
  panel: <CommissionRules />,
};

/** Personel: who works here, who left, and what they are experts of. */
const StaffPage = ({
  tab = "working",
}: {
  readonly tab?: StaffTab;
}): ReactElement => {
  const { lower, profile, term } = useEngine();
  const navigation = useNavigation<Route>();
  const open = (id: string): void =>
    navigation.navigate({ view: "employee", id });
  return (
    <RecordsPage<StaffTab>
      title="Personel"
      one={term("staff")}
      channel="staff.employee"
      tab={tab}
      tabs={[
        { id: "working", label: "Çalışan", filters: { active: true } },
        {
          id: "left",
          label: "Ayrılan",
          filters: { active: false },
          empty: "Ayrılan yok.",
        },
        { id: "all", label: "Tümü" },
        {
          id: "branches",
          label: term("branch.plural"),
          panel: (
            <RecordListSettings<NamedRow>
              record="skill"
              label={term("branch.plural")}
              addLabel={`Yeni ${lower("branch")}`}
              emptyMessage={`Henüz ${lower("branch")} yok.`}
              columns={[nameColumn, usedColumn]}
            />
          ),
        },
        ...(profile.isModuleOn("commission") ? [RULES] : []),
      ]}
      {...(profile.isModuleOn("commission")
        ? {
            moreActions: [
              {
                id: "commission",
                label: "Hakediş dönemleri",
                onSelect: () => navigation.navigate({ view: "commission" }),
              },
            ],
          }
        : {})}
      routeOf={(next) => ({ view: "staff", tab: next })}
      placeholder="Ad, görev ya da telefon"
      onOpen={open}
      columns={[
        nameColumn,
        {
          key: "title",
          label: "Unvan",
          render: (row) => String(row["title"] ?? "–"),
        },
        {
          key: "phone",
          label: "Telefon",
          render: (row) =>
            typeof row["phone"] === "string" && row["phone"] !== ""
              ? formatPhone(row["phone"])
              : "–",
        },
        {
          key: "left_on",
          label: "Durum",
          render: (row) =>
            typeof row["left_on"] === "string"
              ? `${formatDay(row["left_on"])} günü ayrıldı`
              : "Çalışıyor",
        },
      ]}
      dialog={(onClose) => (
        <ProgramRecordDialog
          record="employee"
          fields={["name", "title", "phone", "hired_on"]}
          title={`Yeni ${lower("staff")}`}
          onClose={onClose}
          onSaved={(row) => open(row.id)}
        />
      )}
    />
  );
};

export { StaffPage };
