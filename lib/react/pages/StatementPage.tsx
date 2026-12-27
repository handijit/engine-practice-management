import { formatDay, todayIso } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  Page as ScreenPage,
  PatternState,
  Reference,
  TableCard,
  useNavigation,
  WriteButton,
} from "@handijitcom/app-kit/react";
import {
  Checkbox,
  DataTable,
  DateRange,
  Field,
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

/** A month's days; by itself the one before this: an institution is written to when it is over. */
const daysOf = (asked?: string): { start: string; end: string } => {
  const [year, now] = (asked ?? todayIso()).split("-").map(Number) as [
    number,
    number,
  ];
  const month = asked === undefined ? now : now + 1;
  const iso = (time: number): string =>
    new Date(time).toISOString().slice(0, 10);
  return {
    start: iso(Date.UTC(year, month - 2, 1)),
    end: iso(Date.UTC(year, month - 1, 0)),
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
  const [chosen, setChosen] = useState<Named | null>(null);
  const [period, setPeriod] = useState(() => daysOf(month));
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
  const account = institution?.id ?? null;
  const statement = useLoadOf(
    () =>
      account === null || period.start === "" || period.end === ""
        ? Promise.resolve(null)
        : call<Statement>("billing.institution.statement", {
            account,
            from: period.start,
            to: period.end,
          }),
    [account, period.start, period.end].join("|")
  );
  const reads = [given, statement];
  const rows = statement.data?.rows ?? [];
  const waiting = rows.filter((row) => !row.isInvoiced && row.share > 0);
  const paper = {
    output: "institution-statement",
    record: account ?? "",
    params: { from: period.start, to: period.end, anonymous: isAnonymous },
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
            <Field label="Dönem">
              {({ id: field }) => (
                <DateRange
                  id={field}
                  startLabel="Başlangıç"
                  endLabel="Bitiş"
                  value={period}
                  onChange={setPeriod}
                />
              )}
            </Field>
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
                : "Bu dönemde kurumun payı olan ücret yok."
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
