import { formatDay } from "@handijitcom/app-kit";
import { ReasonDialog, useLoad } from "@handijitcom/app-kit/program-react";
import {
  APPOINTMENT_STATUSES,
  LAB_STATUSES,
} from "@handijitcom/engine-practice-management";
import { formatMoney, StatusBadge, toast } from "@handijitcom/ui";
import type { StatusTone } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { day, money, state, useRefColumn, words } from "../columns";
import type { Column } from "../columns";
import {
  LabReturnDialog,
  LabReworkDialog,
  LabWorkDialog,
} from "../dialogs/labwork";
import type { LabWork } from "../dialogs/labwork";
import { DetailDrawer, Facts } from "../drawer";
import type { DrawerAct } from "../drawer";
import { act, labelOf, useEngine, useOpen } from "../kit";
import type { Row } from "../kit";
import { ListScreen, listTab } from "../list";
import type { LabWorkTab } from "../routes";

const LAB_TONES: Readonly<Record<string, StatusTone>> = {
  sent: "info",
  rework: "warning",
  returned: "success",
  cancelled: "neutral",
};
/** How late a work still away is: the list and its window say it alike. */
const LateBadge = ({ row }: { readonly row: Row }): ReactElement => (
  <StatusBadge tone="danger">
    {`${String(row["late_days"])} gün gecikti`}
  </StatusBadge>
);
type Opened = LabWork & { readonly row: Row; readonly visit: Row | null };
type Shown = "cancel" | "edit" | "return" | "rework";

/** A work beside the list: come back, sent again, corrected or given up. */
const LabWorkDrawer = ({
  id,
  onClose,
  onChanged,
}: {
  readonly id: string;
  readonly onClose: () => void;
  readonly onChanged: () => void;
}): ReactElement => {
  const { call, print, term } = useEngine();
  const open = useOpen(onClose);
  const [shown, setShown] = useState<Shown | null>(null);
  const load = useLoad(async (): Promise<Opened> => {
    const [work, row] = await Promise.all([
      call<LabWork>("labwork.open", { order: id }),
      call<Row>("labwork.order:get", id),
    ]);
    const visit =
      work.trial === null
        ? null
        : await call<Row>("calendar.appointment:get", work.trial);
    return { ...work, row, visit };
  }, [id]);
  const work = load.data;
  const close = (): void => setShown(null);
  const changed = (): void => {
    close();
    load.reload();
    onChanged();
  };
  const shows = (
    kind: Shown,
    label: string,
    more: Partial<DrawerAct> = {}
  ): DrawerAct => ({ label, onClick: () => setShown(kind), ...more });
  const isAway = work?.status === "sent" || work?.status === "rework";
  const name = String(work?.row["client_name"] ?? "");
  /** The work is here: its fitting may be promised now. */
  const isFitting =
    work?.status === "returned" &&
    work.visit?.["appointment_status"] === "planned";
  const confirm = (): Promise<void> =>
    act(async () => {
      await call("calendar.confirm", { appointment: work?.trial });
      changed();
      toast.success("Prova randevusu onaylandı.");
    });
  return (
    <>
      <DetailDrawer<Opened>
        title={work?.workType ?? term("labOrder")}
        load={load}
        onClose={onClose}
        {...(isAway
          ? { primary: shows("return", "Döndü") }
          : isFitting
            ? { primary: { label: "Provayı onayla", onClick: confirm } }
            : {})}
        acts={
          work === null
            ? []
            : [
                {
                  label: "İş formunu yazdır",
                  isWrite: false,
                  onClick: () => print({ output: "lab-form", record: id }),
                },
                ...(isAway ? [shows("edit", "Düzenle")] : []),
                ...(work.status === "returned"
                  ? [
                      shows("rework", "Düzeltmeye gönder"),
                      shows("return", "Maliyeti düzelt"),
                    ]
                  : []),
                ...(work.status === "cancelled"
                  ? []
                  : [shows("cancel", "İptal et", { isDanger: true })]),
              ]
        }
        testId="labwork-drawer"
      >
        {(now) => (
          <>
            <span>
              {now.row["is_late"] === true ? (
                <LateBadge row={now.row} />
              ) : (
                <StatusBadge tone={LAB_TONES[now.status] ?? "neutral"}>
                  {labelOf(LAB_STATUSES, now.status)}
                </StatusBadge>
              )}
            </span>
            <Facts
              facts={[
                {
                  label: term("client"),
                  value: name,
                  onOpen: open("client", now.client),
                },
                {
                  label: "Laboratuvar",
                  value: String(now.row["laboratory_name"] ?? "–"),
                },
                now.shade === "" ? null : { label: "Renk", value: now.shade },
                now.planItem === null
                  ? null
                  : {
                      label: term("planItem"),
                      value: String(now.row["plan_item"] ?? "–"),
                    },
                { label: "Gönderim", value: formatDay(now.sentOn) },
                { label: "Beklenen dönüş", value: formatDay(now.expectedOn) },
                now.visit === null
                  ? null
                  : {
                      label: "Prova randevusu",
                      value: `${formatDay(String(now.visit["date"]))} ${String(now.visit["time"])} · ${labelOf(APPOINTMENT_STATUSES, String(now.visit["appointment_status"]))}`,
                    },
                now.returnedOn === null
                  ? null
                  : { label: "Döndü", value: formatDay(now.returnedOn) },
                now.status === "returned"
                  ? { label: "Maliyet", value: formatMoney(now.cost) }
                  : null,
              ]}
            />
          </>
        )}
      </DetailDrawer>
      {work === null || shown === null ? null : shown === "return" ? (
        <LabReturnDialog work={work} onClose={close} onDone={changed} />
      ) : shown === "rework" ? (
        <LabReworkDialog work={work} onClose={close} onDone={changed} />
      ) : shown === "edit" ? (
        <LabWorkDialog
          work={work}
          client={{ id: work.client, name }}
          onClose={close}
          onDone={changed}
        />
      ) : (
        <ReasonDialog
          title="Laboratuvar işi iptal edilsin mi?"
          description="Yazılmış maliyeti varsa laboratuvara olan borç da kalkar."
          submitLabel="İptal et"
          onClose={close}
          onSubmit={async (reason) => {
            await call("labwork.cancel", { order: id, reason });
            toast.success("Laboratuvar işi iptal edildi.");
            changed();
          }}
        />
      )}
    </>
  );
};

const TABS: readonly {
  readonly id: LabWorkTab;
  readonly label: string;
  readonly filters?: Readonly<Record<string, unknown>>;
  readonly empty?: string;
}[] = [
  {
    id: "away",
    label: "Laboratuvarda",
    filters: { status: ["sent", "rework"] },
    empty: "Laboratuvarda iş yok.",
  },
  {
    id: "late",
    label: "Geciken",
    filters: { late: true },
    empty: "Geciken iş yok.",
  },
  {
    id: "returned",
    label: "Dönen",
    filters: { status: ["returned"] },
    empty: "Dönmüş iş yok.",
  },
  { id: "all", label: "Tümü" },
];

/** Laboratuvar: what is away, what is late, what came back and what it cost. */
const LabWorkPage = ({
  tab = "away",
}: {
  readonly tab?: LabWorkTab;
}): ReactElement => {
  const { lower, term } = useEngine();
  const refColumn = useRefColumn();
  const [shown, setShown] = useState<string | null>(null);
  const [isSending, setSending] = useState(false);
  const [revision, setRevision] = useState(0);
  const again = (): void => setRevision((round) => round + 1);
  const columns: readonly Column[] = [
    { ...refColumn("client", term("client"), "client"), isAlwaysVisible: true },
    { ...words("work_type", "İş"), isAlwaysVisible: true },
    {
      ...money("cost", "Maliyet"),
      // Known when it comes back.
      render: (row) =>
        row["lab_status"] === "returned"
          ? formatMoney((row["cost"] as number | null) ?? 0)
          : "–",
    },
    state("lab_status", LAB_STATUSES, LAB_TONES),
    {
      key: "is_late",
      label: "Gecikme",
      render: (row) =>
        row["is_late"] === true ? <LateBadge row={row} /> : "–",
    },
    words("laboratory_name", "Laboratuvar"),
    day("expected_on", "Beklenen"),
    day("sent_on", "Gönderim"),
  ];
  return (
    <>
      <ListScreen
        title="Laboratuvar"
        activeId={tab}
        revision={revision}
        routeOf={(id) => ({ view: "labwork", tab: id as LabWorkTab })}
        testId="labwork"
        tabs={TABS.map((each) =>
          listTab({
            ...each,
            source: "labwork.order",
            noun: lower("labOrder"),
            placeholder: `${term("client")}, laboratuvar ya da iş`,
            add: {
              label: "Laboratuvara gönder",
              isNew: true,
              onClick: () => setSending(true),
            },
            columns,
            onOpen: ({ id }) => setShown(id),
          })
        )}
      />
      {shown !== null && (
        <LabWorkDrawer
          id={shown}
          onClose={() => setShown(null)}
          onChanged={again}
        />
      )}
      {isSending && (
        <LabWorkDialog
          onClose={() => setSending(false)}
          onDone={() => {
            setSending(false);
            again();
          }}
        />
      )}
    </>
  );
};

export { LabWorkPage };
