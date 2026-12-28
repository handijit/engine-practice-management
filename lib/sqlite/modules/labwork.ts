import { clientSearchSql } from "@handijitcom/engine-practice-management";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  inClause,
  operation,
  operationTable,
  tableView,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import {
  LAB_FORM,
  LAB_ORDER,
  OUTPUT_NAMES,
} from "@handijitcom/engine-practice-management";
import { z } from "zod";

import { takenBack } from "../account";
import { needFile } from "../client";
import { day, id, reason } from "../input";
import { AWAY, LAB_TYPE } from "../labwork";
import type { LabWork } from "../labwork";
import { PRACTICE_TABLE } from "../schema";
import { namesOf, staffNameOf } from "../names";
import type { PracticeWorld } from "../world";
import { readOnly } from "./payments";

const words = z.string().trim().max(120);
const workType = words.min(1, "Yapılacak işi yazın.");

const orderRecord = ({ clock, data }: PracticeWorld): RecordService => {
  const isLate = (): string =>
    `(t.status IN ${AWAY} AND t.expected_on < '${clock.today()}')`;
  return readOnly(
    tableView(data, {
      table: PRACTICE_TABLE.lab_order,
      joins: `JOIN practice_client c ON c.id = t.client_id
        JOIN party_account a ON a.id = t.lab_account_id
        LEFT JOIN practice_plan_item i ON i.id = t.plan_item_id
        LEFT JOIN product_product p ON p.id = i.service_id`,
      select:
        () => `t.client_id AS client, t.work_type AS work_type, t.shade AS shade,
        t.lab_account_id AS laboratory, p.name AS plan_item, t.sent_on AS sent_on,
        t.expected_on AS expected_on, t.returned_on AS returned_on, t.cost AS cost,
        CASE WHEN ${isLate()} THEN CAST(julianday('${clock.today()}') - julianday(t.expected_on) AS INTEGER)
          END AS late_days,
        ${isLate()} AS is_late, t.status AS lab_status${namesOf({ client: "t.client_id", laboratory: "t.lab_account_id" })}`,
      booleans: ["is_late"],
      search: `${clientSearchSql("c")} || ' ' || a.search || ' ' || practice_fold(t.work_type)`,
      name: "t.created_at",
      sorts: { sent_on: "t.sent_on", expected_on: "t.expected_on" },
      filters: {
        client: "t.client_id",
        laboratory: "t.lab_account_id",
        status: (value) => inClause("t.status", value),
        late: (value) => ({
          sql: value === true ? isLate() : `NOT ${isLate()}`,
          params: [],
        }),
      },
    }),
    "Laboratuvar işi kendi düğmeleriyle değişir."
  );
};

/** `labwork`: what was sent to a laboratory, what is late, what came back and what it cost. */
const labworkModule = (
  world: PracticeWorld,
  labwork: LabWork
): OperationTable => {
  const { bridge, data, hooks, operations, outputs, program, services } = world;
  const { clock } = world;

  hooks.statementSources.set(LAB_TYPE, (orderId, { isReversal }) => {
    const { work_type: work } = labwork.need(orderId);
    return {
      document: "labwork",
      documentId: orderId,
      number: "",
      label: takenBack(work, isReversal),
      type: takenBack(program.term("labOrder"), isReversal),
      description: work,
    };
  });
  hooks.timeline.push({
    kind: "labwork",
    get label() {
      return program.term("labOrder");
    },
    find: (clientId, { before, limit }) =>
      data.db
        .prepare(
          `SELECT 'labwork' AS kind, t.id AS id, t.created_at AS at, t.work_type AS title,
             a.name AS detail FROM practice_lab_order t
           JOIN party_account a ON a.id = t.lab_account_id
           WHERE t.client_id = ? AND t.created_at < ? AND t.status <> 'cancelled'
             AND t.deleted_at IS NULL ORDER BY t.created_at DESC, t.id DESC LIMIT ?`
        )
        .all(clientId, before, limit) as never,
  });

  outputs.register({
    code: "lab-form",
    layouts: { A5: LAB_FORM },
    title: (orderId) =>
      `${OUTPUT_NAMES["lab-form"] as string} · ${labwork.need(orderId).work_type}`,
    data: (orderId, company) => {
      const row = labwork.need(orderId);
      const staff = data.db
        .prepare(
          `SELECT s.staff_id AS id FROM practice_plan_item i JOIN practice_plan s ON s.id = i.plan_id
           WHERE i.id = ?`
        )
        .get(row.plan_item_id ?? "") as { id: string | null } | undefined;
      const place = data.db
        .prepare(
          `SELECT json_extract(attributes_json, '$.area') AS area,
             json_extract(attributes_json, '$.detail') AS detail
           FROM practice_plan_item WHERE id = ?`
        )
        .get(row.plan_item_id ?? "") as
        { area: string; detail: string } | undefined;
      return {
        company,
        document: { title: OUTPUT_NAMES["lab-form"], subtitle: "" },
        laboratory: (
          services.party.accounts.get(row.lab_account_id as never) as {
            name: string;
          }
        ).name,
        // The laboratory needs the work, not whose it is (KVKK art. 4: no more than is needed).
        fileNo: needFile(world, row.client_id).file_no,
        staff: staffNameOf(world, staff?.id ?? null) ?? "",
        workType: row.work_type,
        shade: row.shade,
        areaLabel: program.term("planArea").toLocaleUpperCase("tr"),
        area: [place?.area, place?.detail].filter(Boolean).join(", "),
        sentOn: row.sent_on,
        expectedOn: row.expected_on,
      };
    },
  });

  return {
    ...bridge(LAB_ORDER, orderRecord(world)),
    ...operationTable(operations, "labwork", {
      "labwork.send": operation({
        input: z.object({
          client: id,
          laboratory: id,
          workType,
          shade: words.default(""),
          planItem: id.nullable().default(null),
          sentOn: day.optional(),
          expectedOn: day,
          trial: id.nullable().default(null),
        }),
        undo: "Laboratuvara gönderildi",
        run: ({ sentOn = clock.today(), ...what }) => ({
          id: labwork.send({ ...what, sentOn }),
        }),
      }),
      "labwork.change": operation({
        input: z.object({
          order: id,
          workType: workType.optional(),
          shade: words.optional(),
          expectedOn: day.optional(),
          trial: id.nullable().optional(),
        }),
        undo: "Laboratuvar işi değişti",
        run: ({ order, ...what }) => {
          labwork.change(order, what);
          return { id: order };
        },
      }),
      "labwork.return": operation({
        input: z.object({
          order: id,
          on: day.optional(),
          cost: z.number().int().min(0).max(100_000_000_000),
        }),
        write: true,
        run: ({ order, on = clock.today(), cost }) => {
          labwork.giveBack(order, on, cost);
          return { id: order };
        },
      }),
      "labwork.rework": operation({
        input: z.object({ order: id, expectedOn: day, reason }),
        undo: "Düzeltmeye gönderildi",
        run: ({ order, expectedOn, reason: why }) => {
          labwork.rework(order, expectedOn, why);
          return { id: order };
        },
      }),
      "labwork.cancel": operation({
        input: z.object({ order: id, reason }),
        write: true,
        run: ({ order, reason: why }) => {
          labwork.cancel(order, why);
          return { id: order };
        },
      }),
      "labwork.open": operation({
        input: z.object({ order: id }),
        run: ({ order }) => {
          const row = labwork.need(order);
          return {
            id: row.id,
            client: row.client_id,
            laboratory: row.lab_account_id,
            planItem: row.plan_item_id,
            workType: row.work_type,
            shade: row.shade,
            sentOn: row.sent_on,
            expectedOn: row.expected_on,
            returnedOn: row.returned_on,
            cost: row.cost,
            status: row.status,
            trial: row.trial_appointment_id,
          };
        },
      }),
      /** The words typed before, the most used first, for the form's own choices. */
      "labwork.words": operation({
        input: z.object({}),
        run: () => {
          const used = (column: "shade" | "work_type"): string[] =>
            (
              data.db
                .prepare(
                  `SELECT ${column} AS word FROM practice_lab_order
                   WHERE deleted_at IS NULL AND ${column} <> '' GROUP BY ${column}
                   ORDER BY COUNT(*) DESC, ${column} LIMIT 50`
                )
                .all() as { word: string }[]
            ).map(({ word }) => word);
          const all = (
            ready: readonly string[],
            typed: readonly string[]
          ): string[] => [...new Set([...typed, ...ready])];
          return {
            workTypes: all(program.lists.labWorkTypes, used("work_type")),
            shades: all(program.lists.labShades, used("shade")),
          };
        },
      }),
    }),
  };
};

export { labworkModule };
