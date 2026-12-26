import { addDays } from "@handijitcom/date";
import type {
  CommissionPeriods,
  Line,
  PeriodDays,
  PeriodFacts,
  RefundFact,
  RuleReader,
  WorkFact,
} from "@handijitcom/domain-commission";
import { commissionPeriods } from "@handijitcom/domain-commission/sqlite";
import { SALES_INVOICE_TYPES } from "@handijitcom/domain-commercial-document";
import {
  COMMISSION_WORDS,
  PRACTICE_RECORD_TYPES,
} from "@handijitcom/engine-practice-management";

import type { PracticeWorld } from "./world";
import { ACCRUAL_TYPE } from "./instalments";

const {
  charge: CHARGE,
  encounter: ENCOUNTER,
  planItem: PLAN_ITEM,
} = PRACTICE_RECORD_TYPES;
const [INVOICE, RETURN] = SALES_INVOICE_TYPES;
/** What separates a piece of work from the period that counted it, in a fact's source. */
const AT = "@";

/** A piece of work somebody did, as the rules look at it. */
type Work = {
  readonly type: typeof CHARGE | typeof ENCOUNTER;
  readonly id: string;
  readonly staff: string;
  readonly service: string;
  /** The day it was done; null: it is charged, but not done yet. */
  readonly doneOn: string | null;
  readonly quantity: number;
  readonly total: number;
};
/** What a basis says of a work on a day. */
type Standing = { readonly amount: number; readonly isDue: boolean };

const NOTHING: Standing = { amount: 0, isDue: false };

type ChargeWork = Work & {
  readonly status: "cancelled" | "live";
  readonly clientShare: number;
  readonly plan: string | null;
  readonly plannedShare: number;
  readonly externalOn: string | null;
  /** Whether somebody else did it on other days. */
  readonly isShared: boolean;
};

/** What approved periods counted of a work, one row for each period's fact of it. */
type Counted = {
  readonly staff: string;
  readonly source: string;
  /** What the period paid on, and what of it was not taken back since. */
  readonly counted: number;
  readonly left: number;
  readonly paid: number;
  readonly endsOn: string;
};

/**
 * Hakediş (engine document section 2, `commission`): what each person did is paid by the rules, a
 * month at a time. A work is paid once: a period adds what it changed since the approved ones
 * counted it (more was collected of it), or takes back what they paid too much (it was cancelled).
 */
const createCommission = ({
  clock,
  data,
  hooks,
  services,
}: PracticeWorld): CommissionPeriods => {
  const { db } = data;
  const { commission, treasury } = services;

  // --- The works a period may say something new of ---------------------------------------------
  // Read from the days outwards (CROSS JOIN, `+`): a file of many years is not gone through for a
  // month of it. The indexes are COMMISSION_INDEX_SQL's.
  const chargesOf = db.prepare(
    `WITH touched (id) AS (
       SELECT id FROM practice_charge WHERE charged_on BETWEEN ?1 AND ?2
       UNION ALL SELECT id FROM practice_charge WHERE updated_at >= ?3
       UNION ALL SELECT c.id FROM practice_plan_item i CROSS JOIN practice_charge c
         ON c.source_type = '${PLAN_ITEM}' AND c.source_id = i.id WHERE i.done_on BETWEEN ?1 AND ?2
       UNION ALL SELECT m.source_id FROM party_allocation a CROSS JOIN party_movement m ON m.id = a.debit_id
         WHERE +m.source_type = '${CHARGE}' AND (a.date BETWEEN ?1 AND ?2 OR a.created_at >= ?3)
       UNION ALL SELECT c.id FROM party_allocation a CROSS JOIN party_movement m ON m.id = a.debit_id
         CROSS JOIN billingschedule_accrual b ON b.id = m.source_id
         CROSS JOIN practice_charge c ON c.plan_id = b.plan_id
         WHERE +m.source_type = '${ACCRUAL_TYPE}' AND (a.date BETWEEN ?1 AND ?2 OR a.created_at >= ?3)
       ${["d.date BETWEEN ?1 AND ?2", "d.finalized_at >= ?3"]
         .map(
           (
             day
           ) => `UNION ALL SELECT l.origin_id FROM commercialdocument_document d
         CROSS JOIN commercialdocument_line l ON l.document_id = d.id
         WHERE ${day} AND d.deleted_at IS NULL AND +d.type IN ('${INVOICE}', '${RETURN}')
           AND +l.origin_type = '${CHARGE}' AND l.deleted_at IS NULL`
         )
         .join(" ")}
       ${["v.date BETWEEN ?1 AND ?2", "v.created_at >= ?3"]
         .map(
           (
             day
           ) => `UNION ALL SELECT l.origin_id FROM commercialdocument_event v
         CROSS JOIN commercialdocument_line l ON l.document_id = v.document_id
         WHERE ${day} AND v.kind IN ('cancelled', 'rejected')
           AND +l.origin_type = '${CHARGE}' AND l.deleted_at IS NULL`
         )
         .join(" ")}
     )
     SELECT '${CHARGE}' AS type, c.id AS id, c.staff_id AS staff, c.product_id AS service,
       CASE WHEN i.id IS NULL THEN c.charged_on ELSE i.done_on END AS doneOn,
       c.quantity / 10000 AS quantity, c.total AS total, c.status AS status,
       c.client_share AS clientShare, c.plan_id AS plan, c.planned_share AS plannedShare,
       CASE WHEN c.external_no = '' THEN NULL ELSE c.external_date END AS externalOn
     FROM (SELECT DISTINCT id FROM touched) t CROSS JOIN practice_charge c ON c.id = t.id
     LEFT JOIN practice_plan_item i ON c.source_type = '${PLAN_ITEM}' AND i.id = c.source_id
     WHERE c.staff_id IS NOT NULL AND c.deleted_at IS NULL AND c.charged_on <= ?2
     ORDER BY c.charged_on, c.id`
  );
  /**
   * Sessions a right paid for: nobody is charged for one, and whoever held it earns of its part of
   * the package's price. A session of a report's right has no price; it is paid by the piece. It is of the
   * day it was closed, as a charge is; one entered for a day gone by is that day's.
   */
  const sessionsOf = db.prepare(
    `WITH touched (source) AS (
       SELECT source_id FROM entitlement_movement WHERE +source_type = '${ENCOUNTER}'
         AND (occurred_on BETWEEN ?1 AND ?2 OR updated_at >= ?3)
     )
     SELECT '${ENCOUNTER}' AS type, u.source_id AS id, e.staff_id AS staff,
       substr(u.source_id, instr(u.source_id, '|') + 1) AS service,
       CASE WHEN e.seen_on < report_day(e.created_at) AND MAX(u.reversed_by IS NOT NULL) = 0 THEN e.seen_on
         ELSE MAX(CASE WHEN u.reversed_by IS NULL THEN report_day(u.created_at) ELSE e.seen_on END)
         END AS doneOn,
       SUM(CASE WHEN u.reversed_by IS NULL THEN -u.units ELSE 0 END) AS quantity,
       CAST(ROUND(SUM(CASE WHEN u.reversed_by IS NULL THEN -1.0 * u.units * COALESCE(c.total, 0) /
         (SELECT SUM(g.units) FROM entitlement_movement g WHERE g.package_id = u.package_id
            AND g.kind IN ('grant', 'close') AND g.reversed_by IS NULL AND g.reverses_id IS NULL)
         ELSE 0 END)) AS INTEGER) AS total
     FROM (SELECT DISTINCT source FROM touched) t CROSS JOIN entitlement_movement u ON u.source_type = '${ENCOUNTER}'
       AND u.source_id = t.source AND u.kind = 'consume' AND u.reverses_id IS NULL
     JOIN entitlement_package p ON p.id = u.package_id
     JOIN practice_encounter e ON e.id = substr(u.source_id, 1, instr(u.source_id, '|') - 1)
     LEFT JOIN practice_charge c ON c.source_type = p.source_type AND c.source_id = p.source_id
       AND c.status = 'live' AND c.deleted_at IS NULL
     WHERE e.seen_on <= ?2
     GROUP BY u.source_id ORDER BY e.seen_on, u.source_id`
  );

  // --- What each basis says of a charge ---------------------------------------------------------
  const paidOf = db.prepare(
    `SELECT COALESCE(SUM(CASE WHEN a.reversal_of IS NULL THEN a.amount ELSE -a.amount END), 0) AS amount
     FROM party_movement m JOIN party_allocation a ON a.debit_id = m.id
     WHERE m.source_type = '${CHARGE}' AND m.source_id = ? AND a.date <= ?`
  );
  const paidOfPlan = db.prepare(
    `SELECT COALESCE(SUM(CASE WHEN a.reversal_of IS NULL THEN a.amount ELSE -a.amount END), 0) AS amount,
       (SELECT total FROM billingschedule_plan WHERE id = ?1) AS total
     FROM billingschedule_accrual b
     JOIN party_movement m ON m.source_type = '${ACCRUAL_TYPE}' AND m.source_id = b.id
     JOIN party_allocation a ON a.debit_id = m.id
     WHERE b.plan_id = ?1 AND a.date <= ?2`
  );
  const invoicedOf = db.prepare(
    `SELECT COALESCE(SUM(l.payable_amount - COALESCE((
         SELECT SUM(r.payable_amount) FROM commercialdocument_line r
         JOIN commercialdocument_document b ON b.id = r.document_id
         WHERE r.source_line_id = l.id AND b.type = '${RETURN}' AND b.finalized_at IS NOT NULL
           AND b.date <= ?2), 0)), 0) AS amount
     FROM commercialdocument_line l JOIN commercialdocument_document d ON d.id = l.document_id
     WHERE l.origin_type = '${CHARGE}' AND l.origin_id = ?1 AND l.deleted_at IS NULL AND d.type = '${INVOICE}'
       AND d.finalized_at IS NOT NULL AND d.date <= ?2
       AND NOT EXISTS (SELECT 1 FROM commercialdocument_event v WHERE v.document_id = d.id
         AND v.kind IN ('cancelled', 'rejected') AND v.date <= ?2)`
  );
  const collected = (work: ChargeWork, day: string): number => {
    const { amount } = paidOf.get(work.id, day) as { amount: number };
    if (work.plan === null) return amount;
    const plan = paidOfPlan.get(work.plan, day) as {
      amount: number;
      total: number;
    };
    return amount + Math.round((plan.amount * work.plannedShare) / plan.total);
  };
  const costOf = (work: Work): number =>
    hooks.workCost.reduce((sum, cost) => sum + cost(work.id), 0);

  // --- Whose work it was ------------------------------------------------------------------------
  /** Whoever the days of a charge name, whoever it names now, and whoever was paid for it. */
  const staffOf = db.prepare(
    `SELECT staff_id AS staff FROM practice_charge_day
       WHERE charge_id = ?1 AND staff_id IS NOT NULL AND deleted_at IS NULL
     UNION SELECT staff_id FROM practice_charge WHERE id = ?1
     UNION SELECT l.staff_id FROM commission_line l JOIN commission_period p ON p.id = l.period_id
       WHERE l.source_type = '${CHARGE}' AND l.source_id >= ?1 || '${AT}' AND l.source_id < ?1 || 'A'
         AND l.kind = 'base' AND l.deleted_at IS NULL AND p.deleted_at IS NULL
         AND p.status IN ('approved', 'paid')
     ORDER BY 1`
  );
  const ownerOn = db.prepare(
    `SELECT staff_id AS staff FROM practice_charge_day
     WHERE charge_id = ? AND changed_on <= ? AND deleted_at IS NULL
     GROUP BY staff_id HAVING SUM(quantity) > 0`
  );
  /** A charge is a work of each one it was ever of: another's from the day that was said. */
  const worksOf = (charge: ChargeWork): ChargeWork[] => {
    const staff = staffOf.all(charge.id) as { staff: string }[];
    return staff.map((one) => ({
      ...charge,
      ...one,
      isShared: staff.length > 1,
    }));
  };
  const isTheirs = ({ id, isShared, staff }: ChargeWork, day: string) =>
    !isShared ||
    (ownerOn.get(id, day) as { staff: string | null } | undefined)?.staff ===
      staff;

  const standing = (work: Work, basis: string, day: string): Standing => {
    // A session was paid with its package.
    if (work.type === ENCOUNTER)
      return (work.doneOn as string) <= day
        ? { amount: work.total, isDue: work.quantity > 0 }
        : NOTHING;
    const charge = work as ChargeWork;
    if (charge.status !== "live" || !isTheirs(charge, day)) return NOTHING;
    if (basis === "collected") {
      const amount = collected(charge, day);
      return { amount, isDue: amount >= charge.total };
    }
    if (basis === "invoiced") {
      const isOutside = charge.externalOn !== null && charge.externalOn <= day;
      const amount = isOutside
        ? charge.total
        : (invoicedOf.get(charge.id, day) as { amount: number }).amount;
      return { amount, isDue: amount >= charge.total };
    }
    if (charge.doneOn === null || charge.doneOn > day) return NOTHING;
    return {
      amount:
        basis === "less_cost"
          ? Math.max(charge.total - costOf(charge), 0)
          : charge.total,
      isDue: true,
    };
  };

  // --- What approved periods paid already -------------------------------------------------------
  const countedOf = db.prepare(
    `SELECT l.staff_id AS staff, l.source_id AS source, l.base_amount AS counted, p.ends_on AS endsOn,
       l.base_amount + COALESCE((SELECT SUM(b.base_amount) FROM commission_line b
         JOIN commission_period q ON q.id = b.period_id AND q.status IN ('approved', 'paid')
         WHERE b.ref_type = l.source_type AND b.ref_id = l.source_id AND b.kind = 'clawback'
           AND b.deleted_at IS NULL), 0) AS "left",
       l.amount + COALESCE((SELECT SUM(b.amount) FROM commission_line b
         JOIN commission_period q ON q.id = b.period_id AND q.status IN ('approved', 'paid')
         WHERE b.ref_type = l.source_type AND b.ref_id = l.source_id AND b.kind = 'clawback'
           AND b.deleted_at IS NULL), 0) AS paid
     FROM commission_line l JOIN commission_period p ON p.id = l.period_id
     WHERE l.source_type = ?1 AND l.source_id >= ?2 || '${AT}' AND l.source_id < ?2 || 'A'
       AND l.kind = 'base' AND l.deleted_at IS NULL AND p.deleted_at IS NULL
       AND p.status IN ('approved', 'paid')
     ORDER BY p.ends_on DESC`
  );

  const agreedBefore = db.prepare(
    `SELECT MIN(?1, COALESCE((SELECT approved_at FROM commission_period WHERE ends_on < ?1
       AND status IN ('approved', 'paid') AND deleted_at IS NULL
       ORDER BY ends_on DESC LIMIT 1), ?1)) AS since`
  );

  const agreedAfter = db.prepare(
    `SELECT MAX(ends_on) AS later FROM commission_period WHERE ends_on > ?
       AND status IN ('approved', 'paid') AND deleted_at IS NULL`
  );

  const facts = (
    { startsOn, endsOn }: PeriodDays,
    rules: RuleReader
  ): PeriodFacts => {
    const before = addDays(startsOn, -1);
    // What changed since the last agreement is this period's to say, however early it was agreed.
    const { since } = agreedBefore.get(startsOn) as { since: string };
    const { later } = agreedAfter.get(endsOn) as { later: string | null };
    const works = [
      ...(chargesOf.all(startsOn, endsOn, since) as ChargeWork[]).flatMap(
        worksOf
      ),
      ...(sessionsOf.all(startsOn, endsOn, since) as Work[]),
    ];
    const added: WorkFact[] = [];
    const refunds: RefundFact[] = [];
    for (const work of works) {
      const { doneOn, staff } = work;
      const source = `${work.id}${AT}${startsOn}`;
      const fact: WorkFact = {
        staffId: staff,
        date:
          doneOn !== null && doneOn >= startsOn && doneOn <= endsOn
            ? doneOn
            : endsOn,
        sourceType: work.type,
        sourceId: source,
        jobType: work.type,
        jobId: work.id,
        sessions: work.quantity,
        attributes: { service: work.service },
      };
      const rule = rules.ruleOf(fact);
      const basis = rule?.basis ?? "charged";
      const now = standing(work, basis, endsOn);
      const counted = countedOf.all(work.type, work.id) as Counted[];
      const paid = counted.filter((row) => row.paid > 0 && row.staff === staff);
      const isFixed = rule?.method === "per_session";
      /** Takes back what is too much of what was paid on, the latest first. */
      const takeBack = (tooMuch: number | null): void => {
        let owed = tooMuch;
        for (const row of paid) {
          if (owed !== null && owed <= 0) break;
          const taken = owed === null ? row.left : Math.min(owed, row.left);
          refunds.push({
            sourceType: work.type,
            sourceId: row.source,
            refundType: work.type,
            refundId: `${row.source}${AT}${startsOn}`,
            date: endsOn,
            ...(taken >= row.left ? {} : { part: { taken, of: row.counted } }),
          });
          if (owed !== null) owed -= taken;
        }
      };
      if (paid.length === 0) {
        // Never counted: what these days brought. What came before them is a period's of its own.
        const earlier = standing(work, basis, before);
        // A later month was agreed first, and it was somebody else's work by then.
        if (
          later !== null &&
          "isShared" in work &&
          !isTheirs(work as ChargeWork, later)
        )
          continue;
        if (isFixed ? now.isDue && !earlier.isDue : now.amount > earlier.amount)
          added.push({
            ...fact,
            amount: now.amount - (isFixed ? 0 : earlier.amount),
          });
        continue;
      }
      const known = paid.reduce((sum, row) => sum + row.left, 0);
      const latest = (paid[0] as Counted).endsOn;
      if (latest > endsOn) {
        // A later month was agreed first: what it counted of these days is not paid again.
        const missed = Math.min(
          now.amount - standing(work, basis, before).amount,
          standing(work, basis, latest).amount - known
        );
        if (!isFixed && missed > 0) added.push({ ...fact, amount: missed });
        continue;
      }
      if (isFixed) {
        if (!now.isDue) takeBack(null);
        continue;
      }
      if (now.amount > known)
        added.push({ ...fact, amount: now.amount - known });
      else if (now.amount < known)
        takeBack(now.amount === 0 ? null : known - now.amount);
    }
    return { facts: added, refunds };
  };

  // --- What a line was, in the user's words -----------------------------------------------------
  const nameOfCharge = db.prepare(
    `SELECT c.client_id AS client, k.display_name AS name, p.name AS what FROM practice_charge c
     JOIN practice_client k ON k.id = c.client_id JOIN product_product p ON p.id = c.product_id
     WHERE c.id = ?`
  );
  const nameOfSession = db.prepare(
    `SELECT e.client_id AS client, k.display_name AS name, p.name AS what
     FROM practice_encounter e JOIN practice_client k ON k.id = e.client_id
     JOIN product_product p ON p.id = ?2 WHERE e.id = ?1`
  );

  return commissionPeriods({ ...data, now: clock.now }, commission, {
    facts,
    texts: COMMISSION_WORDS,
    sourceOf: ({ jobId, jobType }: Line) => {
      if (jobId === null) return null;
      const { client, name, what } = (
        jobType === CHARGE
          ? nameOfCharge.get(jobId)
          : nameOfSession.get(...(jobId.split("|") as [string, string]))
      ) as { client: string; name: string; what: string };
      return { reference: name, recordId: client, note: what };
    },
    money: {
      post: ({ method, sourceType, sourceId, ...movement }) => {
        const by = method === "cash" ? "cash" : "wire_transfer";
        return treasury.recordMovement({
          ...movement,
          kind: "expense",
          accountId: treasury.accountFor({ method: by }).id,
          amount: movement.amount as never,
          method: by,
          sourceType,
          // The period; the movement names its person (`<period>:<person>` is no record's id).
          sourceId: sourceId.split(":")[0] as string,
        }).id;
      },
    },
  });
};

export { createCommission };
