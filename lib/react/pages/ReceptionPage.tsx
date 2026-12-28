import { todayIso } from "@handijitcom/app-kit";
import { ReasonDialog, useLoad } from "@handijitcom/app-kit/program-react";
import { WriteButton, WriteFormDialog } from "@handijitcom/app-kit/react";
import { RECEPTION_STATUSES } from "@handijitcom/engine-practice-management";
import { formatMoney, StatusBadge, toast, UIVariant } from "@handijitcom/ui";
import type { StatusTone } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { count, day, state, text, textOf, useRefColumn } from "../columns";
import type { Column } from "../columns";
import { AdmitDialog } from "../dialogs/admit";
import { useHolders, useStaff } from "../dialogs/booking";
import { CollectFor } from "../dialogs/collect";
import { EncounterCloseDialog } from "../dialogs/encounter-close";
import { SaleDialog } from "../dialogs/sale";
import { DetailDrawer, Facts } from "../drawer";
import type { DrawerAct } from "../drawer";
import {
  act,
  labelOf,
  RecordChoice,
  RowButton,
  unfilled,
  useEngine,
  useOpen,
  useSave,
} from "../kit";
import type { Row } from "../kit";
import { ListScreen, listTab } from "../list";
import type { ReceptionTab } from "../routes";
import { useOpenEncounter } from "../visit-drawer";

const RECEPTION_TONES: Readonly<Record<string, StatusTone>> = {
  waiting: "warning",
  in_room: "info",
  done: "success",
  left: "neutral",
};
type Debt = {
  readonly account: string;
  readonly open: number;
  readonly charges: readonly {
    readonly charge: string;
    readonly amount: number;
  }[];
};
type Opened = { readonly row: Row; readonly debt: Debt | null };

const nameOf = (row: Row): string => textOf(row, "client_name") ?? "";

/** Who sees them is chosen, or changed while they wait. */
const AssignDialog = ({
  row,
  isFirst = false,
  onClose,
  onDone,
}: {
  readonly row: Row;
  /** Nobody was chosen yet: who it is opens what they came for. */
  readonly isFirst?: boolean;
  readonly onClose: () => void;
  readonly onDone: () => void | Promise<void>;
}): ReactElement => {
  const { call, term } = useEngine();
  const holders = useHolders();
  const [staff, setStaff] = useStaff(holders.staff, null, isFirst);
  const save = useSave(["staff"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={
        isFirst
          ? `Kim görecek? · ${nameOf(row)}`
          : `${term("staff")} değiştir · ${nameOf(row)}`
      }
      submitLabel={isFirst ? `${term("encounter")} aç` : "Kaydet"}
      reads={[holders.load]}
      isSubmitting={save.isSaving}
      isDirty={staff !== null}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(
          () => call("reception.assign", { visit: row.id, staff: staff?.id }),
          unfilled("staff", staff?.id ?? "", "Kimin göreceğini seçin.")
        );
        if (isDone) await onDone();
      }}
      size="compact"
      testId="assign-dialog"
    >
      <RecordChoice
        channel="staff.employee"
        filters={{ active: true }}
        label={term("staff")}
        placeholder="Ad"
        value={staff}
        onChange={setStaff}
        error={save.fieldError("staff")}
        isRequired
      />
    </WriteFormDialog>
  );
};

/** Bitti: what was done is said and written before they leave. */
const EndDialog = ({
  visit,
  onClose,
  onDone,
}: {
  readonly visit: string;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { term } = useEngine();
  return (
    <EncounterCloseDialog
      canBook={false}
      ending={{ reception: visit }}
      onClose={onClose}
      onClosed={() => {
        toast.success(`${term("encounter")} bitti.`);
        onDone();
      }}
    />
  );
};

/** Somebody who came, beside the list: seen, paid, given to another, or gone. */
const ReceptionDrawer = ({
  id,
  onClose,
  onChanged,
}: {
  readonly id: string;
  readonly onClose: () => void;
  readonly onChanged: () => void;
}): ReactElement => {
  const { call, print, term } = useEngine();
  const open = useOpen();
  const openEncounter = useOpenEncounter();
  const [shown, setShown] = useState<
    "assign" | "collect" | "end" | "left" | "see" | null
  >(null);
  const load = useLoad(async (): Promise<Opened> => {
    const [row, debt] = await Promise.all([
      call<Row>("reception.visit:get", id),
      call<Debt | null>("billing.reception.debt", { visit: id }),
    ]);
    return { row, debt };
  }, [id]);
  const { row = null, debt = null } = load.data ?? {};
  const status = row?.["reception_status"];
  const isHere = status === "waiting" || status === "in_room";
  const close = (): void => setShown(null);
  const changed = (): void => {
    close();
    load.reload();
    onChanged();
  };
  const run = (channel: string): Promise<void> =>
    act(async () => {
      await call(channel, { visit: id });
      changed();
    });
  const collect: DrawerAct = {
    label: "Tahsil et",
    onClick: () => setShown("collect"),
  };
  const see: DrawerAct = {
    label: `${term("encounter")} aç`,
    onClick: () =>
      row !== null && textOf(row, "staff") === null
        ? setShown("see")
        : act(() => openEncounter({ reception: id })),
  };
  const primary = isHere ? see : debt === null ? undefined : collect;
  return (
    <>
      <DetailDrawer<Opened>
        title={row === null ? term("receptionVisit") : nameOf(row)}
        load={load}
        onClose={onClose}
        {...(primary === undefined ? {} : { primary })}
        acts={[
          ...(isHere && debt !== null ? [collect] : []),
          {
            label: "Sıra fişini yazdır",
            isWrite: false,
            onClick: () => print({ output: "queue-slip", record: id }),
          },
          ...(typeof row?.["client_share"] === "number"
            ? [
                {
                  label: "Ücretli fişi yazdır",
                  isWrite: false,
                  onClick: () =>
                    print({
                      output: "queue-slip",
                      record: id,
                      params: { withCharges: true },
                    }),
                },
              ]
            : []),
          ...(status === "waiting"
            ? [{ label: "İçeri al", onClick: () => run("reception.call") }]
            : []),
          ...(isHere
            ? [
                {
                  label: `${term("staff")} değiştir`,
                  onClick: () => setShown("assign"),
                },
                { label: "Bitti", onClick: () => setShown("end") },
                {
                  label: "Görülmeden ayrıldı",
                  isDanger: true,
                  onClick: () => setShown("left"),
                },
              ]
            : []),
        ]}
        testId="reception-drawer"
      >
        {({ row: now, debt: owed }) => (
          <>
            <span>
              <StatusBadge
                tone={
                  RECEPTION_TONES[now["reception_status"] as string] ??
                  "neutral"
                }
              >
                {labelOf(RECEPTION_STATUSES, now["reception_status"])}
              </StatusBadge>
            </span>
            <Facts
              facts={[
                { label: "Sıra no", value: String(now["queue_no"]) },
                { label: "Geliş", value: textOf(now, "arrived_time") ?? "–" },
                {
                  label: term("client"),
                  value: nameOf(now),
                  onOpen: open("client", textOf(now, "client")),
                },
                {
                  label: term("staff"),
                  value: textOf(now, "staff_name") ?? "–",
                },
                {
                  label: term("service.plural"),
                  value: textOf(now, "services") ?? "–",
                  isWide: true,
                },
                textOf(now, "institution_name") === null
                  ? null
                  : {
                      label: term("institution"),
                      value: textOf(now, "institution_name"),
                    },
                typeof now["client_share"] === "number"
                  ? {
                      label: "Ödeyeceği",
                      value:
                        owed === null
                          ? `${formatMoney(now["client_share"])} (ödendi)`
                          : formatMoney(owed.open),
                    }
                  : null,
              ]}
            />
          </>
        )}
      </DetailDrawer>
      {row === null || shown === null ? null : shown === "assign" ? (
        <AssignDialog row={row} onClose={close} onDone={changed} />
      ) : shown === "see" ? (
        <AssignDialog
          row={row}
          isFirst
          onClose={close}
          onDone={() => openEncounter({ reception: id })}
        />
      ) : shown === "end" ? (
        <EndDialog visit={id} onClose={close} onDone={changed} />
      ) : shown === "collect" ? (
        debt !== null && (
          <CollectFor
            account={debt.account}
            name={nameOf(row)}
            suggested={debt.open}
            charges={debt.charges}
            onClose={close}
            onCollected={changed}
          />
        )
      ) : (
        <ReasonDialog
          title="Görülmeden mi ayrıldı?"
          description="Kabulde yazılan ücret geri alınır."
          submitLabel="Ayrıldı"
          onClose={close}
          onSubmit={async (reason) => {
            await call("reception.left", { visit: id, reason });
            toast.success("Ayrıldı olarak yazıldı.");
            changed();
          }}
        />
      )}
    </>
  );
};

/** Kabul: who waits, who is inside and who is done today; the days before in the last tab. */
const ReceptionPage = ({
  tab = "waiting",
}: {
  readonly tab?: ReceptionTab;
}): ReactElement => {
  const { call, lower, profile, term } = useEngine();
  const refColumn = useRefColumn();
  const [shown, setShown] = useState<string | null>(null);
  const [ending, setEnding] = useState<string | null>(null);
  const [isAdmitting, setAdmitting] = useState(false);
  const [isSelling, setSelling] = useState(false);
  const [revision, setRevision] = useState(0);
  const again = (): void => setRevision((round) => round + 1);
  const today = { from: todayIso(), to: todayIso() };
  const columns: readonly Column[] = [
    { ...count("queue_no", "Sıra no"), isAlwaysVisible: true },
    text("arrived_time", "Geliş"),
    {
      ...refColumn("client", term("client"), "client"),
      isAlwaysVisible: true,
    },
    refColumn("staff", term("staff"), "employee"),
    text("services", term("service.plural")),
    text("institution_name", term("institution")),
    {
      key: "client_share",
      label: "Ödeyeceği",
      isMoney: true,
      render: (row) =>
        typeof row["client_share"] === "number"
          ? formatMoney(row["client_share"])
          : "–",
    },
    state("reception_status", RECEPTION_STATUSES, RECEPTION_TONES),
  ];
  const step = (
    label: string,
    onPress: (visit: string) => void | Promise<void>
  ): Column => ({
    key: "actions",
    srLabel: "İşlemler",
    isAlwaysVisible: true,
    render: (row) => (
      <RowButton label={label} onClick={() => onPress(row.id)} />
    ),
  });
  const list = (
    id: ReceptionTab,
    label: string,
    filters: Readonly<Record<string, unknown>>,
    empty: string,
    shows: readonly Column[] = columns
  ) =>
    listTab({
      id,
      label,
      filters,
      empty,
      source: "reception.visit",
      noun: lower("receptionVisit"),
      placeholder: `${term("client")} adı`,
      add: {
        label: `${term("client")} kabul et`,
        isNew: true,
        onClick: () => setAdmitting(true),
      },
      columns: shows,
      onOpen: ({ id: row }) => setShown(row),
    });
  return (
    <>
      <ListScreen
        title={term("page.reception")}
        activeId={tab}
        revision={revision}
        routeOf={(id) => ({ view: "reception", tab: id as ReceptionTab })}
        testId="reception"
        {...(profile.isModuleOn("stock")
          ? {
              actions: (
                <WriteButton
                  type="button"
                  variant={UIVariant.SECONDARY}
                  onClick={() => setSelling(true)}
                >
                  {`${term("product")} sat`}
                </WriteButton>
              ),
            }
          : {})}
        tabs={[
          list(
            "waiting",
            "Bekleyen",
            { date: today, status: ["waiting"] },
            "Bekleyen yok.",
            [
              ...columns,
              step("İçeri al", (visit) =>
                act(async () => {
                  await call("reception.call", { visit });
                  toast.success("İçeri alındı; “İçeride” sekmesinde.");
                  again();
                })
              ),
            ]
          ),
          list(
            "inside",
            "İçeride",
            { date: today, status: ["in_room"] },
            "İçeride kimse yok.",
            [...columns, step("Bitti", setEnding)]
          ),
          list(
            "done",
            "Bugün biten",
            { date: today, status: ["done", "left"] },
            "Bugün biten yok."
          ),
          list("all", "Tümü", {}, "Henüz kabul yok.", [
            day("day", "Gün"),
            ...columns,
          ]),
        ]}
      />
      {shown !== null && (
        <ReceptionDrawer
          id={shown}
          onClose={() => setShown(null)}
          onChanged={again}
        />
      )}
      {ending !== null && (
        <EndDialog
          visit={ending}
          onClose={() => setEnding(null)}
          onDone={() => {
            setEnding(null);
            again();
          }}
        />
      )}
      {isSelling && (
        <SaleDialog
          onClose={() => setSelling(false)}
          onDone={() => {
            setSelling(false);
            again();
          }}
        />
      )}
      {isAdmitting && (
        <AdmitDialog
          onClose={() => setAdmitting(false)}
          onDone={() => {
            setAdmitting(false);
            again();
          }}
        />
      )}
    </>
  );
};

export { ReceptionPage };
