import { withAlertNote } from "../alert-note";
import { formatDay, todayIso } from "@handijitcom/app-kit";
import {
  ProgramRecordDialog,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  RecordPage,
  useNavigation,
  useShellNavigate,
} from "@handijitcom/app-kit/react";
import { ConfirmDialog, formatPhone, toast } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { AccountTab } from "../account";
import { BookingDialog } from "../dialogs/booking";
import { CustomFieldsDialog, MergeDialog } from "../dialogs/client";
import { DebtDialog } from "../dialogs/debt";
import { DisposalDialog } from "../dialogs/disposal";
import { MeasurementDialog } from "../dialogs/measurement";
import { FileMessage } from "../dialogs/message";
import { OpenEncounterDialog } from "../dialogs/open-encounter";
import { StartFormDialog } from "../dialogs/start-form";
import { act, statusBadge, useEngine } from "../kit";
import type { Named } from "../kit";
import { subjectOf } from "../menu";
import type { Route } from "../routes";
import { useSlots } from "../slots";
import { useOpenEncounter, VisitDrawer } from "../visit-drawer";
import { ConsentsTab } from "./client-consents";
import { DocumentsTab } from "./client-documents";
import { FormsTab } from "./client-forms";
import { MeasureCards } from "./client-measures";
import { PlansTab } from "./client-plans";
import { SummaryTab } from "./client-summary";
import type { Opened } from "./client-summary";
import { VisitsTab } from "./client-visits";

const CARD_FIELDS = [
  "name",
  "tax_number",
  "birth_date",
  "sex",
  "file_no",
  "client_status",
  "alert_note",
  "phone",
  "email",
  "address",
  "district",
  "city",
  "source_channel",
  "primary_staff",
] as const;
/** An animal's are its owner's. */
const BILLING_FIELDS = ["tax_office", "e_invoice", "opening_balance"] as const;
const ANIMAL_FIELDS = [
  "name",
  "owner",
  "species",
  "breed",
  "birth_date",
  "sex",
  "neutered",
  "color",
  "microchip",
  "passport_no",
  "file_no",
  "client_status",
  "primary_staff",
  "alert_note",
] as const;

type Dialog =
  | "billing"
  | "book"
  | "custom"
  | "debt"
  | "dispose"
  | "edit"
  | "fill"
  | "lab"
  | "measure"
  | "merge"
  | "message"
  | "open"
  | "remove"
  | "unmerge";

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
  /** From a message: the page it is about may be closed by then, or behind another. */
  const openTab = useShellNavigate<Route>();
  const slots = useSlots();
  const openEncounter = useOpenEncounter();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [visit, setVisit] = useState<string | null>(null);
  // What the tabs read again after an act.
  const [round, setRound] = useState(0);
  const load = useLoad(
    () => call<Opened>("party.open", { client: id }),
    [id, round]
  );
  const opened = load.data;
  const merged = useLoad(
    () => call<Named | null>("party.duplicates.merged", { client: id }),
    [id, round]
  ).data;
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
  const current = opened?.openEncounters?.[0]?.id;
  const isDeceased = client?.client_status === "deceased";
  /** Whoever is here is written about; whoever is not is given an hour. */
  const usual =
    current !== undefined
      ? {
          label: `${term("encounter")} sürüyor`,
          onClick: () =>
            navigation.navigate({ view: "encounter", id: current }),
        }
      : opened?.appointments?.[0]?.startsAt.slice(0, 10) === todayIso()
        ? {
            label: `${term("encounter")} aç`,
            isWrite: true,
            onClick: () => see(),
          }
        : isDeceased
          ? {
              label: "Dosya dökümünü yazdır",
              onClick: () => print(card),
            }
          : {
              label: "Randevu ver",
              isWrite: true,
              onClick: () => setDialog("book"),
            };
  /** With whom: today's appointment says; else the file's own, or it is asked for. */
  const see = (): void | Promise<void> => {
    const [visit] = opened?.appointments ?? [];
    if (visit !== undefined && visit.startsAt.slice(0, 10) === todayIso())
      return act(() => openEncounter({ appointment: visit.id }));
    if (client?.primary_staff != null)
      return act(() =>
        openEncounter({ client: id, staff: client.primary_staff })
      );
    setDialog("open");
  };
  /** The sector's tabs that stand after one of the engine's; undefined: after the plans. */
  const sectorTabs = (place: "summary" | "encounters" | undefined) =>
    (slots.clientTabs ?? [])
      .filter(({ after }) => after === place)
      .map(({ render, id: tabId, label }) => ({
        id: tabId,
        label,
        frame: "cards" as const,
        content: render(id),
      }));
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
                formatPhone(
                  opened.contact.phone ?? client.relative_phone ?? ""
                ),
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
                        act(async () => {
                          await call("party.activate", { client: id });
                          toast.success(`${client.name} aktif oldu.`);
                          changed();
                        }),
                    }
                  : missing > 0 && current === undefined && tab !== "consents"
                    ? {
                        label: "Rızayı tamamla",
                        onClick: () => show("consents"),
                      }
                    : usual,
            })}
        actions={[
          {
            id: "print",
            label: "Dosya dökümünü yazdır",
            onSelect: () => print(card),
          },
          opens("edit", "Bilgileri düzenle"),
          ...(isAnimal
            ? []
            : [opens("billing", "Fatura bilgileri ve önceki borç")]),
          ...(isDeceased ? [] : [opens("book", "Randevu ver")]),
          {
            id: "see",
            label: `${term("encounter")} aç`,
            isWrite: true,
            onSelect: see,
          },
          { ...opens("message", "Mesaj yaz"), isWrite: false },
          opens("debt", "Borç yaz"),
          opens("fill", "Form doldur"),
          opens("measure", "Ölçüm gir"),
          {
            id: "excel",
            label: "Dosyayı Excel'e aktar",
            onSelect: () => excel(card),
          },
          opens("merge", "Aynı kaydı birleştir"),
          ...(merged === null
            ? []
            : [opens("unmerge", "Birleştirmeyi geri al")]),
          { ...opens("dispose", "Kişisel veriyi imha et"), isDanger: true },
          ...(opened?.isEmpty === true
            ? [{ ...opens("remove", "Boş dosyayı sil"), isDanger: true }]
            : []),
        ]}
        activeTabId={tab}
        onTabChange={show}
        isLoading={load.isLoading && opened === null}
        error={load.error}
        onRetry={load.reload}
        testId="client"
        tabs={withAlertNote(client?.alert_note, [
          {
            id: "summary",
            label: "Özet",
            frame: "cards",
            content:
              opened === null ? null : (
                <SummaryTab
                  key={round}
                  opened={opened}
                  onEdit={() => setDialog("edit")}
                  onVisit={setVisit}
                  onCustom={() => setDialog("custom")}
                  onConsents={() => show("consents")}
                  onChanged={changed}
                />
              ),
          },
          ...(profile.hasMeasuresTab
            ? [
                {
                  id: "measures",
                  label: "Ölçümler",
                  frame: "cards" as const,
                  content: (
                    <MeasureCards
                      key={round}
                      client={named}
                      onEnter={setDialog}
                      onChanged={changed}
                    />
                  ),
                },
              ]
            : []),
          ...sectorTabs("summary"),
          {
            id: "encounters",
            label: term("encounter.plural"),
            frame: "cards",
            content: (
              <VisitsTab
                key={round}
                client={id}
                onBook={isDeceased ? undefined : () => setDialog("book")}
                onChanged={changed}
              />
            ),
          },
          ...sectorTabs("encounters"),
          ...(profile.isModuleOn("plans")
            ? [
                {
                  id: "plans",
                  label: term("plan.plural"),
                  frame: "cards" as const,
                  content: <PlansTab client={named} onChanged={changed} />,
                },
              ]
            : []),
          ...sectorTabs(undefined),
          {
            id: "forms",
            label: profile.hasMeasuresTab ? "Formlar" : "Formlar ve ölçümler",
            frame: "cards",
            content: (
              <FormsTab
                key={round}
                client={named}
                onFill={() => setDialog("fill")}
                onEnter={setDialog}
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
                <AccountTab account={opened.accountId} client={named} />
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
        ])}
      />
      {visit !== null && (
        <VisitDrawer
          id={visit}
          onClose={() => setVisit(null)}
          onChanged={changed}
        />
      )}
      {client === null || opened === null || dialog === null ? null : dialog ===
          "edit" || dialog === "billing" ? (
        <ProgramRecordDialog
          record={subject}
          row={client}
          fields={
            isAnimal
              ? ANIMAL_FIELDS
              : dialog === "edit"
                ? CARD_FIELDS
                : BILLING_FIELDS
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
      ) : dialog === "book" ? (
        <BookingDialog
          ask={{ client: named, staff: client.primary_staff }}
          onClose={close}
          onBooked={changed}
        />
      ) : dialog === "open" ? (
        <OpenEncounterDialog client={named} onClose={close} />
      ) : dialog === "debt" ? (
        <DebtDialog
          account={opened.accountId}
          // It is owed by whoever pays for the file.
          name={
            opened.payer?.name ?? (isAnimal ? opened.contact.name : client.name)
          }
          onClose={close}
          onDone={changed}
        />
      ) : dialog === "message" ? (
        <FileMessage
          client={id}
          appointment={opened.appointments?.[0]}
          onClose={close}
        />
      ) : dialog === "fill" ? (
        <StartFormDialog client={named} onClose={close} />
      ) : dialog === "measure" || dialog === "lab" ? (
        <MeasurementDialog
          client={named}
          kind={dialog}
          onClose={close}
          onSaved={changed}
        />
      ) : dialog === "merge" ? (
        <MergeDialog
          keep={{ ...named, phone: opened.contact.phone }}
          onClose={close}
          onMerged={changed}
        />
      ) : dialog === "unmerge" ? (
        merged !== null && (
          <ConfirmDialog
            isOpen
            title="Birleştirme geri alınsın mı?"
            description={`${merged.name} dosyası yeniden açılır; kendi kayıtları, borç ve ödemeleri ona döner.`}
            confirmLabel="Birleştirmeyi geri al"
            onClose={close}
            onConfirm={() =>
              act(async () => {
                await call("party.duplicates.unmerge", {
                  keep: id,
                  merge: merged.id,
                });
                toast.success(
                  `Birleştirme geri alındı, ${merged.name} yeniden açıldı.`,
                  {
                    action: {
                      label: "Dosyayı aç",
                      onClick: () => openTab({ view: "client", id: merged.id }),
                    },
                  }
                );
                changed();
              })
            }
          />
        )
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
          description="Yanlış açılmış dosya kalkar; içinde kayıt yok."
          confirmLabel="Sil"
          onClose={close}
          onConfirm={() =>
            act(async () => {
              const gone = await call<{ version: number }>(
                `party.${subject}:remove`,
                { id, version: client.version }
              );
              navigation.replace({ view: "clients" });
              toast.success(`${client.name} silindi.`, {
                action: {
                  label: "Geri al",
                  onClick: () =>
                    void act(async () => {
                      await call(`party.${subject}:restore`, {
                        id,
                        version: gone.version,
                      });
                      openTab({ view: "client", id });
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

export { ClientPage };
