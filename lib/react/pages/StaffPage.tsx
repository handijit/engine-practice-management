import { formatDay } from "@handijitcom/app-kit";
import {
  ProgramRecordDialog,
  RecordListSettings,
} from "@handijitcom/app-kit/program-react";
import { useNavigation } from "@handijitcom/app-kit/react";
import { formatPhone } from "@handijitcom/ui";
import type { ReactElement } from "react";

import { useEngine } from "../kit";
import type { Route, StaffTab } from "../routes";
import { nameColumn, RecordsPage, usedColumn } from "./records-page";
import type { NamedRow } from "./records-page";

/** Personel: who works here, who left, and what they are experts of. */
const StaffPage = ({
  tab = "working",
}: {
  readonly tab?: StaffTab;
}): ReactElement => {
  const { lower, term } = useEngine();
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
        { id: "working", label: "Çalışan", filters: { active: [true] } },
        {
          id: "left",
          label: "Ayrılan",
          filters: { active: [false] },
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
      ]}
      routeOf={(next) => ({ view: "staff", tab: next })}
      placeholder="Ad ya da telefon"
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
          key: "state",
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
          fields={["name", "title", "phone", "skills", "hired_on"]}
          title={`Yeni ${lower("staff")}`}
          onClose={onClose}
          onSaved={(row) => open(row.id)}
        />
      )}
    />
  );
};

export { StaffPage };
