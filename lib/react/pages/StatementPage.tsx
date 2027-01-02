import { EVERY_DAY, formatDay } from "@handijitcom/app-kit";
import type { Period } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  Page as ScreenPage,
  PatternState,
  PeriodPicker,
  Reference,
  TableCard,
  useNavigation,
  WriteButton,
  useTabTitle,
  useTabState,
} from "@handijitcom/app-kit/react";
import {
  Checkbox,
  DataTable,
  FormGrid,
  FormGridItem,
  formatMoney,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { closed } from "../cells";
import { ExternalDocDialog } from "../dialogs/charge";
import { InvoiceDraftDialog } from "../dialogs/invoice";
import { RecordChoice, useEngine, useLoadOf, useOpen } from "../kit";
import type { Named } from "../kit";
import { chosenDays } from "../period";
import type { Route } from "../routes";

type StatementRow = {
  readonly charge: string;
  readonly on: string;
  readonly client: string;
  readonly name: string;
  readonly policyNo: string;
  readonly what: string;
  readonly total: number;
  readonly share: number;
  readonly open: number;
  readonly isInvoiced: boolean;
};
type Statement = {
  readonly rows: readonly StatementRow[];
  readonly paper: "esmm" | "invoice";
  readonly share: number;
  readonly open: number;
};

/** A month's days; every day there is when no month was asked for. */
const daysOf = (asked?: string): Period => {
  if (asked === undefined) return EVERY_DAY;
  const [year, month] = asked.split("-").map(Number) as [number, number];
  return {
    from: `${asked}-01`,
    to: new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10),
  };
};

/** Kurum dökümü: a period of one institution, on paper, as a sheet, and its one invoice. */
const StatementPage = ({
  id,
  month,
}: {
  readonly id?: string;
  readonly month?: string;
}): ReactElement => {
  const { call, excel, lower, print, term } = useEngine();
  const navigation = useNavigation<Route>();
  const open = useOpen();
  const [chosen, setChosen] = useTabState<Named | null>("institution", null);
  const [period, setPeriod] = useTabState("period", () => daysOf(month));
  const [isAnonymous, setAnonymous] = useState(false);
  const [isWriting, setWriting] = useState(false);
  const given = useLoad(
    () =>
      id === undefined
        ? Promise.resolve(null)
        : call<Named>("party.institution:get", id),
    [id]
  );
  const institution = chosen ?? given.data;
  useTabTitle(institution === null ? null : `${institution.name} dökümü`);
  const account = institution?.id ?? null;
  const days = chosenDays(period);
  const statement = useLoadOf(
    () =>
      account === null
        ? Promise.resolve(null)
        : call<Statement>("billing.institution.statement", {
            account,
            ...days,
          }),
    [account, period.from, period.to].join("|")
  );
  const reads = [given, statement];
  const rows = statement.data?.rows ?? [];
  const waiting = rows.filter((row) => !row.isInvoiced && row.share > 0);
  const paper = {
    output: "institution-statement",
    record: account ?? "",
    params: { ...days, anonymous: isAnonymous },
  };
  const isInvoice = statement.data?.paper !== "esmm";
  return (
    <ScreenPage
      title="Kurum dökümü"
      layout="scroll"
      testId="institution-statement"
      actions={
        rows.length === 0 ? undefined : (
          <div className="hd-practice-actions">
            <WriteButton
              isWrite={false}
              reads={reads}
              type="button"
              variant={UIVariant.SECONDARY}
              onClick={() => excel(paper)}
            >
              Excel&apos;e aktar
            </WriteButton>
            <WriteButton
              isWrite={false}
              reads={reads}
              type="button"
              variant={UIVariant.SECONDARY}
              onClick={() => print(paper)}
            >
              Yazdır
            </WriteButton>
            {waiting.length > 0 && (
              <WriteButton
                type="button"
                isNew={isInvoice}
                reads={reads}
                variant={UIVariant.PRIMARY}
                onClick={() => setWriting(true)}
              >
                {isInvoice ? "Fatura hazırla" : "Belge no yaz"}
              </WriteButton>
            )}
          </div>
        )
      }
    >
      <ContentCard title="Hangi döküm">
        <FormGrid>
          <FormGridItem span={6}>
            <RecordChoice
              channel="party.institution"
              label={term("institution")}
              placeholder="Ad"
              value={institution}
              onChange={(next) => {
                setChosen(next);
                navigation.replace({
                  view: "institution-statement",
                  ...(next === null ? {} : { id: next.id }),
                });
              }}
            />
          </FormGridItem>
          <FormGridItem span={6}>
            <PeriodPicker value={period} onChange={setPeriod} />
          </FormGridItem>
          <FormGridItem span={12}>
            <Checkbox
              label={`Kâğıtta adlar ve ${lower("coverage.numbers")} yazmasın`}
              hint="Yalnız dosya numarası yazılır."
              checked={isAnonymous}
              onChange={(event) => setAnonymous(event.target.checked)}
            />
          </FormGridItem>
        </FormGrid>
      </ContentCard>
      <PatternState
        isLoading={reads.some((read) => read.isLoading && read.data === null)}
        error={given.error ?? statement.error}
        onRetry={() => reads.forEach((read) => read.reload())}
      >
        <TableCard
          footer={
            rows.length > 0 &&
            `${String(rows.length)} ücret · Kurum payı ${formatMoney(statement.data?.share ?? 0)} · Kalan ${formatMoney(statement.data?.open ?? 0)}`
          }
        >
          <DataTable<StatementRow>
            label="Kurum dökümü"
            rows={[...rows]}
            emptyMessage={
              account === null
                ? `Dökümünü istediğiniz ${lower("institution.acc")} seçin.`
                : "Kurumun payı olan ücret yok."
            }
            getRowKey={(row) => row.charge}
            columns={closed("computed", [
              {
                key: "on",
                label: "Tarih",
                render: (row) => formatDay(row.on),
              },
              {
                key: "name",
                isWrapped: true,
                label: term("client"),
                isAlwaysVisible: true,
                render: (row) => (
                  <Reference
                    text={row.name}
                    onOpen={open("client", row.client)}
                  />
                ),
              },
              {
                key: "policy",
                label: term("coverage.no"),
                render: (row) => row.policyNo || "–",
              },
              { key: "what", label: "İşlem", render: (row) => row.what },
              {
                key: "total",
                label: "Tutar",
                isMoney: true,
                render: (row) => formatMoney(row.total),
              },
              {
                key: "share",
                label: "Kurum payı",
                isMoney: true,
                render: (row) => formatMoney(row.share),
              },
              {
                key: "open",
                label: "Kalan",
                isMoney: true,
                render: (row) => formatMoney(row.open),
              },
              {
                key: "invoiced",
                label: "Fatura",
                render: (row) => (row.isInvoiced ? "Var" : "–"),
              },
            ])}
          />
        </TableCard>
      </PatternState>
      {isWriting &&
        institution !== null &&
        (isInvoice ? (
          <InvoiceDraftDialog
            accounts={[institution]}
            charges={waiting.map(({ charge }) => charge)}
            onClose={() => setWriting(false)}
          />
        ) : (
          <ExternalDocDialog
            charges={waiting.map(({ charge }) => charge)}
            onClose={() => setWriting(false)}
            onDone={() => {
              setWriting(false);
              statement.reload();
            }}
          />
        ))}
    </ScreenPage>
  );
};

export { StatementPage };
