import type { TakenVatRate } from "@handijitcom/app-kit/program-react";
import {
  ProgramRecordDialog,
  useLoad,
  useVatRateHint,
} from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  RecordPage,
  useNavigation,
  WriteButton,
  LeaveQuestion,
} from "@handijitcom/app-kit/react";
import {
  PROCEDURE_TOPICS,
  RISKS,
} from "@handijitcom/engine-practice-management";
import {
  Alert,
  ConfirmDialog,
  formatPercent,
  FormGrid,
  FormGridItem,
  ReadOnlyValue,
  toast,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { useFields } from "../fields";
import { act, useEngine, useSave } from "../kit";
import type { Named, Row } from "../kit";
import type { Route } from "../routes";
import { quantityText } from "../stock";
import { priceText } from "./records-page";
import { SELDOM_ASKED, SERVICE_CARD } from "./ServicesPage";

type ServiceRow = Row &
  Named & {
    readonly checklist: readonly {
      readonly title: string;
      readonly without_file: boolean;
    }[];
    readonly stages: readonly { readonly title: string }[];
    readonly supplies: readonly {
      readonly product: string;
      readonly quantity: number;
    }[];
    readonly active: boolean;
    readonly vat: {
      readonly sale: { readonly rate: number | null; readonly source: string };
    };
  };

/** What each of the page's dialogs writes. */
const EDITED = {
  card: SERVICE_CARD,
  papers: ["checklist", "active"],
  stages: ["stages"],
  supplies: ["supplies"],
} as const;
type Edited = keyof typeof EDITED;

const TOPICS = PROCEDURE_TOPICS.map(({ field }) => field);

/** The words of the consent form of this service, written by the doctor. */
const ConsentTexts = ({
  row,
  onSaved,
}: {
  readonly row: ServiceRow;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const fields = useFields("service", row);
  const save = useSave();
  return (
    <ContentCard title="Onam formunun metinleri">
      <LeaveQuestion isDirty={fields.isDirty} />
      <Alert tone="info" variant="inline">
        Program tıbbi metin önermez; bu bölümleri hekim yazar. Olası istenmeyen
        sonuçlar boşken onam formu basılmaz.
      </Alert>
      {fields.draw(TOPICS)}
      {save.error !== null && <Alert tone="danger">{save.error}</Alert>}
      <span className="hd-practice-actions hd-practice-actions--end">
        <WriteButton
          type="button"
          isLoading={save.isSaving}
          disabled={!fields.isDirty}
          onClick={() => {
            if (fields.check(TOPICS) !== null) return;
            void save
              .run(() =>
                call("services.service:save", {
                  id: row.id,
                  version: row.version,
                  ...Object.fromEntries(
                    TOPICS.map((field) => [field, fields.values[field] ?? null])
                  ),
                })
              )
              .then((isDone) => {
                if (!isDone) return;
                toast.success("Onam metinleri kaydedildi.");
                onSaved();
              });
          }}
        >
          Kaydet
        </WriteButton>
      </span>
    </ContentCard>
  );
};

/** Hizmet: its price and length, the papers it needs and the words of its consent form. */
const ServicePage = ({
  id,
  tab = "card",
}: {
  readonly id: string;
  readonly tab?: string;
}): ReactElement => {
  const { call, has, term } = useEngine();
  const navigation = useNavigation<Route>();
  const [dialog, setDialog] = useState<Edited | "remove" | null>(null);
  const load = useLoad(async () => {
    const row = await call<ServiceRow>("services.service:get", id);
    const branch =
      typeof row["discipline"] === "string"
        ? await call<Named>("staff.skill:get", row["discipline"])
        : null;
    const supplies = await Promise.all(
      row.supplies.map(async ({ product, quantity }) => {
        // A product removed since is passed over when the service is done, too.
        const known = await call<Named>("catalog.product:get", product).catch(
          () => null
        );
        return `${known?.name ?? "Silinmiş ürün"} × ${quantityText(quantity)}`;
      })
    );
    return { row, branch: branch?.name ?? null, supplies };
  }, [id]);
  const row = load.data?.row ?? null;
  const vatHint = useVatRateHint(row?.vat.sale as TakenVatRate | undefined);
  const close = (): void => setDialog(null);
  const edit = (kind: Edited, label: string) => ({
    id: kind,
    label,
    isWrite: true,
    onSelect: () => setDialog(kind),
  });
  const shown = (label: string, value: string | null, span: 4 | 12 = 4) => (
    <FormGridItem span={span}>
      <ReadOnlyValue label={label} value={value} />
    </FormGridItem>
  );
  return (
    <>
      <RecordPage
        title={row?.name ?? term("service")}
        {...(row === null
          ? {}
          : {
              status: row.active
                ? ({ label: "Kullanımda", tone: "success" } as const)
                : ({ label: "Kullanılmıyor", tone: "neutral" } as const),
              meta: `${String(row["duration"])} dk · ${priceText(row["sale_price"])}`,
            })}
        back={{
          label: "Hizmetler ve paketler",
          onClick: () => navigation.navigate({ view: "services" }),
        }}
        actions={[
          edit("card", "Bilgileri düzenle"),
          ...(has("stock") ? [edit("supplies", "Kullanılan malzeme")] : []),
          ...(has("plans") ? [edit("stages", "Plandaki aşamaları")] : []),
          edit("papers", "Gereken belgeler ve durum"),
          {
            id: "remove",
            label: "Hizmeti sil",
            isDanger: true,
            onSelect: () => setDialog("remove"),
          },
        ]}
        activeTabId={tab}
        onTabChange={(to) =>
          navigation.replace({ view: "service", id, tab: to })
        }
        isLoading={load.isLoading && row === null}
        error={load.error}
        onRetry={load.reload}
        testId="service"
        tabs={[
          {
            id: "card",
            label: "Bilgiler",
            frame: "cards",
            content:
              row === null ? null : (
                <ContentCard title="Bilgiler">
                  <FormGrid>
                    {shown("Fiyat (KDV dahil)", priceText(row["sale_price"]))}
                    {row.vat.sale.rate !== null &&
                      shown(
                        "KDV",
                        `${formatPercent(row.vat.sale.rate / 100)}${row.vat.sale.source === "company" ? ", Firma ayarından" : ""}`
                      )}
                    {shown("Süre", `${String(row["duration"])} dk`)}
                    {shown("Hazırlık payı", `${String(row["prep_time"])} dk`)}
                    {shown("Kod", (row["code"] as string | null) || null)}
                    {shown(term("branch"), load.data?.branch ?? null)}
                    {shown(
                      "Gereken belgeler",
                      row.checklist
                        .map(({ title, without_file: isWithoutFile }) =>
                          isWithoutFile
                            ? `${title} (numara ve tarih yeter)`
                            : title
                        )
                        .join(", ") || null,
                      12
                    )}
                    {has("plans") &&
                      shown(
                        "Plandaki aşamaları",
                        row.stages.map(({ title }) => title).join(" → ") ||
                          null,
                        12
                      )}
                    {has("stock") &&
                      shown(
                        "Kullanılan malzeme",
                        load.data?.supplies.join(", ") || null,
                        12
                      )}
                  </FormGrid>
                </ContentCard>
              ),
          },
          {
            id: "consent",
            label: "Onam metinleri",
            frame: "cards",
            ...(row !== null && !row[RISKS] ? { isMarked: true } : {}),
            content:
              row === null ? null : (
                <ConsentTexts
                  key={JSON.stringify(TOPICS.map((topic) => row[topic]))}
                  row={row}
                  onSaved={load.reload}
                />
              ),
          },
        ]}
      />
      {row === null || dialog === null ? null : dialog === "remove" ? (
        <ConfirmDialog
          isOpen
          variant="destructive"
          title={`${row.name} silinsin mi?`}
          description="Kullanmayacağınız hizmeti silmek yerine “Kullanımda” işaretini kaldırabilirsiniz; silinen hizmet geri gelmez."
          confirmLabel="Hizmeti sil"
          onClose={close}
          onConfirm={() =>
            act(async () => {
              await call("services.service:remove", {
                id,
                version: row.version,
              });
              toast.success(`${row.name} silindi.`);
              navigation.replace({ view: "services" });
            })
          }
        />
      ) : (
        <ProgramRecordDialog
          record="service"
          row={row}
          fields={EDITED[dialog]}
          more={SELDOM_ASKED}
          {...(vatHint === undefined ? {} : { hints: { vat_rate: vatHint } })}
          title={row.name}
          onClose={close}
          onSaved={() => {
            close();
            load.reload();
          }}
        />
      )}
    </>
  );
};

export { ServicePage };
