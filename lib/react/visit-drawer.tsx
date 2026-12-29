import { useLoad } from "@handijitcom/app-kit/program-react";
import { useNavigation, WriteButton } from "@handijitcom/app-kit/react";
import {
  APPOINTMENT_KINDS,
  RESOURCE_KINDS,
} from "@handijitcom/engine-practice-management";
import {
  Alert,
  ConfirmDialog,
  DataTable,
  StatusBadge,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { StatusTone } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { closed } from "./cells";
import { BookingDialog } from "./dialogs/booking";
import type { BookingAsk } from "./dialogs/booking";
import { EncounterCloseDialog } from "./dialogs/encounter-close";
import { LeaveDialog } from "./dialogs/leave";
import { Message, visitAsks } from "./dialogs/message";
import type { MessageTo, Recipient } from "./dialogs/message";
import { AbsenceDialog } from "./dialogs/absence";
import { VisitCancelDialog } from "./dialogs/visit-cancel";
import { DetailDrawer, Facts } from "./drawer";
import type { DrawerAct } from "./drawer";
import { act, labelOf, useEngine, useOpen } from "./kit";
import type { Route } from "./routes";
import { isWaiting, spanText, visitBadge } from "./visit";
import type { Visit } from "./visit";

/** How somebody of a group stands on the day. */
const MARKS: Readonly<
  Record<string, { readonly label: string; readonly tone: StatusTone }>
> = {
  present: { label: "Geldi", tone: "info" },
  absent: { label: "Gelmedi", tone: "danger" },
  excused: { label: "Mazeretli", tone: "neutral" },
};

/**
 * Opens the encounter of an appointment, or the one already open. `onLeave` closes the window it was
 * asked in: the page stays in its tab, and whoever comes back finds no window that has done its work.
 */
const useOpenEncounter = (
  onLeave?: () => void
): ((what: Readonly<Record<string, unknown>>) => Promise<void>) => {
  const { call, profile } = useEngine();
  const navigation = useNavigation<Route>();
  return async (what) => {
    const { ids } = await call<{ ids: readonly string[] }>("encounters.open", {
      kind: profile.lists.encounterKinds[0],
      ...what,
    });
    const [id] = ids;
    if (id === undefined) return;
    onLeave?.();
    navigation.navigate({ view: "encounter", id });
  };
};

type VisitPaper = { readonly label: string; readonly output: string };

type Shown =
  | { readonly kind: "book"; readonly ask: BookingAsk }
  | { readonly kind: "absence"; readonly client: string | null }
  | { readonly kind: "cancel" | "remove" }
  | { readonly kind: "end" }
  | { readonly kind: "leave" }
  | { readonly kind: "message"; readonly to: MessageTo };

/** An appointment beside the calendar: its next step without leaving the day. */
const VisitDrawer = ({
  id,
  papers = [],
  onClose,
  onChanged,
}: {
  readonly id: string;
  /** What the sector prints of it (a cage's label): the button's words and the output's code. */
  readonly papers?: readonly VisitPaper[];
  readonly onClose: () => void;
  readonly onChanged: () => void;
}): ReactElement => {
  const { call, lower, print, profile, term } = useEngine();
  const open = useOpen();
  const openEncounter = useOpenEncounter(onClose);
  const [shown, setShown] = useState<Shown | null>(null);
  const load = useLoad(
    () => call<Visit>("calendar.open", { appointment: id }),
    [id]
  );
  const visit = load.data;
  const changed = (): void => {
    load.reload();
    onChanged();
  };
  const run = (channel: string, more: object = {}): Promise<void> =>
    act(async () => {
      await call(channel, { appointment: id, ...more });
      changed();
    });
  /** Marks who did not come; a program with a list of reasons asks why. */
  const missed = (client: string | null): void | Promise<void> =>
    profile.lists.absenceReasons.length > 0
      ? setShown({ kind: "absence", client })
      : run("calendar.noShow", client === null ? {} : { client });
  const encounter = (): Promise<void> =>
    act(() => openEncounter({ appointment: id }));
  const close = (): void => setShown(null);
  const placeName = (kind: string): string => {
    const known = RESOURCE_KINDS.find(({ value }) => value === kind);
    return known === undefined ? term("staff") : profile.text(known.label);
  };
  const write = async ({ client, startsAt, holds }: Visit): Promise<void> => {
    if (client === null) return;
    const recipient = await call<Recipient>("messaging.recipient", { client });
    setShown({
      kind: "message",
      to: {
        ...recipient,
        asks: visitAsks({
          startsAt,
          staffName: holds.find((held) => held.staff !== null)?.name ?? null,
        }),
        remind: { appointment: id, client },
      },
    });
  };
  const again = ({
    client,
    group,
    who,
    service,
    serviceName,
    planItem,
    holds,
    kind,
  }: Visit): BookingAsk => ({
    ...(group === null
      ? { client: { id: client ?? "", name: who } }
      : { group: { id: group, name: who } }),
    service: { id: service, name: serviceName },
    staff: holds.find((held) => held.staff !== null)?.staff ?? null,
    ...(planItem === null ? {} : { planItem }),
    ...(kind === "overnight" ? { kind } : {}),
  });
  const isStay = visit?.kind === "overnight";
  const primaryOf = (now: Visit): DrawerAct =>
    now.status === "cancelled" || now.status === "no_show"
      ? {
          label: "Yeniden randevu ver",
          onClick: () => setShown({ kind: "book", ask: again(now) }),
        }
      : isStay && isWaiting(now.status)
        ? { label: "Geldi", onClick: () => run("calendar.arrive") }
        : isStay && now.status === "arrived"
          ? { label: "Çıkış yap", onClick: () => setShown({ kind: "leave" }) }
          : { label: `${term("encounter")} aç`, onClick: encounter };
  const actsOf = (now: Visit): readonly DrawerAct[] => [
    ...(isStay && now.status === "arrived"
      ? [{ label: `${term("encounter")} aç`, onClick: encounter }]
      : []),
    // Opening the encounter writes that they came; this is for whoever sits and waits first.
    ...(now.group === null && !isStay && isWaiting(now.status)
      ? [{ label: "Geldi, bekliyor", onClick: () => run("calendar.arrive") }]
      : []),
    ...(now.status === "planned"
      ? [{ label: "Onayla", onClick: () => run("calendar.confirm") }]
      : []),
    ...(isWaiting(now.status)
      ? [
          {
            label: "Taşı ya da değiştir",
            onClick: () => setShown({ kind: "book", ask: { visit: now } }),
          },
        ]
      : []),
    ...(now.client === null
      ? []
      : [
          {
            label: "Mesaj yaz",
            isWrite: false,
            onClick: () => act(() => write(now)),
          },
        ]),
    {
      label: "Randevuyu yazdır",
      isWrite: false,
      onClick: () => print({ output: "appointment-card", record: id }),
    },
    ...papers.map(({ label, output }) => ({
      label,
      isWrite: false,
      onClick: () => print({ output, record: id }),
    })),
    ...(now.status === "cancelled"
      ? [{ label: "İptali geri al", onClick: () => run("calendar.restore") }]
      : []),
    ...(now.group === null && isWaiting(now.status) && now.isStarted
      ? [{ label: "Gelmedi", onClick: () => missed(null) }]
      : []),
    ...(now.group === null &&
    (now.status === "arrived" ||
      now.status === "no_show" ||
      (isStay && now.status === "done"))
      ? [
          {
            label:
              now.status === "arrived"
                ? "“Geldi” işaretini kaldır"
                : now.status === "done"
                  ? "Çıkışı geri al"
                  : "“Gelmedi” işaretini kaldır",
            onClick: () => run("calendar.reopen"),
          },
        ]
      : []),
    ...(now.status === "arrived" && !isStay
      ? [{ label: "Bitti", onClick: () => setShown({ kind: "end" }) }]
      : []),
    ...(isWaiting(now.status)
      ? [
          {
            label: "İptal et",
            isDanger: true,
            onClick: () => setShown({ kind: "cancel" }),
          },
        ]
      : []),
    ...(now.group === null &&
    (isWaiting(now.status) ||
      now.status === "cancelled" ||
      now.status === "no_show")
      ? [
          {
            label: "Yanlış girildi, sil",
            isDanger: true,
            onClick: () => setShown({ kind: "remove" }),
          },
        ]
      : []),
  ];
  const badge = visit === null ? null : visitBadge(visit.status);
  return (
    <>
      <DetailDrawer<Visit>
        title={visit?.who ?? term("appointment")}
        load={load}
        onClose={onClose}
        {...(visit === null ? {} : { primary: primaryOf(visit) })}
        acts={visit === null ? [] : actsOf(visit)}
        testId="visit-drawer"
      >
        {(now) => (
          <>
            {badge !== null && (
              <span>
                <StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>
              </span>
            )}
            {now.overrideReason !== "" && (
              <Alert tone="warning">
                {`Çakışmaya rağmen verildi: ${now.overrideReason}`}
              </Alert>
            )}
            <Facts
              facts={[
                {
                  label: now.group === null ? term("client") : term("group"),
                  value: now.who,
                  onOpen: open("client", now.client),
                },
                { label: "Zaman", value: spanText(now.startsAt, now.endsAt) },
                { label: term("service"), value: now.serviceName },
                ...now.holds.map(({ kind, name }) => ({
                  label: placeName(kind),
                  value: name,
                })),
                // A stay's place is its cage, said above.
                now.kind === "home_visit"
                  ? {
                      label: "Yer",
                      value: [labelOf(APPOINTMENT_KINDS, now.kind), now.address]
                        .filter(Boolean)
                        .join(" · "),
                    }
                  : null,
                now.cancelReason === ""
                  ? null
                  : {
                      label:
                        now.cancelClass === "late"
                          ? "Geç iptal"
                          : "İptal nedeni",
                      value: now.cancelReason,
                      isWide: true,
                    },
                now.absences["who"] === undefined
                  ? null
                  : { label: "Gelmeme nedeni", value: now.absences["who"] },
                now.note === ""
                  ? null
                  : { label: "Not", value: now.note, isWide: true },
              ]}
            />
            {now.group !== null && (
              <DataTable<Visit["members"][number]>
                label="Katılanlar"
                rows={[...now.members]}
                getRowKey={(row) => row.client}
                columns={closed("log", [
                  {
                    key: "name",
                    label: "Ad",
                    isAlwaysVisible: true,
                    render: (row) => row.name,
                  },
                  {
                    key: "mark",
                    label: "Durum",
                    render: (row) => {
                      const mark = MARKS[row.mark];
                      return mark === undefined ? (
                        "–"
                      ) : (
                        <>
                          <StatusBadge tone={mark.tone}>
                            {mark.label}
                          </StatusBadge>
                          {now.absences[row.client] !== undefined &&
                            ` ${String(now.absences[row.client])}`}
                        </>
                      );
                    },
                  },
                  {
                    key: "actions",
                    srLabel: "İşlemler",
                    isAlwaysVisible: true,
                    render: (row) =>
                      now.status === "cancelled" ||
                      (row.mark === "present" && !now.isStarted) ? null : (
                        <WriteButton
                          type="button"
                          variant={UIVariant.GHOST}
                          size={UISize.XSMALL}
                          reads={[load]}
                          onClick={() =>
                            row.mark === "present"
                              ? missed(row.client)
                              : run("calendar.arrive", { client: row.client })
                          }
                        >
                          {row.mark === "present" ? "Gelmedi" : "Geldi"}
                        </WriteButton>
                      ),
                  },
                ])}
              />
            )}
          </>
        )}
      </DetailDrawer>
      {shown?.kind === "book" && (
        <BookingDialog
          ask={shown.ask}
          onClose={close}
          onBooked={() => {
            close();
            changed();
          }}
        />
      )}
      {shown?.kind === "absence" && (
        <AbsenceDialog
          appointment={id}
          client={shown.client}
          onClose={close}
          onDone={() => {
            close();
            changed();
          }}
        />
      )}
      {shown?.kind === "cancel" && visit !== null && (
        <VisitCancelDialog
          visit={visit}
          onClose={close}
          onDone={changed}
          onBook={(ask) => setShown({ kind: "book", ask })}
        />
      )}
      {shown?.kind === "remove" && (
        <ConfirmDialog
          isOpen
          onClose={close}
          title="Randevu silinsin mi?"
          description="Hiç verilmemiş gibi listelerden çıkar; geç iptal ya da gelmedi diye yazılmaz."
          confirmLabel="Sil"
          onConfirm={() =>
            act(async () => {
              await call("calendar.remove", { appointment: id });
              toast.success("Randevu silindi.");
              onChanged();
              onClose();
            })
          }
        />
      )}
      {shown?.kind === "end" &&
        visit !== null &&
        (visit.group === null ? (
          <EncounterCloseDialog
            ending={{ appointment: id }}
            onClose={close}
            onClosed={(isBooking) => {
              toast.success(`${term("encounter")} bitti.`);
              changed();
              setShown(isBooking ? { kind: "book", ask: again(visit) } : null);
            }}
          />
        ) : (
          <ConfirmDialog
            isOpen
            onClose={close}
            title="Ücret yazılmadan bitsin mi?"
            description={`Grupta ücret, her katılanın ${lower("encounter")} kaydı bitirilince yazılır. Buradan bitirirseniz kimseye ücret yazılmaz.`}
            confirmLabel="Ücretsiz bitir"
            onConfirm={async () => {
              close();
              await run("calendar.finish");
            }}
          />
        ))}
      {shown?.kind === "leave" && visit !== null && (
        <LeaveDialog visit={visit} onClose={close} onDone={changed} />
      )}
      {shown?.kind === "message" && <Message to={shown.to} onClose={close} />}
    </>
  );
};

export type { VisitPaper };
export { useOpenEncounter, VisitDrawer };
