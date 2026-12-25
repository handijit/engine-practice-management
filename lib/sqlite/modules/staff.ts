import { createStore } from "@handijitcom/data/sqlite";
import type { Staff } from "@handijitcom/domain-employee";
import { skillRecord, staffRecord } from "@handijitcom/domain-employee/sqlite";
import type { StaffHours } from "@handijitcom/domain-scheduling/sqlite";
import {
  EMPLOYEE,
  practiceError,
  SKILL,
} from "@handijitcom/engine-practice-management";
import type { RecordService } from "@handijitcom/engine-kit";
import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import { handoverReason } from "../handover";
import type { StaffWork } from "../hooks";
import { day, id } from "../input";
import { PRACTICE_TABLE, PRACTICE_TABLES } from "../schema";
import type { PracticeWorld } from "../world";

type HoursRow = {
  readonly day: string;
  readonly start: string;
  readonly end: string;
};

/** The engine's columns that name a person of the staff: they leave, they are not removed. */
const MENTIONS = PRACTICE_TABLES.flatMap(({ columns, name }) =>
  Object.entries(columns).flatMap(([column, { references }]) =>
    references === "employee_staff"
      ? [`SELECT 1 FROM ${name} WHERE ${column} = ? AND deleted_at IS NULL`]
      : []
  )
);

/** A person's card, and their column in the calendar with its hours. */
const employeeRecord = ({
  data,
  services: { employee, party, plan },
}: PracticeWorld): RecordService => {
  const record = staffRecord(data, employee, {
    contacts: party.contacts,
    planning: plan,
    extra: {
      read: (card) => ({
        hours: plan.hours(card.id).map(({ weekday, start, end }) => ({
          day: String(weekday),
          start,
          end,
        })),
      }),
      save: (staffId, { values, card }) => {
        const { name } = employee.staff.get(staffId) as Staff;
        // Everyone who works here has a column in the calendar, under their name now.
        if (card === null || card.name !== name)
          plan.save({ personId: staffId, name });
        if (values["hours"] !== undefined)
          plan.saveHours(
            staffId,
            (values["hours"] as readonly HoursRow[]).map((row): StaffHours => ({
              weekday: Number(row.day),
              start: row.start,
              end: row.end,
            }))
          );
      },
    },
  });
  return {
    ...record,
    remove: (item, previous) => {
      if (
        MENTIONS.some(
          (sql) => data.db.prepare(sql).get(previous.id) !== undefined
        )
      )
        throw practiceError(
          "BLOCKED",
          "Dosyalarda adı geçen kişi silinmez; “İşten ayrıldı” deyin."
        );
      plan.save({
        personId: previous.id,
        name: previous["name"] as string,
        status: "broken",
      });
      record.remove(item);
    },
    restore: (item) => {
      const row = (record.restore as NonNullable<RecordService["restore"]>)(
        item
      );
      plan.save({
        personId: row.id,
        name: row["name"] as string,
        status: "in_service",
      });
      return row;
    },
  };
};

/** `staff`: who works here, their hours, and what stays when they leave. */
const staffModule = (world: PracticeWorld): OperationTable => {
  const { bridge, clock, data, hooks, operations, services } = world;
  const { employee, plan } = services;
  const files = createStore(data, PRACTICE_TABLE.client);

  const need = (staffId: string): Staff => {
    const card = employee.staff.get(staffId as never);
    if (card === null) throw practiceError("NOT_FOUND", "Uzman bulunamadı.");
    return card;
  };
  const filesOf = (staffId: string) =>
    files.list({
      where: "primary_staff_id = ?",
      params: [staffId],
      orderBy: "display_name_sort, id",
    });
  const workOf = (staffId: string, leftOn: string): StaffWork[] => [
    {
      key: "clients",
      label: world.program.term("client.plural"),
      count: filesOf(staffId).length,
    },
    ...hooks.staffWork.flatMap((source) => source.preview(staffId, leftOn)),
  ];

  return {
    ...bridge(EMPLOYEE, employeeRecord(world)),
    ...bridge(SKILL, skillRecord(employee, { all: true }) as RecordService),
    ...operationTable(operations, "staff", {
      "staff.handover.preview": operation({
        input: z.object({ staff: id, leftOn: day }),
        run: ({ staff, leftOn }) => {
          need(staff);
          return {
            work: workOf(staff, leftOn),
            clients: filesOf(staff).map((file) => ({
              id: file["id"],
              name: file["display_name"],
              file_no: file["file_no"],
            })),
          };
        },
      }),
      "staff.handover.run": operation({
        input: z.object({
          staff: id,
          leftOn: day,
          /** Who takes over: one, or several who share the files in turn. */
          targets: z.array(id).max(50),
          /** A file given to one of them by hand; the others are shared out. */
          assignments: z.record(z.string(), id).default({}),
        }),
        undo: "Uzman ayrıldı",
        run: ({ staff, leftOn, targets, assignments }) => {
          const card = need(staff);
          if (card.status !== "active")
            throw practiceError("WRONG_STATUS", "Bu uzman zaten ayrılmış.");
          for (const target of targets)
            if (target === staff || need(target).status !== "active")
              throw practiceError(
                "INVALID",
                "Çalışan başka bir uzman seçin.",
                "targets"
              );
          const given = filesOf(staff);
          const isEmpty = workOf(staff, leftOn).every(
            ({ count }) => count === 0
          );
          if (targets.length === 0 && !isEmpty)
            throw practiceError(
              "INVALID",
              "İşlerini kime devredeceğinizi seçin.",
              "targets"
            );
          const shares = new Map(targets.map((target) => [target, 0]));
          const take = (target: string): string => {
            shares.set(target, (shares.get(target) as number) + 1);
            return target;
          };
          // By hand first, then each file to whoever has the fewest.
          const targetOf = new Map<string, string>();
          for (const file of given) {
            const chosen = assignments[file["id"] as string];
            if (chosen === undefined) continue;
            if (!shares.has(chosen))
              throw practiceError(
                "INVALID",
                "Devralan, seçtiğiniz uzmanlardan biri olmalı.",
                "assignments"
              );
            targetOf.set(file["id"] as string, take(chosen));
          }
          for (const file of given)
            if (!targetOf.has(file["id"] as string))
              targetOf.set(
                file["id"] as string,
                take(
                  targets.reduce((least, each) =>
                    (shares.get(each) as number) < (shares.get(least) as number)
                      ? each
                      : least
                  )
                )
              );
          for (const file of given)
            files.update(
              file["id"] as string,
              file["version"] as number,
              { primary_staff_id: targetOf.get(file["id"] as string) },
              { reason: handoverReason(staff, leftOn) }
            );
          if (targets.length > 0)
            for (const source of hooks.staffWork)
              source.handover(staff, targets, targetOf, leftOn);
          employee.staff.save({
            id: staff,
            version: card.version,
            status: "left",
            leftOn,
          } as never);
          plan.save({ personId: staff, name: card.name, status: "broken" });
          return {
            shares: targets.map((target) => ({
              staff: target,
              name: need(target).name,
              clients: shares.get(target),
            })),
          };
        },
      }),
      "staff.return": operation({
        input: z.object({ staff: id }),
        undo: "Uzman geri döndü",
        run: ({ staff }) => {
          const card = need(staff);
          if (card.status === "active")
            throw practiceError("WRONG_STATUS", "Bu uzman zaten çalışıyor.");
          employee.staff.save({
            id: staff,
            version: card.version,
            status: "active",
            leftOn: null,
          } as never);
          plan.save({ personId: staff, name: card.name, status: "in_service" });
          return { since: clock.today() };
        },
      }),
    }),
  };
};

export { staffModule };
