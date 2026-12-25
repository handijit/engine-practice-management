import { clientNameSql } from "@handijitcom/engine-practice-management";
import { addDays } from "@handijitcom/date";
import { createStore } from "@handijitcom/data/sqlite";
import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { practiceError } from "@handijitcom/engine-practice-management";
import { z } from "zod";

import { nextOpenDay } from "../company-calendar";
import { id, nothing } from "../input";
import { recipientOf } from "../recipient";
import { PRACTICE_TABLE } from "../schema";
import type { PracticeWorld } from "../world";

/** An appointment to be reminded of, one row for each file that comes to it. */
type Coming = {
  readonly appointment: string;
  readonly client: string;
  readonly who: string;
  readonly startsAt: string;
  readonly staffName: string | null;
  readonly reminded: string;
};

/**
 * `messaging`: whom a ready text goes to, and who is still to be reminded: from tomorrow to the
 * next day the practice is open, so that nobody after a closed weekend is left out. The
 * program sends nothing: the user opens WhatsApp with the text and says it was sent.
 */
const messagingModule = (world: PracticeWorld): OperationTable => {
  const { clock, data, operations, services } = world;
  const appointments = createStore(data, PRACTICE_TABLE.appointment);
  const remindedOf = (json: string): Readonly<Record<string, string>> =>
    JSON.parse(json) as Record<string, string>;

  return operationTable(operations, "messaging", {
    "messaging.recipient": operation({
      input: z.object({ client: id }),
      run: ({ client }) => recipientOf(world, client),
    }),
    "calendar.reminders.list": operation({
      input: nothing,
      run: () => {
        const from = addDays(clock.today(), 1);
        const to = nextOpenDay(services.scheduling, clock.today());
        const rows = (
          data.db
            .prepare(
              `SELECT t.id AS appointment, c.id AS client, ${clientNameSql("c")} AS who,
                 x.starts_at AS startsAt, t.reminded_json AS reminded,
                 (SELECT e.name FROM scheduling_allocation h
                   JOIN scheduling_resource r ON r.id = h.resource_id
                   JOIN employee_staff e ON e.id = r.subject_id
                   WHERE h.owner_type = t.source_type AND h.owner_id = t.source_id LIMIT 1) AS staffName
               FROM (SELECT id, starts_at FROM scheduling_appointment
                   WHERE starts_at >= @from AND starts_at < @to AND status = 'booked'
                 UNION ALL SELECT id, starts_at FROM scheduling_session
                   WHERE starts_at >= @from AND starts_at < @to AND status = 'planned') x
               JOIN practice_appointment t ON t.source_id = x.id AND t.deleted_at IS NULL
               JOIN practice_client c ON c.deleted_at IS NULL AND (c.id = t.client_id OR c.id IN (
                 SELECT m.client_id FROM practice_client_group_member m
                 WHERE m.group_id = t.group_id AND m.deleted_at IS NULL AND m.left_on IS NULL))
               ORDER BY x.starts_at, c.display_name_sort, c.id`
            )
            .all({ from, to: addDays(to, 1) } as never) as Coming[]
        ).map(({ reminded, ...row }) => ({
          ...row,
          remindedAt: remindedOf(reminded)[row.client] ?? null,
          recipient: recipientOf(world, row.client),
        }));
        return { from, to, rows };
      },
    }),
    "calendar.reminded": operation({
      input: z.object({
        appointment: id,
        client: id,
        /** False takes the mark back. */
        isReminded: z.boolean().default(true),
      }),
      undo: "Hatırlatıldı işaretlendi",
      run: ({ appointment, client, isReminded }) => {
        const row = appointments.get(appointment);
        if (row === undefined)
          throw practiceError("NOT_FOUND", "Randevu bulunamadı.");
        const others = Object.fromEntries(
          Object.entries(remindedOf(row["reminded_json"] as string)).filter(
            ([told]) => told !== client
          )
        );
        appointments.update(appointment, row["version"] as number, {
          reminded_json: isReminded
            ? { ...others, [client]: clock.now() }
            : others,
        });
        return { id: appointment };
      },
    }),
  });
};

export { messagingModule };
