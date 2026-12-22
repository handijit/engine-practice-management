import { formatDay } from "@handijitcom/app-kit";
import {
  ProgramRecordDialog,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  RecordPage,
  useNavigation,
  WriteFormDialog,
} from "@handijitcom/app-kit/react";
import {
  ConfirmDialog,
  Field,
  formatPhone,
  Select,
  Text,
  toast,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { AccountTab } from "../account";
import { CustomFieldsDialog, MergeDialog } from "../dialogs/client";
import { DisposalDialog } from "../dialogs/disposal";
import { MeasurementDialog } from "../dialogs/measurement";
import { entityOf } from "../documents";
import { act, LIST_LIMIT, statusBadge, useEngine, useSave } from "../kit";
import type { Named, Page, Row } from "../kit";
import { subjectOf } from "../menu";
import type { Route } from "../routes";
import { useSlots } from "../slots";
import { ConsentsTab } from "./client-consents";
import { DocumentsTab } from "./client-documents";
import { FormsTab } from "./client-forms";
import { SummaryTab } from "./client-summary";
import type { Opened } from "./client-summary";

const CARD_FIELDS = [
  "name",
  "tax_number",
  "birth_date",
  "sex",
  "file_no",
  "client_status",
  "alert_note",
] as const;
const CONTACT_FIELDS = [
  "phone",
  "email",
  "address",
  "district",
  "city",
  "source_channel",
  "primary_staff",
] as const;
const ANIMAL_FIELDS = [
  "name",
  "owner",
  "birth_date",
  "sex",
  "client_status",
  "primary_staff",
  "alert_note",
] as const;

type Dialog =
  | "contact"
  | "custom"
  | "dispose"
  | "edit"
  | "fill"
  | "measure"
  | "merge"
  | "remove";

/** Dosya: who it is and what must be known on top, then everything kept about them. */
const ClientPage = ({
  id,
  tab = "summary",
}: {
  readonly id: string;
  readonly tab?: string;
}): ReactElement => {
  const { call, excel, print, profile, term } = useEngine();
  const navigation = useNavigation<Route>();
  const slots = useSlots();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  // What the tabs read again after an act.
  const [round, setRound] = useState(0);
  const load = useLoad(
    () => call<Opened>("party.open", { client: id }),
    [id, round]
  );
  const opened = load.data;
  const client = opened?.client ?? null;
  const subject = subjectOf(profile);
  const isAnimal = subject === "animal";
  const named: Named = { id, name: client?.name ?? "" };
  const close = (): void => setDialog(null);
  const changed = (): void => {
    close();
    setRound((value) => value + 1);
  };
  const show = (next: string): void =>
    navigation.replace({ view: "client", id, tab: next });
  const card = { output: "client-card", record: id };
  const missing = opened?.consentMissing.length ?? 0;
  const fill = {
    label: "Form doldur",
    isWrite: true,
    onClick: () => setDialog("fill"),
  };
  const opens = (kind: Dialog, label: string) => ({
    id: kind,
    label,
    isWrite: true,
    onSelect: () => setDialog(kind),
  });
  return (
    <>
      <RecordPage
        title={client?.name ?? term(subject)}
        {...(client === null || opened === null
          ? {}
          : {
              status: statusBadge(client.client_status),
              meta: [
                client.file_no,
                isAnimal ? opened.contact.name : null,
                opened.contact.phone === null
                  ? null
                  : formatPhone(opened.contact.phone),
                client.last_visit === null
                  ? "Henüz gelmedi"
                  : `Son geliş ${formatDay(client.last_visit)}`,
              ]
                .filter(Boolean)
                .join(" · "),
            })}
        back={{
          label: term(`${subject}.plural`),
          onClick: () => navigation.navigate({ view: "clients" }),
        }}
        // The documents' panel has the one primary button of its tab ("Dosya ekle").
        {...(client === null || tab === "documents"
          ? {}
          : {
              nextStep:
                client.client_status === "prospect"
                  ? {
                      label: "Aktif yap",
                      isWrite: true,
                      onClick: () =>
                        void act(async () => {
                          await call("party.activate", { client: id });
                          toast.success(`${client.name} aktif oldu.`);
                          changed();
                        }),
                    }
                  : missing > 0 && tab !== "consents"
                    ? {
                        label: "Rızayı tamamla",
                        onClick: () => show("consents"),
                      }
                    : fill,
            })}
        actions={[
          {
            id: "print",
            label: "Dosya dökümünü yazdır",
            onSelect: () => void print(card),
          },
          opens("edit", "Bilgileri düzenle"),
          ...(isAnimal ? [] : [opens("contact", "İletişimi düzenle")]),
          { ...opens("fill", fill.label) },
          opens("measure", "Ölçüm gir"),
          {
            id: "excel",
            label: "Dosyayı Excel'e aktar",
            onSelect: () => void excel(card),
          },
          opens("merge", "Aynı kaydı birleştir"),
          { ...opens("dispose", "Kişisel veriyi imha et"), isDanger: true },
          { ...opens("remove", "Boş dosyayı sil"), isDanger: true },
        ]}
        activeTabId={tab}
        onTabChange={show}
        isLoading={load.isLoading && opened === null}
        error={load.error}
        onRetry={load.reload}
        testId="client"
        tabs={[
          {
            id: "summary",
            label: "Özet",
            frame: "cards",
            content:
              opened === null ? null : (
                <SummaryTab
                  key={round}
                  opened={opened}
                  onCustom={() => setDialog("custom")}
                  onConsents={() => show("consents")}
                  onChanged={changed}
                />
              ),
          },
          ...(slots.clientTabs ?? []).map(({ render, ...slot }) => ({
            ...slot,
            frame: "cards" as const,
            content: render(id),
          })),
          {
            id: "forms",
            label: "Formlar ve ölçümler",
            frame: "cards",
            content: (
              <FormsTab
                key={round}
                client={named}
                onFill={() => setDialog("fill")}
                onMeasure={() => setDialog("measure")}
                onChanged={changed}
              />
            ),
          },
          {
            id: "documents",
            label: "Belgeler",
            frame: "cards",
            content: <DocumentsTab client={id} />,
          },
          {
            id: "account",
            label: "Hesap",
            frame: "cards",
            content:
              opened === null ? null : (
                <AccountTab account={opened.accountId} />
              ),
          },
          {
            id: "consents",
            label: "Rıza",
            frame: "cards",
            content: (
              <ConsentsTab
                key={round}
                client={named}
                isAnimal={isAnimal}
                onChanged={changed}
              />
            ),
          },
        ]}
      />
      {client === null || opened === null || dialog === null ? null : dialog ===
          "edit" || dialog === "contact" ? (
        <ProgramRecordDialog
          record={subject}
          row={client}
          fields={
            isAnimal
              ? ANIMAL_FIELDS
              : dialog === "edit"
                ? CARD_FIELDS
                : CONTACT_FIELDS
          }
          title={client.name}
          onClose={close}
          onSaved={changed}
        />
      ) : dialog === "custom" ? (
        <CustomFieldsDialog
          client={named}
          custom={opened.custom}
          onClose={close}
          onSaved={changed}
        />
      ) : dialog === "fill" ? (
        <StartFormDialog client={named} onClose={close} />
      ) : dialog === "measure" ? (
        <MeasurementDialog client={named} onClose={close} onSaved={changed} />
      ) : dialog === "merge" ? (
        <MergeDialog
          keep={{ ...named, phone: opened.contact.phone }}
          onClose={close}
          onMerged={changed}
        />
      ) : dialog === "dispose" ? (
        <DisposalDialog
          client={named}
          contact={opened.contact.id}
          isAnimal={isAnimal}
          onClose={close}
        />
      ) : (
        <ConfirmDialog
          isOpen
          variant="destructive"
          title={`${client.name} silinsin mi?`}
          description="Yalnız yanlış açılmış boş dosya silinir. İçinde belge, form ya da rıza olan dosya durur; onu pasif yapın."
          confirmLabel="Sil"
          onClose={close}
          onConfirm={() =>
            act(async () => {
              const gone = await call<{ version: number }>(
                `party.${subject}:remove`,
                { id, version: client.version }
              );
              navigation.navigate({ view: "clients" });
              toast.success(`${client.name} silindi.`, {
                action: {
                  label: "Geri al",
                  onClick: () =>
                    void act(async () => {
                      await call(`party.${subject}:restore`, {
                        id,
                        version: gone.version,
                      });
                      navigation.navigate({ view: "client", id });
                    }),
                },
              });
            })
          }
        />
      )}
    </>
  );
};

/** Form doldur: which published form; it opens on its own page, half filled until completed. */
const StartFormDialog = ({
  client,
  onClose,
}: {
  readonly client: Named;
  readonly onClose: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const [template, setTemplate] = useState<string | null>(null);
  const save = useSave(["template"]);
  const templates = useLoad(
    () =>
      call<Page<Row & Named & { readonly revision_no: number | null }>>(
        "forms.template:list",
        { limit: LIST_LIMIT }
      ),
    []
  );
  const published = (templates.data?.rows ?? []).filter(
    (row) => row.revision_no !== null && row["active"] !== false
  );
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Form doldur · ${client.name}`}
      submitLabel="Formu aç"
      isSubmitting={save.isSaving}
      isSubmitDisabled={template === null}
      submitDisabledReason="Formu seçin."
      error={save.error}
      onSubmit={async () => {
        await save.run(async () => {
          const response = await call<string>("forms.response.start", {
            template,
            owner: entityOf(client.id),
            target: entityOf(client.id),
          });
          navigation.navigate({ view: "form", id: response });
        });
      }}
      size="compact"
      testId="start-form-dialog"
    >
      {templates.data !== null && published.length === 0 ? (
        <Text>
          Yayınlanmış form yok. Ayarlar › Formlar ve ölçümler bölümünde bir
          şablon hazırlayıp yayınlayın.
        </Text>
      ) : (
        <Field label="Form" isRequired error={save.fieldError("template")}>
          {({ id, ...aria }) => (
            <Select<string>
              {...aria}
              id={id}
              label="Form"
              placeholder="Seçin"
              options={published.map((row) => ({
                value: row.id,
                label: row.name,
              }))}
              value={template}
              onChange={setTemplate}
            />
          )}
        </Field>
      )}
    </WriteFormDialog>
  );
};

export { ClientPage };
