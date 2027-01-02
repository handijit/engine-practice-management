import { formatDay } from "@handijitcom/app-kit";
import {
  ProgramRecordDialog,
  RecordListSettings,
  useVatRateHint,
} from "@handijitcom/app-kit/program-react";
import { useNavigation } from "@handijitcom/app-kit/react";
import type { ReactElement } from "react";

import { useEngine } from "../kit";
import type { Route, ServicesTab } from "../routes";
import {
  nameColumn,
  priceText,
  RecordsPage,
  usedColumn,
  useNames,
} from "./records-page";
import type { NamedRow } from "./records-page";

/** The service's fields its card asks; the papers and the consent texts are on its page. */
const SERVICE_CARD = [
  "name",
  "code",
  "sale_price",
  "vat_rate",
  "exemption",
  "duration",
  "prep_time",
  "discipline",
] as const;

/** What a card is seldom asked: an empty VAT rate is the company's. */
const SELDOM_ASKED = ["vat_rate", "exemption"] as const;

/** Hizmetler ve paketler: the price list, the packages and the institutions' own prices. */
const ServicesPage = ({
  tab = "services",
}: {
  readonly tab?: ServicesTab;
}): ReactElement => {
  const { lower, term } = useEngine();
  const vatHint = useVatRateHint();
  const cardRest = {
    more: SELDOM_ASKED,
    ...(vatHint === undefined ? {} : { hints: { vat_rate: vatHint } }),
  };
  const navigation = useNavigation<Route>();
  const institutionOf = useNames("party.institution");
  const open = (id: string): void =>
    navigation.navigate({ view: "service", id });
  return (
    <RecordsPage<ServicesTab>
      title="Hizmetler ve paketler"
      one={term("service")}
      channel="services.service"
      tab={tab}
      tabs={[
        { id: "services", label: term("service.plural") },
        {
          id: "packages",
          label: term("package.plural"),
          panel: (
            <RecordListSettings<NamedRow>
              {...cardRest}
              record="package"
              label={term("package.plural")}
              addLabel={`Yeni ${lower("package")}`}
              emptyMessage={`Henüz ${lower("package")} yok.`}
              columns={[
                nameColumn,
                {
                  key: "sessions",
                  label: "Seans",
                  isNumeric: true,
                  render: (row) => String(row["sessions"]),
                },
                {
                  key: "sale_price",
                  label: "Fiyat (KDV dahil)",
                  isMoney: true,
                  render: (row) => priceText(row["sale_price"]),
                },
                usedColumn,
              ]}
            />
          ),
        },
        {
          id: "price-lists",
          label: term("priceList.plural"),
          panel: (
            <RecordListSettings<NamedRow>
              record="price_list"
              fields={[
                "name",
                "institution",
                "valid_from",
                "valid_to",
                "lines",
              ]}
              label={term("priceList.plural")}
              addLabel={`Yeni ${lower("priceList")}`}
              emptyMessage={`Henüz ${lower("priceList")} yok.`}
              columns={[
                nameColumn,
                {
                  key: "institution",
                  isWrapped: true,
                  label: term("institution"),
                  render: (row) => institutionOf(row["institution"]),
                },
                {
                  key: "valid_to",
                  label: "Bitiş",
                  render: (row) =>
                    typeof row["valid_to"] === "string"
                      ? formatDay(row["valid_to"])
                      : "Süresiz",
                },
                {
                  key: "line_count",
                  label: term("service"),
                  isNumeric: true,
                  render: (row) => String(row["line_count"]),
                },
              ]}
            />
          ),
        },
      ]}
      routeOf={(next) => ({ view: "services", tab: next })}
      placeholder="Ad ya da kod"
      onOpen={open}
      columns={[
        nameColumn,
        {
          key: "duration",
          label: "Süre",
          isNumeric: true,
          render: (row) => `${String(row["duration"])} dk`,
        },
        {
          key: "sale_price",
          label: "Fiyat (KDV dahil)",
          isMoney: true,
          render: (row) => priceText(row["sale_price"]),
        },
        usedColumn,
      ]}
      dialog={(onClose) => (
        <ProgramRecordDialog
          record="service"
          {...cardRest}
          fields={SERVICE_CARD}
          title={`Yeni ${lower("service")}`}
          onClose={onClose}
          onSaved={(row) => open(row.id)}
        />
      )}
    />
  );
};

export { SELDOM_ASKED, SERVICE_CARD, ServicesPage };
