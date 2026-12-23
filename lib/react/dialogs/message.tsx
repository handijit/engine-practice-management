import { formatDay } from "@handijitcom/app-kit";
import { MessageDialog, useLoad } from "@handijitcom/app-kit/program-react";
import type { MessageAsk } from "@handijitcom/app-kit/program-react";
import { messageTextsOf } from "@handijitcom/engine-practice-management";
import type { ReactElement } from "react";

import { act, useEngine } from "../kit";
import { timeOf } from "../visit";

/** Whom a message is written to and the ready texts that fit. */
type MessageTo = {
  readonly name: string;
  readonly phone: string | null;
  readonly asks: readonly MessageAsk[];
  /** The visit that is marked reminded once WhatsApp opened or the text was copied. */
  readonly remind?: { readonly appointment: string; readonly client: string };
};
/** Whom a file's messages go to (`messaging.recipient`): the person, or who may be told. */
type Recipient = {
  readonly name: string;
  readonly phone: string | null;
  /** The card itself, a relative told of it, or an animal's owner. */
  readonly role: "owner" | "relative" | "self";
};

/** "Mesaj yaz": the program sends nothing; WhatsApp opens with the text. */
const Message = ({
  to: { name, phone, asks, remind },
  onClose,
}: {
  readonly to: MessageTo;
  readonly onClose: () => void;
}): ReactElement => {
  const { call, profile } = useEngine();
  const reminded = async (): Promise<void> => {
    if (remind !== undefined)
      await act(() => call("calendar.reminded", remind));
  };
  return (
    <MessageDialog
      texts={messageTextsOf(profile.text)}
      asks={asks}
      recipient={{ name, phone }}
      onClose={onClose}
      onOpened={reminded}
      onCopied={reminded}
    />
  );
};

/** The texts about an appointment, filled with its day, hour and staff; `first` stands first. */
const visitAsks = (
  visit: { readonly startsAt: string; readonly staffName?: string | null },
  first: "appointment" | "appointmentReminder" = "appointment"
): MessageAsk[] => {
  const values = {
    tarih: formatDay(visit.startsAt.slice(0, 10)),
    saat: timeOf(visit.startsAt),
    uzman: visit.staffName ?? "",
  };
  const kinds = ["appointment", "appointmentReminder"];
  return (first === "appointment" ? kinds : kinds.toReversed()).map((kind) => ({
    kind,
    values,
  }));
};

/** "Mesaj yaz" of a file: about its next appointment, or a word to call back. */
const FileMessage = ({
  client,
  appointment,
  onClose,
}: {
  readonly client: string;
  readonly appointment?:
    | {
        readonly id: string;
        readonly startsAt: string;
        readonly staffName?: string | null;
      }
    | undefined;
  readonly onClose: () => void;
}): ReactElement | null => {
  const { call } = useEngine();
  const recipient = useLoad(
    () => call<Recipient>("messaging.recipient", { client }),
    [client]
  ).data;
  return recipient === null ? null : (
    <Message
      to={{
        ...recipient,
        asks: [
          ...(appointment === undefined ? [] : visitAsks(appointment)),
          { kind: "call", values: {} },
        ],
        ...(appointment === undefined
          ? {}
          : { remind: { appointment: appointment.id, client } }),
      }}
      onClose={onClose}
    />
  );
};

export type { MessageTo, Recipient };
export { FileMessage, Message, visitAsks };
