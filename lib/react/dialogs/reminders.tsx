import { formatDay } from "@handijitcom/app-kit";
import { PhoneWithMessage, useLoad } from "@handijitcom/app-kit/program-react";
import { DataTable, Drawer, StatusBadge } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { closed } from "../cells";
import { useEngine } from "../kit";
import { timeOf } from "../visit";
import { Message, visitAsks } from "./message";
import type { MessageTo, Recipient } from "./message";

/** One who comes on those days (`calendar.reminders.list`). */
type Coming = {
  readonly appointment: string;
  readonly client: string;
  readonly who: string;
  readonly startsAt: string;
  readonly staffName: string | null;
  readonly remindedAt: string | null;
  readonly recipient: Recipient;
};

/** "28 Aralık Pazartesi". */
const dayOf = (startsAt: string): string =>
  new Date(`${startsAt.slice(0, 10)}T00:00:00Z`).toLocaleDateString("tr-TR", {
    day: "numeric",
    month: "long",
    weekday: "long",
    timeZone: "UTC",
  });

/** Hatırlatılacaklar: the appointments up to the next open day, each with its ready text. */
const RemindersDrawer = ({
  onClose,
}: {
  readonly onClose: () => void;
}): ReactElement => {
  const { call, term } = useEngine();
  const [message, setMessage] = useState<MessageTo | null>(null);
  const list = useLoad(
    () =>
      call<{ from: string; to: string; rows: readonly Coming[] }>(
        "calendar.reminders.list",
        {}
      ),
    []
  );
  const isOneDay = list.data === null || list.data.from === list.data.to;
  return (
    <>
      <Drawer
        isOpen
        onClose={onClose}
        size="lg"
        title={
          list.data === null
            ? "Hatırlatılacaklar"
            : `Hatırlatılacaklar · ${isOneDay ? "" : `${formatDay(list.data.from)} – `}${formatDay(list.data.to)}`
        }
        testId="reminders"
      >
        <DataTable<Coming>
          label="Hatırlatılacaklar"
          rows={[...(list.data?.rows ?? [])]}
          getRowKey={(row) => `${row.appointment}:${row.client}`}
          isLoading={list.isLoading && list.data === null}
          error={list.error}
          emptyMessage={
            isOneDay
              ? "Yarın için randevu yok."
              : "Bir sonraki açık güne kadar randevu yok."
          }
          columns={closed("page", [
            ...(isOneDay
              ? []
              : [
                  {
                    key: "day",
                    label: "Gün",
                    isAlwaysVisible: true,
                    render: (row: Coming) => dayOf(row.startsAt),
                  },
                ]),
            {
              key: "time",
              label: "Saat",
              isAlwaysVisible: true,
              render: (row) => timeOf(row.startsAt),
            },
            {
              key: "who",
              label: term("client"),
              isAlwaysVisible: true,
              render: (row) => row.who,
            },
            {
              key: "state",
              label: "Durum",
              render: (row) =>
                row.remindedAt === null ? (
                  <StatusBadge tone="warning">Hatırlatılmadı</StatusBadge>
                ) : (
                  <StatusBadge tone="success">Hatırlatıldı</StatusBadge>
                ),
            },
            {
              key: "phone",
              label: "Telefon",
              isAlwaysVisible: true,
              render: (row) =>
                row.recipient.phone === null ? (
                  "–"
                ) : (
                  <PhoneWithMessage
                    phone={row.recipient.phone}
                    onWrite={() =>
                      setMessage({
                        ...row.recipient,
                        asks: visitAsks(row, "appointmentReminder"),
                        remind: {
                          appointment: row.appointment,
                          client: row.client,
                        },
                      })
                    }
                  />
                ),
            },
          ])}
        />
      </Drawer>
      {message !== null && (
        <Message
          to={message}
          onClose={() => {
            setMessage(null);
            list.reload();
          }}
        />
      )}
    </>
  );
};

export { RemindersDrawer };
