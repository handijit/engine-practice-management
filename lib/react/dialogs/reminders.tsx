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

/** One who comes that day (`calendar.reminders.list`). */
type Coming = {
  readonly appointment: string;
  readonly client: string;
  readonly who: string;
  readonly startsAt: string;
  readonly staffName: string | null;
  readonly remindedAt: string | null;
  readonly recipient: Recipient;
};

/** Hatırlatılacaklar: tomorrow's appointments, each with its ready text. */
const RemindersDrawer = ({
  onClose,
}: {
  readonly onClose: () => void;
}): ReactElement => {
  const { call, term } = useEngine();
  const [message, setMessage] = useState<MessageTo | null>(null);
  const list = useLoad(
    () =>
      call<{ date: string; rows: readonly Coming[] }>(
        "calendar.reminders.list",
        {}
      ),
    []
  );
  return (
    <>
      <Drawer
        isOpen
        onClose={onClose}
        size="lg"
        title={
          list.data === null
            ? "Hatırlatılacaklar"
            : `Hatırlatılacaklar · ${formatDay(list.data.date)}`
        }
        testId="reminders"
      >
        <DataTable<Coming>
          label="Hatırlatılacaklar"
          rows={[...(list.data?.rows ?? [])]}
          getRowKey={(row) => `${row.appointment}:${row.client}`}
          isLoading={list.isLoading && list.data === null}
          error={list.error}
          emptyMessage="Yarın için randevu yok."
          columns={closed("page", [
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
