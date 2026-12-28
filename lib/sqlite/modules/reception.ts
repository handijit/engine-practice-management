import { clientSearchSql } from "@handijitcom/engine-practice-management";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  inClause,
  operation,
  operationTable,
  rangeClause,
  tableView,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { instantToZonedTime } from "@handijitcom/date";
import {
  OUTPUT_NAMES,
  QUEUE_SLIP,
  RECEPTION_VISIT,
} from "@handijitcom/engine-practice-management";
import { z } from "zod";

import { needFile } from "../client";
import { id, reason } from "../input";
import { RECEPTION_TYPE } from "../reception";
import type { PracticeReception } from "../reception";
import { PRACTICE_TABLE } from "../schema";
import { undoable } from "../undoable";
import { namesOf, staffNameOf } from "../names";
import type { PracticeWorld } from "../world";
import { readOnly } from "./payments";

const CHARGED = `FROM practice_charge x JOIN product_product p ON p.id = x.product_id
  WHERE x.source_type = '${RECEPTION_TYPE}' AND x.source_id = t.id AND x.status = 'live'
    AND x.deleted_at IS NULL`;

const visitRecord = ({ data }: PracticeWorld): RecordService => {
  const view = tableView(data, {
    table: PRACTICE_TABLE.reception,
    joins: `JOIN practice_client c ON c.id = t.client_id
      LEFT JOIN practice_coverage v ON v.id = t.coverage_id`,
    select: `t.day AS day, t.queue_no AS queue_no, t.arrived_at AS arrived_time,
      t.client_id AS client, t.staff_id AS staff,
      (SELECT GROUP_CONCAT(p.name, ', ' ORDER BY x.created_at, x.id) ${CHARGED}) AS services,
      v.institution_account_id AS institution,
      (SELECT SUM(x.client_share) ${CHARGED}) AS client_share,
      t.status AS reception_status${namesOf({ client: "t.client_id", staff: "t.staff_id", institution: "v.institution_account_id" })}`,
    // The hour as the wall clock says it.
    read: ({ arrived_time: at }) => ({
      arrived_time: instantToZonedTime(new Date(at as string)).time.slice(0, 5),
    }),
    search: clientSearchSql("c"),
    name: "t.arrived_at",
    sorts: { queue_no: "t.day || printf('%06d', t.queue_no)" },
    filters: {
      client: "t.client_id",
      staff: "t.staff_id",
      status: (value) => inClause("t.status", value),
      date: (value) => rangeClause("t.day", value),
    },
  });
  return readOnly(view, "Kabul kendi düğmeleriyle değişir.");
};

/** `reception`: who came, whose turn it is, and what each came for. */
const receptionModule = (
  world: PracticeWorld,
  reception: PracticeReception
): OperationTable => {
  const { bridge, data, operations, outputs, program } = world;

  outputs.register({
    code: "queue-slip",
    layouts: { "receipt-80": QUEUE_SLIP },
    title: (visitId) =>
      `${OUTPUT_NAMES["queue-slip"] as string} ${String(reception.need(visitId).queue_no)}`,
    data: (visitId, company, { withCharges }) => {
      const row = reception.need(visitId);
      const lines = data.db
        .prepare(
          `SELECT p.name AS name, x.client_share AS share ${CHARGED.replaceAll("t.id", "?")}
           ORDER BY x.created_at, x.id`
        )
        .all(visitId) as { name: string; share: number }[];
      return {
        company,
        document: { title: OUTPUT_NAMES["queue-slip"], subtitle: "" },
        queueNo: String(row.queue_no),
        at: row.arrived_at,
        clientLabel: program.term("client"),
        // A slip is left on a chair: the file's number is enough on the bare one (KVKK art. 4).
        fileNo: needFile(world, row.client_id).file_no,
        staffLabel: program.term("staff"),
        staff: staffNameOf(world, row.staff_id) ?? "",
        lines: withCharges === true ? lines : [],
        total: lines.reduce((sum, { share }) => sum + share, 0),
        hasCharges: withCharges === true && lines.length > 0,
      };
    },
  });

  return {
    ...bridge(RECEPTION_VISIT, visitRecord(world)),
    ...operationTable(operations, "reception", {
      "reception.admit": operation({
        input: z.object({
          client: id.nullable().default(null),
          staff: id.nullable().default(null),
          services: z
            .array(
              z.object({
                service: id,
                quantity: z.number().int().min(1).max(999).default(1),
                price: z
                  .number()
                  .int()
                  .min(0)
                  .max(100_000_000_000)
                  .nullable()
                  .default(null),
              })
            )
            .max(50)
            .default([]),
          coverage: id.nullable().optional(),
          appointment: id.nullable().default(null),
        }),
        write: true,
        run: (what) =>
          undoable(
            operations,
            "Kabul edildi",
            what.services.length > 0 || what.appointment !== null,
            () => reception.admit(what)
          ),
      }),
      "reception.assign": operation({
        input: z.object({ visit: id, staff: id }),
        undo: `${program.term("staff")} değişti`,
        run: ({ visit, staff }) => {
          reception.assign(visit, staff);
          return { id: visit };
        },
      }),
      "reception.call": operation({
        input: z.object({ visit: id }),
        undo: "İçeri alındı",
        run: ({ visit }) => {
          reception.call(visit);
          return { id: visit };
        },
      }),
      "reception.finish": operation({
        input: z.object({ visit: id }),
        undo: "Kabul bitti",
        run: ({ visit }) => {
          reception.finish(visit);
          return { id: visit };
        },
      }),
      "reception.left": operation({
        input: z.object({ visit: id, reason }),
        write: true,
        run: ({ visit, reason: why }) => {
          reception.leave(visit, why);
          return { id: visit };
        },
      }),
    }),
  };
};

export { receptionModule };
