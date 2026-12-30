import {
  lowerText,
  clientSearchSql,
} from "@handijitcom/engine-practice-management";
import { createStore } from "@handijitcom/data/sqlite";
import { newId } from "@handijitcom/data";
import { addDays, addMonths, endOfMonth } from "@handijitcom/date";
import type {
  Movement,
  EntitlementPackage,
  PackageId,
} from "@handijitcom/domain-entitlement";
import {
  GOAL,
  GOAL_STATUSES,
  PLAN,
  PLAN_ITEM,
  PLAN_ITEM_STATUSES,
  PLAN_STATUSES,
  PRACTICE_RECORD_TYPES,
  practiceError,
} from "@handijitcom/engine-practice-management";
import { EngineError } from "@handijitcom/engine-kit";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  inClause,
  operation,
  operationTable,
  tableRecord,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import { cancelling, whyOf } from "../cancelled-money";
import type { CancelWork } from "../cancelled-money";
import { needFile } from "../client";
import { answers, day, discountInput, id, reason } from "../input";
import { itemTotal, stagesOf } from "../plans";
import type { PlanItemRow, PlanRow, PracticePlans } from "../plans";
import { ENTITLEMENT_SOURCES, isByHand, kindOf, serviceOf } from "../rights";
import type { PracticeRights } from "../rights";
import { PRACTICE_TABLE } from "../schema";
import { undoable } from "../undoable";
import { namesOf, productNameOf } from "../names";
import type { PracticeWorld } from "../world";
import { createPrices } from "./services";

/** Given up or cancelled: its row stays with its amount, and no total has it (`isInTotal`). */
const IN_TOTAL = "NOT IN ('declined','cancelled')";
/** What a plan still costs or costs in all: its items in some of their states, in kuruş. */
const sumOf = (statuses: string): string =>
  `(SELECT COALESCE(SUM(i.quantity * i.unit_price - i.discount), 0) FROM practice_plan_item i
    WHERE i.plan_id = t.id AND i.deleted_at IS NULL AND i.status ${statuses})`;

const planRecord = (
  { clock, data, program }: PracticeWorld,
  plans: PracticePlans
): RecordService => {
  /** The revision before one, when it was a plan of the sector's own content. */
  const before = (planId: string): string | null =>
    (createStore(data, PRACTICE_TABLE.plan).require(planId, { deleted: true })[
      "previous_id"
    ] as string | null) ?? null;
  const record = tableRecord(data, {
    table: PRACTICE_TABLE.plan,
    joins: "JOIN practice_client c ON c.id = t.client_id",
    select: `t.client_id AS client, t.title AS title, t.kind AS plan_kind,
      t.staff_id AS staff, t.valid_to AS valid_to, t.revision AS revision,
      t.status AS plan_status, t.revision_reason AS revision_reason,
      t.decline_reason AS decline_reason, t.previous_id AS previous_id,
      t.presented_on AS presented_on, t.decided_on AS decided_on,
      ${sumOf(IN_TOTAL)} AS total,
      t.discount_rate AS discount_rate,
      (SELECT COALESCE(SUM(i.whole_discount), 0) FROM practice_plan_item i
        WHERE i.plan_id = t.id AND i.deleted_at IS NULL AND i.status ${IN_TOTAL}) AS discount,
      ${sumOf("IN ('accepted','in_progress','done')")} AS accepted_total,
      ${sumOf("IN ('accepted','in_progress')")} AS open_total, c.alert_note AS client_alert${namesOf({ client: "t.client_id", staff: "t.staff_id" })}`,
    search: `(t.search || ' ' || ${clientSearchSql("c")})`,
    name: "t.title",
    sorts: { title: "t.title" },
    filters: {
      client: "t.client_id",
      status: "t.status",
      staff: "t.staff_id",
      kind: "t.kind",
    },
    write: ({ value, previous }) => {
      if (previous !== null) {
        plans.needCurrent(previous.id);
        if (previous["client"] !== value("client"))
          throw practiceError(
            "INVALID",
            "Planın dosyası değiştirilmez; yeni plan açın.",
            "client"
          );
      }
      const validTo = value("valid_to") as string | null;
      if (
        validTo !== null &&
        validTo !== previous?.["valid_to"] &&
        validTo < clock.today()
      )
        throw practiceError(
          "INVALID",
          "Geçerlilik bugünden önce olamaz.",
          "valid_to"
        );
      return {
        client_id: value("client"),
        title: value("title"),
        kind: value("plan_kind"),
        staff_id: value("staff"),
        valid_to: validTo,
        ...(previous === null ? { status: "draft" } : {}),
      };
    },
    canRemove: ({ id: planId }) => {
      const { status } = plans.plan(planId);
      const last = before(planId);
      if (
        status !== "draft" ||
        (last !== null && plans.itemsOf(last).length > 0)
      )
        throw practiceError(
          "BLOCKED",
          program.plans.isPriced
            ? "Sunulmuş plan silinmez; vazgeçilen işleri “Kararı yaz”dan yazın."
            : "Verilmiş plan silinmez; önce “Vermeyi geri al”a basın."
        );
      if (
        plans.itemsOf(planId).length > 0 ||
        data.db
          .prepare(
            "SELECT 1 FROM practice_goal WHERE plan_id = ? AND deleted_at IS NULL"
          )
          .get(planId) !== undefined
      )
        throw practiceError(
          "BLOCKED",
          "Önce kalemlerini ve hedeflerini silin."
        );
    },
  });
  return {
    ...record,
    remove: (row, previous) => {
      const removed = record.remove(row, previous);
      const last = before(row.id);
      // Whoever has the plan is not left without one.
      if (last !== null) plans.resume(last);
      return removed;
    },
    restore: (row) => {
      const restored = record.restore(row);
      const last = before(row.id);
      if (last !== null) plans.replace(last);
      return restored;
    },
  };
};

/** What stands on an item: it is not deleted under them. Cancelled ones do not hold it. */
const ON_ITEM: readonly (readonly [string, string])[] = [
  [
    "ücreti",
    `SELECT 1 FROM practice_charge WHERE source_type = 'practice.plan_item' AND source_id = ?
       AND status = 'live' AND deleted_at IS NULL`,
  ],
  [
    "randevusu",
    `SELECT 1 FROM practice_appointment t JOIN scheduling_appointment s ON s.id = t.source_id
     WHERE t.plan_item_id = ? AND t.deleted_at IS NULL AND s.status <> 'cancelled'`,
  ],
  [
    "laboratuvar işi",
    `SELECT 1 FROM practice_lab_order WHERE plan_item_id = ? AND deleted_at IS NULL
       AND status <> 'cancelled'`,
  ],
];

const itemRecord = (
  world: PracticeWorld,
  plans: PracticePlans
): RecordService => {
  const { clock, data, hooks } = world;
  const prices = createPrices(world);
  /** Only a plan being prepared is edited; one that was shown opens a new revision. */
  const needDraft = (planId: string): PlanRow => {
    const plan = plans.needCurrent(planId);
    if (plan.status !== "draft")
      throw practiceError(
        "WRONG_STATUS",
        "Sunulan planın kalemi doğrudan değişmez; önce Diğer işlemler'den “Planı değiştir” deyin."
      );
    return plan;
  };
  const needUnstarted = (item: PlanItemRow): void => {
    if (item.status === "in_progress" || item.status === "done")
      throw practiceError(
        "WRONG_STATUS",
        "Başlamış ya da yapılmış kalem değiştirilmez."
      );
  };
  /** Who pays of the file's price list: the institution of its policy in force today. */
  const institutionOf = (clientId: string): string | null =>
    (
      data.db
        .prepare(
          `SELECT institution_account_id AS id FROM practice_coverage
           WHERE client_id = ?1 AND deleted_at IS NULL
             AND COALESCE(valid_from, ?2) <= ?2 AND COALESCE(valid_to, ?2) >= ?2
           ORDER BY created_at DESC LIMIT 1`
        )
        .get(clientId, clock.today()) as { id: string } | undefined
    )?.id ?? null;
  /** The stages of the service's own card, for an item that was given none. */
  const usualStagesOf = (service: string): string[] =>
    stagesOf(
      data.db
        .prepare(
          "SELECT stage_chain_json FROM practice_service WHERE product_id = ?"
        )
        .get(service) as Readonly<Record<string, unknown>>
    );
  const record = tableRecord(data, {
    table: PRACTICE_TABLE.plan_item,
    joins: `JOIN practice_plan l ON l.id = t.plan_id
      JOIN product_product p ON p.id = t.service_id`,
    select: `t.plan_id AS plan, t.service_id AS service, t.phase AS phase,
      json_extract(t.attributes_json, '$.area') AS area,
      json_extract(t.attributes_json, '$.detail') AS detail,
      t.attributes_json AS attributes_json, t.quantity AS quantity,
      t.unit_price AS unit_price,
      t.discount - COALESCE(t.whole_discount, 0) AS discount,
      t.stage_chain_json AS stage_chain_json, t.stage_index AS stage_index,
      COALESCE(t.whole_discount, 0) AS whole_discount,
      t.quantity * t.unit_price - t.discount AS net,
      t.quantity * t.unit_price - t.discount + COALESCE(t.whole_discount, 0) AS total,
      (SELECT SUM(g.total) FROM practice_charge g WHERE g.source_type = 'practice.plan_item'
        AND g.source_id = t.id AND g.status = 'live' AND g.deleted_at IS NULL) AS charged,
      t.status AS item_status, t.reason AS reason, t.remind_on AS remind_on,
      t.sort_order AS sort_order, l.title AS plan_name,
      l.client_id AS client${namesOf({ service: "t.service_id", client: "l.client_id" })}`,
    read: (row) => ({
      stages: stagesOf(row).map((title) => ({ title })),
      stage: stagesOf(row)[row["stage_index"] as number] ?? null,
    }),
    search: "practice_fold(p.name || ' ' || t.phase)",
    name: "t.sort_order, t.created_at",
    sorts: { phase: "practice_fold(t.phase)" },
    filters: {
      plan: "t.plan_id",
      client: "l.client_id",
      // The postponed are few and found by their index; the open ones are many, and those of a
      // client are found by the client's plans.
      status: (value) =>
        inClause(
          Array.isArray(value) && value.includes("postponed")
            ? "t.status"
            : "+t.status",
          value
        ),
    },
    write: ({ value, previous }) => {
      const planId = (previous?.["plan"] ?? value("plan")) as string;
      const plan = needDraft(planId);
      if (previous !== null) needUnstarted(plans.item(previous.id));
      const service = value("service") as string;
      const area = (value("area") as string | null) ?? "";
      if (
        previous === null ||
        area !== previous["area"] ||
        service !== previous["service"]
      )
        for (const check of hooks.planItemRules)
          check({ clientId: plan.client_id, service, area });
      const given = value("unit_price") as number | null;
      const quantity = value("quantity") as number;
      const unitPrice =
        given ??
        prices.priceOf({
          service,
          institution: institutionOf(plan.client_id),
          date: clock.today(),
        });
      const discount = value("discount") as number;
      const stages = (value("stages") ?? []) as readonly { title: string }[];
      if (itemTotal({ quantity, unit_price: unitPrice, discount }) < 0)
        throw practiceError(
          "INVALID",
          "İskonto tutardan büyük olamaz.",
          "discount"
        );
      return {
        plan_id: planId,
        service_id: service,
        phase: value("phase") ?? "",
        attributes_json: {
          ...(previous === null
            ? {}
            : (JSON.parse(previous["attributes_json"] as string) as object)),
          area,
          detail: value("detail") ?? "",
        },
        quantity,
        unit_price: unitPrice,
        discount,
        // Its part of the plan's own discount is worked out again with the others'.
        whole_discount: null,
        stage_chain_json:
          previous === null && stages.length === 0
            ? usualStagesOf(service)
            : stages.map(({ title }) => title),
        // What was agreed to was another price or another work: it is asked again.
        status: "planned",
        reason: "",
        remind_on: null,
        ...(previous === null
          ? { sort_order: plans.itemsOf(planId).length }
          : {}),
      };
    },
    canRemove: ({ id: itemId }) => {
      const item = plans.item(itemId);
      needDraft(item.plan_id);
      needUnstarted(item);
      const [what] = ON_ITEM.flatMap(([name, sql]) =>
        data.db.prepare(sql).get(itemId) === undefined ? [] : [name]
      );
      if (what !== undefined)
        throw practiceError(
          "BLOCKED",
          what === "ücreti"
            ? "Bu kalem taksitlere yazılmış; silmek yerine Kararı yaz'dan “Vazgeçti” deyin, taksitler de düşer."
            : `Bu kalemin ${what} var; önce onu iptal edin.`
        );
    },
  });
  /** The plan's own discount follows its items. */
  const spreading = <Result>(itemId: string, work: () => Result): Result => {
    const { plan_id: planId } = plans.item(itemId);
    const result = work();
    plans.spread(planId);
    return result;
  };
  return {
    ...record,
    save: (input, previous) => {
      const saved = record.save(input, previous);
      return spreading(saved, () => saved);
    },
    remove: (row, previous) =>
      spreading(row.id, () => {
        const removed = record.remove(row, previous);
        plans.tell(row.id, true);
        return removed;
      }),
    restore: (row) => {
      const { restore } = record as Required<RecordService>;
      restore(row);
      spreading(row.id, () => undefined);
      plans.tell(row.id, false);
      return record.get(row.id) as ReturnType<typeof restore>;
    },
  };
};

/** How deep a goal's tree goes: long, short, target. */
const MAX_DEPTH = 3;

/**
 * How far a goal is. One that is made of others is the mean of the last ones under it, those given
 * up left out: nobody writes it, and it never stays behind them. All of them stand in one plan,
 * which is what is read.
 */
const GOAL_PROGRESS = `CASE WHEN t.status = 'achieved' THEN 100 ELSE COALESCE((
  WITH RECURSIVE under(id, status, own) AS (
    SELECT g.id, g.status, g.progress_pct FROM ${PRACTICE_TABLE.goal.name} g
    WHERE g.plan_id = t.plan_id AND g.parent_id = t.id AND g.deleted_at IS NULL
    UNION ALL
    SELECT g.id, g.status, g.progress_pct FROM ${PRACTICE_TABLE.goal.name} g
    JOIN under u ON g.parent_id = u.id WHERE g.plan_id = t.plan_id AND g.deleted_at IS NULL
  )
  SELECT CAST(ROUND(AVG(own)) AS INTEGER) FROM under WHERE status <> 'dropped'
    AND NOT EXISTS (SELECT 1 FROM ${PRACTICE_TABLE.goal.name} c
      WHERE c.plan_id = t.plan_id AND c.parent_id = under.id AND c.deleted_at IS NULL)
), t.progress_pct) END`;

const goalRecord = (
  { data }: PracticeWorld,
  plans: PracticePlans
): RecordService => {
  const goals = createStore(data, PRACTICE_TABLE.goal);
  const childrenOf = (goalId: string) =>
    goals.list({ where: "parent_id = ?", params: [goalId] });
  /** The levels at and under a goal. */
  const heightOf = (goalId: string): number =>
    1 +
    Math.max(
      0,
      ...childrenOf(goalId).map((child) => heightOf(child["id"] as string))
    );
  /** The goals above one, itself first. */
  const pathOf = (goalId: string | null): string[] => {
    if (goalId === null) return [];
    const { parent_id: parent } = goals.require(goalId);
    return [goalId, ...pathOf(parent as string | null)];
  };
  return tableRecord(data, {
    table: PRACTICE_TABLE.goal,
    select: `t.plan_id AS plan, t.text AS text, t.level AS level, t.parent_id AS parent,
      t.criterion AS criterion, t.status AS goal_status, ${GOAL_PROGRESS} AS progress`,
    search: "practice_fold(t.text || ' ' || t.criterion)",
    name: "t.created_at",
    sorts: { text: "practice_fold(t.text)" },
    filters: { plan: "t.plan_id" },
    write: ({ value, previous }) => {
      const planId = (previous?.["plan"] ?? value("plan")) as string;
      plans.needCurrent(planId);
      const parent = value("parent") as string | null;
      const path = pathOf(parent);
      if (parent !== null && goals.require(parent)["plan_id"] !== planId)
        throw practiceError("INVALID", "Üst hedef bu planın değil.", "parent");
      if (previous !== null && path.includes(previous.id))
        throw practiceError(
          "INVALID",
          "Hedef kendi altına taşınamaz.",
          "parent"
        );
      if (
        path.length + (previous === null ? 1 : heightOf(previous.id)) >
        MAX_DEPTH
      )
        throw practiceError(
          "INVALID",
          "Hedefler en çok üç düzey olur.",
          "parent"
        );
      const status = value(
        "goal_status"
      ) as (typeof GOAL_STATUSES)[number]["value"];
      return {
        plan_id: planId,
        parent_id: parent,
        text: value("text"),
        level: value("level"),
        criterion: value("criterion") ?? "",
        status,
        progress_pct: status === "achieved" ? 100 : value("progress"),
      };
    },
    canRemove: ({ id: goalId }) => {
      plans.needCurrent(goals.require(goalId)["plan_id"] as string);
      if (childrenOf(goalId).length > 0)
        throw practiceError("BLOCKED", "Önce altındaki hedefleri silin.");
    },
  });
};

/** The months between two days, each cut to them. */
const monthsBetween = (
  from: string,
  to: string
): { month: string; startsOn: string; expiresOn: string }[] => {
  const months = [];
  for (let start = from; start <= to; start = addDays(endOfMonth(start), 1)) {
    const end = endOfMonth(start);
    months.push({
      month: start.slice(0, 7),
      startsOn: start,
      expiresOn: end < to ? end : to,
    });
  }
  return months;
};

const labelOf = (
  options: readonly { readonly value: string; readonly label: string }[],
  value: string
): string =>
  (options.find((option) => option.value === value) as { label: string }).label;

/** `plans`: what is going to be done for a file, and the sessions it has a right to. */
const plansModule = (
  world: PracticeWorld,
  {
    cancelWork,
    plans,
    rights,
  }: {
    readonly cancelWork: CancelWork;
    readonly plans: PracticePlans;
    readonly rights: PracticeRights;
  }
): OperationTable => {
  const { bridge, clock, data, hooks, operations, program, services } = world;
  const { entitlement } = services;
  const prices = createPrices(world);
  const packages = createStore(data, PRACTICE_TABLE.package);
  const ownerOf = (clientId: string) => ({
    type: PRACTICE_RECORD_TYPES.client,
    id: clientId,
  });
  const nameOf = (productId: string): string =>
    productNameOf(world, productId) as string;
  /** Every right of a file, newest first, in the words of the services. */
  const needRight = (rightId: string): EntitlementPackage =>
    entitlement.packages.get(rightId as PackageId) as EntitlementPackage;
  const rightsOf = (clientId: string) =>
    entitlement.packages
      .list({ owner: ownerOf(clientId) })
      .map((right) => ({
        id: right.id,
        service: serviceOf(right.kind),
        serviceName: nameOf(serviceOf(right.kind)),
        source: (
          Object.entries(ENTITLEMENT_SOURCES).find(
            ([, type]) => type === right.sourceType
          ) as [string, string]
        )[0],
        saleId:
          right.sourceType === ENTITLEMENT_SOURCES.package
            ? right.sourceId
            : null,
        note: right.note ?? "",
        startsOn: right.startsOn,
        expiresOn: right.effectiveExpiresOn,
        granted: right.granted,
        used: right.used,
        remaining: right.remaining,
        state: right.state,
        canRemove: isByHand(right) && right.state !== "closed",
        canRestore:
          right.state === "closed" &&
          right.sourceType === ENTITLEMENT_SOURCES.package,
      }))
      .sort((a, b) => b.startsOn.localeCompare(a.startsOn));

  const plansOf = (clientId: string) =>
    data.db
      .prepare(
        `SELECT id, title, status, revision, created_at AS at FROM practice_plan
         WHERE client_id = ? AND deleted_at IS NULL AND status <> 'superseded'
         ORDER BY created_at DESC, id DESC`
      )
      .all(clientId) as {
      id: string;
      title: string;
      status: string;
      revision: number;
      at: string;
    }[];
  const OPEN = "('presented','partially_accepted','accepted','in_progress')";

  hooks.timeline.push({
    kind: "plan",
    get label() {
      return program.term("plan");
    },
    find: (clientId, { before, limit }) =>
      plansOf(clientId)
        .filter(({ at }) => at < before)
        .slice(0, limit)
        .map(({ id: planId, title, status, at }) => ({
          kind: "plan",
          id: planId,
          at,
          title,
          detail: labelOf(PLAN_STATUSES, status),
        })),
  });
  hooks.clientSummary.push((clientId) => ({
    plans: plansOf(clientId).filter(
      ({ status }) => status !== "completed" && status !== "declined"
    ),
    rights: rightsOf(clientId).filter(({ state }) => state === "active"),
  }));
  hooks.fileUses.push(
    (clientId) =>
      entitlement.packages.list({ owner: ownerOf(clientId) }).length > 0
  );
  hooks.disposalHolds.push((clientId) =>
    data.db
      .prepare(
        `SELECT 1 FROM practice_plan WHERE client_id = ? AND deleted_at IS NULL
          AND status IN ('partially_accepted','accepted','in_progress') LIMIT 1`
      )
      .get(clientId) === undefined
      ? null
      : `Bitmemiş ${lowerText(program.term("plan"))} var.`
  );
  hooks.staffWork.push({
    preview: (staffId) => [
      {
        key: "plans",
        label: program.term("plan.plural"),
        count: openPlansOf(staffId).length,
      },
    ],
    handover: (staffId, targets, targetOf) => {
      const store = createStore(data, PRACTICE_TABLE.plan);
      openPlansOf(staffId).forEach((plan, index) => {
        store.update(plan.id, plan.version, {
          staff_id:
            targetOf.get(plan.client_id) ?? targets[index % targets.length],
        });
      });
    },
  });
  const openPlansOf = (staffId: string) =>
    data.db
      .prepare(
        `SELECT id, version, client_id FROM practice_plan
         WHERE staff_id = ? AND deleted_at IS NULL AND status IN ('draft',${OPEN.slice(1)}
         ORDER BY created_at, id`
      )
      .all(staffId) as { id: string; version: number; client_id: string }[];
  hooks.dossier.push((clientId) => [
    {
      name: program.term("plan.plural"),
      columns: [
        { header: program.term("plan"), width: 30 },
        { header: "Durum" },
        { header: program.term("service"), width: 30 },
        { header: "Karar" },
        { header: "Adet", kind: "number" },
        { header: "Tutar", kind: "money" },
      ],
      rows: plansOf(clientId).flatMap((plan): (number | string | null)[][] => {
        const named = [plan.title, labelOf(PLAN_STATUSES, plan.status)];
        const items = plans.itemsOf(plan.id);
        // One of the sector's own content is still a plan the person has.
        return items.length === 0
          ? [[...named, "", "", null, null]]
          : items.map((item) => [
              ...named,
              nameOf(item.service_id),
              labelOf(PLAN_ITEM_STATUSES, item.status),
              item.quantity,
              itemTotal(item) / 100,
            ]);
      }),
    },
    {
      name: program.term("goal.plural"),
      columns: [
        { header: program.term("plan"), width: 30 },
        { header: program.term("goal"), width: 50 },
        { header: "Durum" },
        { header: "İlerleme (%)", kind: "number" },
      ],
      rows: (
        data.db
          .prepare(
            `SELECT p.title AS title, g.text AS text, g.status AS status,
               g.progress_pct AS progress
             FROM practice_goal g JOIN practice_plan p ON p.id = g.plan_id
             WHERE p.client_id = ? AND p.status <> 'superseded' AND p.deleted_at IS NULL
               AND g.deleted_at IS NULL ORDER BY p.created_at, g.created_at`
          )
          .all(clientId) as {
          title: string;
          text: string;
          status: string;
          progress: number;
        }[]
      ).map(({ title, text, status, progress }) => [
        title,
        text,
        labelOf(GOAL_STATUSES, status),
        progress,
      ]),
    },
    {
      name: program.term("entitlement.plural"),
      columns: [
        { header: program.term("service"), width: 30 },
        { header: "Başlangıç", kind: "date" },
        { header: "Bitiş", kind: "date" },
        { header: "Hak", kind: "number" },
        { header: "Kullanılan", kind: "number" },
      ],
      rows: rightsOf(clientId).map((right) => [
        right.serviceName,
        new Date(`${right.startsOn}T00:00:00Z`),
        right.expiresOn === null
          ? null
          : new Date(`${right.expiresOn}T00:00:00Z`),
        right.granted,
        right.used,
      ]),
    },
  ]);

  return {
    ...bridge(PLAN, planRecord(world, plans)),
    ...bridge(PLAN_ITEM, itemRecord(world, plans)),
    ...bridge(GOAL, goalRecord(world, plans)),
    ...operationTable(operations, "plans", {
      "plans.present": operation({
        input: z.object({ plan: id }),
        undo: "Plan sunuldu",
        run: ({ plan }) => {
          plans.present(plan);
          return { status: plans.plan(plan).status };
        },
      }),
      /** What is taken off the whole plan; its papers and the charges of its work follow it. */
      "plans.discount.set": operation({
        input: z.object({ plan: id, discount: discountInput }),
        undo: "İskonto değişti",
        run: ({ discount, plan }) => {
          plans.takeOff(
            plan,
            discount === null
              ? null
              : "rate" in discount
                ? { rate: discount.rate, amount: 0 }
                : { rate: null, amount: discount.amount }
          );
          return { id: plan };
        },
      }),
      "plans.give": operation({
        input: z.object({ plan: id, accept: answers }),
        undo: "Plan verildi",
        run: ({ accept, plan }) => {
          const concerns = hooks.planConcerns.flatMap(
            (look) => look(plan) ?? []
          );
          if (concerns.length > 0 && !accept.includes("concerns"))
            throw new EngineError(concerns.join(" "), "BLOCKED", {
              details: { accept: "concerns" },
            });
          plans.give(plan);
          return { status: plans.plan(plan).status };
        },
      }),
      "plans.takeBack": operation({
        input: z.object({ plan: id }),
        undo: "Verilen plan geri alındı",
        run: ({ plan }) => {
          plans.takeBack(plan);
          return { status: plans.plan(plan).status };
        },
      }),
      "plans.finish": operation({
        input: z.object({ plan: id }),
        undo: "Plan bitirildi",
        run: ({ plan }) => {
          plans.finish(plan);
          return { status: plans.plan(plan).status };
        },
      }),
      "plans.decide": operation({
        input: z.object({
          plan: id,
          items: z
            .array(
              z.object({
                item: id,
                decision: z.enum([
                  "accepted",
                  "declined",
                  "postponed",
                  "undecided",
                ]),
                reason: z.string().max(300).optional(),
                remindOn: day.optional(),
              })
            )
            .min(1, "Karar verilen kalemi seçin."),
        }),
        undo: "Karar yazıldı",
        run: ({ plan, items }) => {
          plans.decide(plan, items);
          return { status: plans.plan(plan).status };
        },
      }),
      "plans.revise": operation({
        input: z.object({ plan: id, reason }),
        undo: "Plan değiştirilmeye açıldı",
        run: ({ plan, reason: why }) => ({ id: plans.revise(plan, why) }),
      }),
      "plans.item.advance": operation({
        input: z.object({ item: id, staff: id.nullable().optional() }),
        write: true,
        run: ({ item, staff }) =>
          undoable(
            operations,
            "Kalem ilerledi",
            plans.isLastStage(item),
            () => {
              const { status, stage_index } = plans.advance(item, staff);
              return {
                status,
                stage: stage_index,
                // What the client owes for it from now on; what is in instalments already was.
                owed: (
                  data.db
                    .prepare(
                      `SELECT COALESCE(SUM(client_share), 0) AS owed FROM practice_charge
                       WHERE source_type = 'practice.plan_item' AND source_id = ?
                         AND status = 'live' AND plan_id IS NULL AND deleted_at IS NULL`
                    )
                    .get(item) as { owed: number }
                ).owed,
              };
            }
          ),
      }),
      /** A stage taken back; an item that was done is not owed any more. */
      "plans.item.retreat": operation({
        input: z.object({ item: id }),
        write: true,
        run: ({ item }) => {
          const { status, stage_index } = plans.retreat(item);
          return { status, stage: stage_index };
        },
      }),
      /** The revisions of a plan, newest first. */
      "plans.revisions": operation({
        input: z.object({ plan: id }),
        run: ({ plan }) => {
          plans.plan(plan);
          return {
            rows: data.db
              .prepare(
                `WITH RECURSIVE
                  up (id) AS (SELECT ?1 UNION SELECT p.id FROM practice_plan p JOIN up
                    ON p.previous_id = up.id
                    WHERE p.client_id = (SELECT client_id FROM practice_plan WHERE id = ?1)
                      AND p.deleted_at IS NULL),
                  down (id) AS (SELECT ?1 UNION SELECT p.previous_id FROM practice_plan p
                    JOIN down ON p.id = down.id WHERE p.previous_id IS NOT NULL)
                 SELECT id, revision, status, revision_reason AS reason, created_at AS at
                 FROM practice_plan WHERE id IN (SELECT id FROM up UNION SELECT id FROM down)
                 ORDER BY revision DESC`
              )
              .all(plan),
          };
        },
      }),
      "plans.entitlement.grant": operation({
        input: z
          .object({
            client: id,
            service: id,
            source: z.enum(["report", "approval"]),
            amount: z.number().int().min(1, "Adet yazın.").max(999),
            from: day,
            to: day.nullable().default(null),
            /** The amount is each month's own, and what a month leaves is not carried on. */
            monthly: z.boolean().default(false),
            note: z.string().trim().max(200).default(""),
          })
          .refine(({ from, to }) => to === null || to >= from, {
            message: "Bitiş başlangıçtan önce olamaz.",
            path: ["to"],
          })
          .refine(({ monthly, to }) => !monthly || to !== null, {
            message: "Aylık hakkın bitiş günü yazılır.",
            path: ["to"],
          })
          .refine(
            ({ from, monthly, to }) =>
              !monthly || (to as string) <= addMonths(from, 36),
            { message: "Aylık hak en çok üç yıl için yazılır.", path: ["to"] }
          ),
        // Rights are a ledger: no step of the undo stack takes a row of it back.
        write: true,
        run: ({ client, service, source, amount, from, to, monthly, note }) => {
          needFile(world, client);
          // Refuses what is no service.
          prices.priceOf({ service, date: from });
          const sourceId = newId();
          const parts = monthly
            ? monthsBetween(from, to as string).map((part) => ({
                ...part,
                sourceId: `${sourceId}|${part.month}`,
              }))
            : [{ startsOn: from, expiresOn: to, sourceId }];
          for (const part of parts)
            rights.give({
              client,
              service,
              source,
              amount,
              from: part.startsOn,
              to: part.expiresOn,
              id: part.sourceId,
              note,
            });
          return { id: sourceId, count: parts.length };
        },
      }),
      /** A right given by mistake: gone while nobody used it. */
      "plans.entitlement.remove": operation({
        input: z.object({ right: id }),
        write: true,
        run: ({ right: rightId }) => {
          const right = needRight(rightId);
          if (right.cancelled)
            throw practiceError("WRONG_STATUS", "Bu hak zaten silinmiş.");
          if (!isByHand(right))
            throw practiceError(
              "WRONG_STATUS",
              right.sourceType === ENTITLEMENT_SOURCES.package
                ? "Bu hak satılan paketin; paketi iptal edin."
                : "Bu hak yazıldığı yerden geri alınır."
            );
          if (right.used > 0)
            throw practiceError(
              "BLOCKED",
              `Bu haktan ${String(right.used)} seans kullanıldı; kullanılmış hak silinmez.`
            );
          if (right.closedOn !== null)
            throw practiceError("WRONG_STATUS", "Bu hak kapatılmış; silinmez.");
          entitlement.packages.cancel(right.id, {
            version: right.version,
            reason: "Yanlış yüklendi.",
          });
          return { id: right.id };
        },
      }),
      /** "Geri al" of a right that was deleted and of a package cancelled unused: as it was, its charge too. */
      "plans.entitlement.restore": operation({
        input: z.object({ right: id }),
        write: true,
        run: ({ right: rightId }) => {
          const right = needRight(rightId);
          const restored = (used: number, granted: number): void => {
            if (right.sourceType === ENTITLEMENT_SOURCES.package)
              hooks.events.emit({
                type: "practice.package.restored",
                saleId: right.sourceId as string,
                used,
                granted,
              });
          };
          if (right.closedOn !== null) {
            // Some of it was used: it goes on with what it had left.
            const closing = entitlement.ledger
              .list({ packageId: right.id, kinds: ["close"] })
              .find(({ reversedBy }) => reversedBy === null) as Movement;
            entitlement.ledger.reverse(closing.id);
            restored(right.used + right.expired, right.granted);
            return { id: right.id };
          }
          const isBack = entitlement.packages
            .list({ owner: right.owner })
            .some(
              ({ sourceId, sourceType }) =>
                sourceId === right.sourceId && sourceType === right.sourceType
            );
          if (isBack)
            throw practiceError("WRONG_STATUS", "Bu hak zaten duruyor.");
          // What was deleted holds nothing: its size is in the row that gave it.
          const [given] = entitlement.ledger.list({
            packageId: right.id,
            kinds: ["grant"],
          });
          const { id: again } = entitlement.packages.grant({
            ownerType: right.owner.type,
            ownerId: right.owner.id,
            kind: right.kind,
            unit: right.unit,
            amount: (given as Movement).units,
            startsOn: right.startsOn,
            ...(right.expiresOn === null ? {} : { expiresOn: right.expiresOn }),
            sourceType: right.sourceType as string,
            sourceId: right.sourceId as string,
            note: right.note ?? "",
          });
          restored(0, (given as Movement).units);
          return { id: again };
        },
      }),
      "plans.entitlement.balance": operation({
        input: z.object({ client: id }),
        run: ({ client }) => {
          needFile(world, client);
          return {
            services: entitlement
              .balance(ownerOf(client))
              .lines.map((line) => ({
                ...line,
                service: serviceOf(line.kind),
                serviceName: nameOf(serviceOf(line.kind)),
              })),
            rights: rightsOf(client),
          };
        },
      }),
      "plans.package.sell": operation({
        input: z.object({
          client: id,
          package: id,
          /** What it is sold for, in kuruş; the card's price when it is not said. */
          price: z.number().int().min(0).max(100_000_000_000).optional(),
          on: day.optional(),
          dueOn: day.nullable().default(null),
        }),
        write: true,
        run: ({
          client,
          package: packageId,
          price,
          on = clock.today(),
          dueOn,
        }) => {
          needFile(world, client);
          const row = packages.get(packageId);
          if (row === undefined)
            throw practiceError("NOT_FOUND", "Paket bulunamadı.", "package");
          if (on > clock.today())
            throw practiceError(
              "INVALID",
              "Satış ileri bir güne yazılmaz.",
              "on"
            );
          const saleId = newId();
          const days = row["valid_days"] as number | null;
          entitlement.packages.grant({
            ownerType: PRACTICE_RECORD_TYPES.client,
            ownerId: client,
            kind: kindOf(row["service_id"] as string),
            unit: "session",
            amount: row["sessions"] as number,
            startsOn: on,
            ...(days === null ? {} : { expiresOn: addDays(on, days - 1) }),
            sourceType: ENTITLEMENT_SOURCES.package,
            sourceId: saleId,
            note: nameOf(packageId),
          });
          hooks.events.emit({
            type: "practice.package.sold",
            saleId,
            clientId: client,
            packageId,
            price: price ?? prices.priceOf({ service: packageId, date: on }),
            on,
            dueOn,
          });
          return { id: saleId };
        },
      }),
      /** Takes a sold package back: what was used stays charged, what was not is given up. */
      "plans.package.cancel": operation({
        input: z.object({ sale: id, ...cancelling }),
        write: true,
        run: ({ sale, ...said }) => {
          const why = whyOf(said);
          const found = data.db
            .prepare(
              `SELECT id FROM entitlement_package
               WHERE source_key = ? AND deleted_at IS NULL`
            )
            .get(`${ENTITLEMENT_SOURCES.package}|${sale}`) as
            { id: PackageId } | undefined;
          if (found === undefined)
            throw practiceError("NOT_FOUND", "Paket satışı bulunamadı.");
          const right = entitlement.packages.get(
            found.id
          ) as EntitlementPackage;
          if (right.closedOn !== null)
            throw practiceError("WRONG_STATUS", "Bu paket zaten iade edilmiş.");
          const { id: client } = right.owner;
          return cancelWork(needFile(world, client).account_id, said, () => {
            hooks.events.emit({
              type: "practice.package.cancelling",
              saleId: sale,
              reason: why,
            });
            if (right.used === 0 && right.expired === 0)
              entitlement.packages.cancel(right.id, {
                version: right.version,
                reason: why,
              });
            else entitlement.packages.close(right.id, { reason: why });
            hooks.events.emit({
              type: "practice.package.cancelled",
              saleId: sale,
              clientId: client,
              used: right.used + right.expired,
              granted: right.granted,
              reason: why,
            });
            return {
              right: right.id,
              used: right.used + right.expired,
              granted: right.granted,
            };
          });
        },
      }),
    }),
  };
};

export { monthsBetween, plansModule };
