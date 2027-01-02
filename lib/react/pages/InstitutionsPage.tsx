import {
  ProgramRecordDialog,
  RecordListSettings,
} from "@handijitcom/app-kit/program-react";
import { formatBalance, useNavigation } from "@handijitcom/app-kit/react";
import type { Kurus } from "@handijitcom/decimal";
import {
  COVERAGE_KINDS,
  INSTITUTION_KINDS,
} from "@handijitcom/engine-practice-management";
import { formatMoney, formatPercent } from "@handijitcom/ui";
import type { ReactElement } from "react";

import { phone } from "../columns";
import { labelOf, useEngine } from "../kit";
import type { Row } from "../kit";
import type { InstitutionsTab, Route } from "../routes";
import { nameColumn, RecordsPage, useNames } from "./records-page";

/** Kurumlar: the insurers and the firms that pay a share, and what they pay. */
const InstitutionsPage = ({
  tab = "institutions",
}: {
  readonly tab?: InstitutionsTab;
}): ReactElement => {
  const { lower, term } = useEngine();
  const navigation = useNavigation<Route>();
  const institutionOf = useNames("party.institution");
  const serviceOf = useNames("services.service");
  const open = (id: string): void =>
    navigation.navigate({ view: "institution", id });
  return (
    <RecordsPage<InstitutionsTab>
      title={term("institution.plural")}
      one={term("institution")}
      channel="party.institution"
      tab={tab}
      tabs={[
        { id: "institutions", label: term("institution.plural") },
        {
          id: "coverage",
          label: term("coverageRule.plural"),
          panel: (
            <RecordListSettings<Row>
              record="coverage_rule"
              fields={[
                "institution",
                "service",
                "share_kind",
                "rate",
                "amount",
              ]}
              label={term("coverageRule.plural")}
              addLabel={`Yeni ${lower("coverageRule")}`}
              emptyMessage={`Henüz ${lower("coverageRule")} yok.`}
              columns={[
                {
                  key: "name",
                  isWrapped: true,
                  label: term("institution"),
                  isAlwaysVisible: true,
                  render: (row) => institutionOf(row["institution"]),
                },
                {
                  key: "service",
                  isWrapped: true,
                  label: term("service"),
                  render: (row) =>
                    row["service"] === null
                      ? "Öteki bütün hizmetler"
                      : serviceOf(row["service"]),
                },
                {
                  key: "share",
                  readOnly: "page",
                  label: "Kurumun payı",
                  render: (row) =>
                    row["share_kind"] === "percent"
                      ? formatPercent((row["rate"] as number) / 100)
                      : row["share_kind"] === "fixed"
                        ? formatMoney(row["amount"] as number)
                        : labelOf(COVERAGE_KINDS, row["share_kind"]),
                },
              ]}
            />
          ),
        },
      ]}
      routeOf={(next) => ({ view: "institutions", tab: next })}
      placeholder="Ad ya da vergi no"
      onOpen={open}
      columns={[
        nameColumn,
        {
          key: "kind",
          label: "Tür",
          render: (row) => labelOf(INSTITUTION_KINDS, row["kind"]),
        },
        {
          key: "balance",
          label: "Hesap",
          isNumeric: true,
          render: (row) => formatBalance((row["balance"] as Kurus) ?? 0),
        },
        phone(),
        {
          key: "clients",
          label: term("coverage.holders"),
          isNumeric: true,
          render: (row) => String(row["clients"]),
        },
      ]}
      dialog={(onClose) => (
        <ProgramRecordDialog
          record="institution"
          fields={[
            "name",
            "kind",
            "tax_number",
            "tax_office",
            "phone",
            "opening_balance",
          ]}
          title={`Yeni ${lower("institution")}`}
          onClose={onClose}
          onSaved={(row) => open(row.id)}
        />
      )}
    />
  );
};

export { InstitutionsPage };
