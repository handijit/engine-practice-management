import { formatDay } from "@handijitcom/app-kit";
import {
  ProgramRecordDialog,
  RecordListSettings,
  useLoad,
  useSettingsForm,
} from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  PatternState,
  TableCard,
  useNavigation,
  useReadOnly,
  WriteButton,
} from "@handijitcom/app-kit/react";
import type { SettingsForm } from "@handijitcom/app-kit/program-react";
import { CustomFieldEditor } from "@handijitcom/domain-custom-field/react";
import type { CustomFieldDefinition } from "@handijitcom/domain-custom-field";
import {
  COVERAGE_KINDS,
  FORM_KINDS,
  INSTITUTION_KINDS,
} from "@handijitcom/engine-practice-management";
import type { ConsentDraft } from "@handijitcom/engine-practice-management";
import {
  Checkbox,
  DataTable,
  formatMoney,
  formatNumber,
  formatPercent,
  formatPhone,
  Text,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import type { ReactElement, ReactNode } from "react";
import { useState } from "react";

import { labelOf, LIST_LIMIT, useEngine } from "../kit";
import type { Named, Page, Row } from "../kit";
import { subjectOf } from "../menu";
import type { Route } from "../routes";
import { NewTemplateDialog } from "./TemplatePage";

type NamedRow = Row & Named;

const nameColumn: DataTableColumn<NamedRow> = {
  key: "name",
  label: "Ad",
  isAlwaysVisible: true,
  render: (row) => row.name,
};
const usedColumn: DataTableColumn<NamedRow> = {
  key: "active",
  label: "Kullanımda",
  render: (row) => (row["active"] === false ? "Hayır" : "Evet"),
};
/** A price of the service list (price4) as money. */
const priceText = (price4: unknown): string =>
  typeof price4 === "number" ? formatMoney(Math.round(price4 / 100)) : "–";

/** The names of a record's rows by their ids, for the lists that only keep the id. */
const useNames = (channel: string): ((id: unknown) => string) => {
  const { call } = useEngine();
  const list = useLoad(
    () => call<Page<NamedRow>>(`${channel}:list`, { limit: LIST_LIMIT }),
    [channel]
  );
  return (id) => list.data?.rows.find((row) => row.id === id)?.name ?? "";
};

/** A settings list whose rows open their own page; the new one is asked in a dialog. */
const PageList = ({
  channel,
  title,
  addLabel,
  emptyMessage,
  columns,
  onOpen,
  dialog,
}: {
  readonly channel: string;
  readonly title: string;
  readonly addLabel: string;
  readonly emptyMessage: string;
  readonly columns: readonly DataTableColumn<NamedRow>[];
  readonly onOpen: (id: string) => void;
  /** The new record's dialog. */
  readonly dialog: (onClose: () => void) => ReactNode;
}): ReactElement => {
  const { call } = useEngine();
  const [isAdding, setAdding] = useState(false);
  const load = useLoad(
    () => call<Page<NamedRow>>(`${channel}:list`, { limit: LIST_LIMIT }),
    [channel]
  );
  const page = load.data;
  return (
    <>
      <TableCard
        title={title}
        toolbar={
          <WriteButton
            type="button"
            variant={UIVariant.SECONDARY}
            onClick={() => setAdding(true)}
          >
            {addLabel}
          </WriteButton>
        }
        {...(page !== null && page.total > page.rows.length
          ? {
              footer: `${String(page.total)} kaydın ilk ${String(page.rows.length)} tanesi gösteriliyor.`,
            }
          : {})}
      >
        <PatternState
          isLoading={page === null}
          error={load.error}
          onRetry={load.reload}
          skeletonRows={3}
        >
          <DataTable<NamedRow>
            label={title}
            rows={[...(page?.rows ?? [])]}
            getRowKey={(row) => row.id}
            onRowActivate={(row) => onOpen(row.id)}
            emptyMessage={emptyMessage}
            columns={[...columns]}
          />
        </PatternState>
      </TableCard>
      {isAdding && dialog(() => setAdding(false))}
    </>
  );
};

/** Personel: who works here, each on their own page, and what they are experts of. */
const StaffSettings = (): ReactElement => {
  const { lower, term } = useEngine();
  const navigation = useNavigation<Route>();
  return (
    <div className="hd-practice-stack">
      <PageList
        channel="staff.employee"
        title={term("staff.plural")}
        addLabel={`${term("staff")} ekle`}
        emptyMessage={`Henüz ${lower("staff")} yok.`}
        onOpen={(id) => navigation.navigate({ view: "employee", id })}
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
            title={`${term("staff")} ekle`}
            onClose={onClose}
            onSaved={(row) =>
              navigation.navigate({ view: "employee", id: row.id })
            }
          />
        )}
      />
      <ContentCard title={term("branch.plural")}>
        <RecordListSettings<NamedRow>
          record="skill"
          label={term("branch.plural")}
          addLabel={`${term("branch")} ekle`}
          emptyMessage={`Henüz ${lower("branch")} yok.`}
          columns={[nameColumn, usedColumn]}
        />
      </ContentCard>
    </div>
  );
};

/** Hizmet ve paketler: the price list, the packages, and what an institution pays of them. */
const ServiceSettings = (): ReactElement => {
  const { lower, term } = useEngine();
  const navigation = useNavigation<Route>();
  const institutionOf = useNames("party.institution");
  const serviceOf = useNames("services.service");
  return (
    <div className="hd-practice-stack">
      <PageList
        channel="services.service"
        title={term("service.plural")}
        addLabel={`${term("service")} ekle`}
        emptyMessage={`Henüz ${lower("service")} yok.`}
        onOpen={(id) => navigation.navigate({ view: "service", id })}
        columns={[
          nameColumn,
          {
            key: "duration",
            label: "Süre",
            isNumeric: true,
            render: (row) => `${String(row["duration"])} dk`,
          },
          {
            key: "price",
            label: "Fiyat (KDV dahil)",
            isMoney: true,
            render: (row) => priceText(row["sale_price"]),
          },
          usedColumn,
        ]}
        dialog={(onClose) => (
          <ProgramRecordDialog
            record="service"
            fields={SERVICE_CARD}
            title={`${term("service")} ekle`}
            onClose={onClose}
            onSaved={(row) =>
              navigation.navigate({ view: "service", id: row.id })
            }
          />
        )}
      />
      <ContentCard title={term("package.plural")}>
        <RecordListSettings<NamedRow>
          record="package"
          label={term("package.plural")}
          addLabel={`${term("package")} ekle`}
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
              key: "price",
              label: "Fiyat (KDV dahil)",
              isMoney: true,
              render: (row) => priceText(row["sale_price"]),
            },
            usedColumn,
          ]}
        />
      </ContentCard>
      <ContentCard title={term("priceList.plural")}>
        <RecordListSettings<NamedRow>
          record="price_list"
          label={term("priceList.plural")}
          addLabel={`${term("priceList")} ekle`}
          emptyMessage={`Henüz ${lower("priceList")} yok.`}
          columns={[
            nameColumn,
            {
              key: "institution",
              label: term("institution"),
              render: (row) => institutionOf(row["institution"]),
            },
            {
              key: "until",
              label: "Bitiş",
              render: (row) =>
                typeof row["valid_to"] === "string"
                  ? formatDay(row["valid_to"])
                  : "Süresiz",
            },
            {
              key: "count",
              label: term("service"),
              isNumeric: true,
              render: (row) => String(row["line_count"]),
            },
          ]}
        />
      </ContentCard>
      <ContentCard title={term("coverageRule.plural")}>
        <RecordListSettings<Row>
          record="coverage_rule"
          label={term("coverageRule.plural")}
          addLabel={`${term("coverageRule")} ekle`}
          emptyMessage={`Henüz ${lower("coverageRule")} yok.`}
          columns={[
            {
              key: "institution",
              label: term("institution"),
              isAlwaysVisible: true,
              render: (row) => institutionOf(row["institution"]),
            },
            {
              key: "service",
              label: term("service"),
              render: (row) =>
                row["service"] === null
                  ? "Öteki bütün hizmetler"
                  : serviceOf(row["service"]),
            },
            {
              key: "share",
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
      </ContentCard>
    </div>
  );
};

/** The service's fields its card asks; the papers and the consent texts are on its page. */
const SERVICE_CARD = [
  "name",
  "code",
  "sale_price",
  "vat_rate",
  "duration",
  "prep_time",
  "discipline",
] as const;

/** Kurumlar: the insurers and the firms that pay a share. */
const InstitutionSettings = (): ReactElement => {
  const { lower, term } = useEngine();
  const navigation = useNavigation<Route>();
  return (
    <PageList
      channel="party.institution"
      title={term("institution.plural")}
      addLabel={`${term("institution")} ekle`}
      emptyMessage={`Henüz ${lower("institution")} yok.`}
      onOpen={(id) => navigation.navigate({ view: "institution", id })}
      columns={[
        nameColumn,
        {
          key: "kind",
          label: "Tür",
          render: (row) => labelOf(INSTITUTION_KINDS, row["kind"]),
        },
        {
          key: "clients",
          label: "Poliçesi olan",
          isNumeric: true,
          render: (row) => String(row["clients"]),
        },
      ]}
      dialog={(onClose) => (
        <ProgramRecordDialog
          record="institution"
          fields={["name", "kind", "tax_number", "tax_office", "phone"]}
          title={`${term("institution")} ekle`}
          onClose={onClose}
          onSaved={(row) =>
            navigation.navigate({ view: "institution", id: row.id })
          }
        />
      )}
    />
  );
};

const numberOr = (value: unknown): string =>
  typeof value === "number" ? formatNumber(value / 10_000, 4) : "…";

/** The practice's own fields on the file, in domain-custom-field's editor. */
const FileFields = (): ReactElement => {
  const { call, profile } = useEngine();
  const isReadOnly = useReadOnly() !== null;
  const entity = subjectOf(profile);
  const load = useLoad(
    () =>
      call<{ fields: readonly CustomFieldDefinition[] }>(
        "forms.custom-field.list",
        { entity, includeArchived: true }
      ),
    [entity]
  );
  const write = async (action: string, input: object): Promise<void> => {
    await call(`forms.custom-field.${action}`, input);
    load.reload();
  };
  return (
    <TableCard title="Dosyaya eklediğiniz alanlar">
      <PatternState
        isLoading={load.data === null}
        error={load.error}
        onRetry={load.reload}
        skeletonRows={2}
      >
        <CustomFieldEditor
          entity={entity}
          fields={load.data?.fields ?? []}
          isReadOnly={isReadOnly}
          onCreate={(field) => write("save", { entity, field })}
          onUpdate={(id, version, field) =>
            write("save", { entity, id, version, field })
          }
          onReorder={(ids) => write("reorder", { entity, ids })}
          onArchive={(id, version) => write("archive", { id, version })}
          onRestore={(id, version) => write("restore", { id, version })}
        />
      </PatternState>
    </TableCard>
  );
};

/** Formlar ve ölçümler: the forms, what is measured, the diagnoses and the file's own fields. */
const FormSettings = (): ReactElement => {
  const { lower, term } = useEngine();
  const navigation = useNavigation<Route>();
  return (
    <div className="hd-practice-stack">
      <PageList
        channel="forms.template"
        title={term("formTemplate.plural")}
        addLabel={`${term("formTemplate")} ekle`}
        emptyMessage={`Henüz ${lower("formTemplate")} yok.`}
        onOpen={(id) => navigation.navigate({ view: "form-template", id })}
        columns={[
          nameColumn,
          {
            key: "kind",
            label: "Tür",
            render: (row) => labelOf(FORM_KINDS, row["kind"]),
          },
          {
            key: "revision",
            label: "Durum",
            render: (row) =>
              typeof row["revision_no"] === "number"
                ? `Sürüm ${String(row["revision_no"])}`
                : "Taslak",
          },
        ]}
        dialog={(onClose) => <NewTemplateDialog onClose={onClose} />}
      />
      <ContentCard title={term("measureType.plural")}>
        <RecordListSettings<NamedRow>
          record="measure_type"
          fields={[
            "name",
            "code",
            "unit",
            "ref_low",
            "ref_high",
            "formula",
            "qualifiers",
          ]}
          label={term("measureType.plural")}
          addLabel={`${term("measureType")} ekle`}
          emptyMessage={`Henüz ${lower("measureType")} yok.`}
          columns={[
            nameColumn,
            {
              key: "unit",
              label: "Birim",
              render: (row) => String(row["unit"] ?? "–"),
            },
            {
              key: "range",
              label: "Olağan aralık",
              render: (row) =>
                row["ref_low"] === null && row["ref_high"] === null
                  ? "–"
                  : `${numberOr(row["ref_low"])} – ${numberOr(row["ref_high"])}`,
            },
            {
              key: "formula",
              label: "Formül",
              render: (row) => String(row["formula"] ?? "–"),
            },
          ]}
        />
      </ContentCard>
      <ContentCard title={term("diagnosisCode.plural")}>
        <RecordListSettings<Row>
          record="diagnosis_code"
          label={term("diagnosisCode.plural")}
          addLabel={`${term("diagnosisCode")} ekle`}
          emptyMessage="Henüz tanı yok. Elinizdeki ICD-10 listesini İçe ve dışa aktarma bölümünden alın."
          columns={[
            {
              key: "code",
              label: "Kod",
              isAlwaysVisible: true,
              render: (row) => String(row["code"]),
            },
            {
              key: "text",
              label: "Tanı",
              render: (row) => String(row["text"]),
            },
          ]}
        />
      </ContentCard>
      <FileFields />
    </div>
  );
};

/** Whether the staff keeps the secrets of a health profession; it decides one topic's need. */
const useConsentSettings = (): SettingsForm<{
  readonly isHealth: boolean;
}> =>
  useSettingsForm<{ readonly isHealth: boolean }>({
    keys: ["consent.healthProfession"],
    read: (values) => ({
      isHealth: values["consent.healthProfession"] === true,
    }),
    write: ({ isHealth }) => ({ "consent.healthProfession": isHealth }),
  });

type TextRow = Row & {
  readonly title: string;
  readonly notice_kind: string;
  readonly revision: number;
  readonly effective_on: string;
};

/** Aydınlatma ve rıza metinleri: the wordings in force and the ready ones not yet published. */
const ConsentSettings = ({
  isHealth,
  onHealth,
}: {
  readonly isHealth: boolean;
  readonly onHealth: (isHealth: boolean) => void;
}): ReactElement => {
  const { call } = useEngine();
  const [dialog, setDialog] = useState<TextRow | ConsentDraft | "new" | null>(
    null
  );
  const load = useLoad(async () => {
    const [texts, { drafts }] = await Promise.all([
      call<Page<TextRow>>("consent.notice:list", { limit: LIST_LIMIT }),
      call<{ drafts: readonly ConsentDraft[] }>("consent.draft.list"),
    ]);
    return { texts: texts.rows, drafts };
  }, []);
  const open = async (row: TextRow): Promise<void> =>
    setDialog(await call<TextRow>("consent.notice:get", row.id));
  const close = (): void => setDialog(null);
  const { drafts = [], texts = [] } = load.data ?? {};
  const isPublished = (each: TextRow | ConsentDraft): each is TextRow =>
    "version" in each;
  return (
    <div className="hd-practice-stack">
      <Checkbox
        label="Çalışanlar sağlık mesleğindendir ve sır saklamakla yükümlüdür"
        checked={isHealth}
        onChange={(event) => onHealth(event.target.checked)}
      />
      {!isHealth && (
        <Text>
          Sağlık verisi için açık rıza her dosyada istenir (KVKK madde 6/3).
        </Text>
      )}
      <PatternState
        isLoading={load.data === null}
        error={load.error}
        onRetry={load.reload}
        skeletonRows={3}
      >
        <div className="hd-practice-stack">
          {drafts.length > 0 && (
            <TableCard
              title="Hazır metinler"
              footer="Metni kendi işleyişinize göre tamamlayıp hukuk danışmanınıza gösterin; yayınlamadan kimseye verilmez."
            >
              <DataTable<ConsentDraft>
                label="Hazır metinler"
                rows={[...drafts]}
                getRowKey={(row) => row.code}
                onRowActivate={(row) => setDialog(row)}
                columns={[
                  {
                    key: "title",
                    label: "Konu",
                    isAlwaysVisible: true,
                    render: (row) => row.title,
                  },
                  {
                    key: "actions",
                    srLabel: "İşlemler",
                    isPrintHidden: true,
                    render: (row) => (
                      <WriteButton
                        type="button"
                        variant={UIVariant.SECONDARY}
                        size={UISize.XSMALL}
                        onClick={(event) => {
                          event.stopPropagation();
                          setDialog(row);
                        }}
                      >
                        Tamamla ve yayınla
                      </WriteButton>
                    ),
                  },
                ]}
              />
            </TableCard>
          )}
          <TableCard
            title="Yayınlanan metinler"
            toolbar={
              <WriteButton
                type="button"
                variant={UIVariant.SECONDARY}
                onClick={() => setDialog("new")}
              >
                Metin ekle
              </WriteButton>
            }
            footer="Değişen metin yeni sürüm olur; eski sürümü alanlardan yeniden istenir."
          >
            <DataTable<TextRow>
              label="Yayınlanan metinler"
              rows={[...texts]}
              getRowKey={(row) => row.id}
              onRowActivate={(row) => void open(row)}
              emptyMessage="Yayınlanmış metin yok."
              columns={[
                {
                  key: "title",
                  label: "Konu",
                  isAlwaysVisible: true,
                  render: (row) => row.title,
                },
                {
                  key: "kind",
                  label: "Tür",
                  render: (row) =>
                    row.notice_kind === "notice" ? "Aydınlatma" : "Açık rıza",
                },
                {
                  key: "revision",
                  label: "Sürüm",
                  isNumeric: true,
                  render: (row) => String(row.revision),
                },
                {
                  key: "since",
                  label: "Yürürlük",
                  render: (row) => formatDay(row.effective_on),
                },
              ]}
            />
          </TableCard>
        </div>
      </PatternState>
      {dialog !== null && (
        <ProgramRecordDialog
          record="consent_notice"
          row={dialog !== "new" && isPublished(dialog) ? dialog : null}
          fields={
            dialog !== "new" && isPublished(dialog)
              ? ["title", "text"]
              : ["title", "notice_kind", "text"]
          }
          {...(dialog !== "new" && !isPublished(dialog)
            ? {
                initial: {
                  code: dialog.code,
                  title: dialog.title,
                  notice_kind: dialog.kind,
                  text: dialog.text,
                },
              }
            : {})}
          title={dialog === "new" ? "Metin ekle" : dialog.title}
          description="{kurum}, {adres} ve {telefon} yazdırırken kendi bilgilerinizle dolar."
          submitLabel="Yayınla"
          onClose={close}
          onSaved={() => {
            close();
            load.reload();
          }}
        />
      )}
    </div>
  );
};

export {
  ConsentSettings,
  FormSettings,
  InstitutionSettings,
  priceText,
  SERVICE_CARD,
  ServiceSettings,
  StaffSettings,
  useConsentSettings,
};
