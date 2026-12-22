import {
  ProgramRecordDialog,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  RecordPage,
  useNavigation,
  useUnsavedWork,
  WriteButton,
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
import { priceText, SERVICE_CARD } from "./settings-lists";

type ServiceRow = Row &
  Named & {
    readonly checklist: readonly { readonly title: string }[];
    readonly active: boolean;
  };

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
  useUnsavedWork(fields.isDirty);
  return (
    <ContentCard title="Onam formunun metinleri">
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
const ServicePage = ({ id }: { readonly id: string }): ReactElement => {
  const { call, term } = useEngine();
  const navigation = useNavigation<Route>();
  const [tab, setTab] = useState("card");
  const [dialog, setDialog] = useState<"card" | "papers" | "remove" | null>(
    null
  );
  const load = useLoad(async () => {
    const row = await call<ServiceRow>("services.service:get", id);
    const branch =
      typeof row["discipline"] === "string"
        ? await call<Named>("staff.skill:get", row["discipline"])
        : null;
    return { row, branch: branch?.name ?? null };
  }, [id]);
  const row = load.data?.row ?? null;
  const close = (): void => setDialog(null);
  const edit = (kind: "card" | "papers", label: string) => ({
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
          label: "Hizmet ve paketler",
          onClick: () =>
            navigation.navigate({ view: "settings", section: "services" }),
        }}
        actions={[
          edit("card", "Bilgileri düzenle"),
          edit("papers", "Gereken belgeler ve durum"),
          {
            id: "remove",
            label: "Hizmeti sil",
            isDanger: true,
            onSelect: () => setDialog("remove"),
          },
        ]}
        activeTabId={tab}
        onTabChange={setTab}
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
                    {shown(
                      "KDV",
                      typeof row["vat_rate"] === "number"
                        ? formatPercent(row["vat_rate"] / 100)
                        : null
                    )}
                    {shown("Süre", `${String(row["duration"])} dk`)}
                    {shown("Hazırlık payı", `${String(row["prep_time"])} dk`)}
                    {shown("Kod", (row["code"] as string | null) || null)}
                    {shown(term("branch"), load.data?.branch ?? null)}
                    {shown(
                      "Gereken belgeler",
                      row.checklist.map(({ title }) => title).join(", ") ||
                        null,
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
                  key={row.version}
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
              navigation.navigate({ view: "settings", section: "services" });
            })
          }
        />
      ) : (
        <ProgramRecordDialog
          record="service"
          row={row}
          fields={dialog === "card" ? SERVICE_CARD : ["checklist", "active"]}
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
