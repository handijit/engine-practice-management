import type { Invariant } from "@handijitcom/engine-kit/testing";
import type { TestWorld } from "@handijitcom/engine-practice-management/testing";

// What the money, the stock and the rights promise at any moment (engine document section 3.4).
const promise = (name: string, sql: string): Invariant<TestWorld> => ({
  name,
  check: (world) => {
    const rows = world.read(sql);
    return rows.length === 0 ? null : JSON.stringify(rows.slice(0, 3));
  },
});
const LEDGER = (type: string, id: string): string =>
  `COALESCE((SELECT SUM(CASE m.side WHEN 'debit' THEN m.amount ELSE -m.amount END)
     FROM party_movement m WHERE m.source_type = '${type}' AND m.source_id = ${id}), 0)`;

const PROMISES: readonly Invariant<TestWorld>[] = [
  promise(
    "an account of money holds the sum of its movements, and the till never goes under zero",
    `SELECT b.account_id, b.balance, a.kind FROM treasury_balance b
      JOIN treasury_account a ON a.id = b.account_id WHERE b.balance <>
      COALESCE((SELECT SUM(m.amount) FROM treasury_movement m WHERE m.account_id = b.account_id), 0)
      OR (a.kind = 'cash' AND b.balance < 0)`
  ),
  promise(
    "a party's balance is the sum of its ledger",
    `SELECT b.account_id FROM party_balance b WHERE b.debit - b.credit <>
      COALESCE((SELECT SUM(CASE m.side WHEN 'debit' THEN m.amount_base ELSE -m.amount_base END)
        FROM party_movement m WHERE m.account_id = b.account_id), 0)`
  ),
  promise(
    "a charge is owed once: its price less what its instalments took over, nothing when cancelled",
    `SELECT c.id, c.status, c.total, c.planned_share, ${LEDGER("practice.charge", "c.id")} AS owed
      FROM practice_charge c WHERE owed <>
      CASE c.status WHEN 'live' THEN c.total - c.planned_share ELSE 0 END`
  ),
  promise(
    "the days of a charge add up to it, and to nothing when it is cancelled",
    `SELECT c.id, c.status, c.total, COALESCE(SUM(d.total), 0) AS written,
        COALESCE(SUM(d.institution_share), 0) AS share, COALESCE(SUM(d.quantity), 0) AS pieces
      FROM practice_charge c LEFT JOIN practice_charge_day d ON d.charge_id = c.id GROUP BY c.id
      HAVING written <> CASE c.status WHEN 'live' THEN c.total ELSE 0 END
        OR share <> CASE c.status WHEN 'live' THEN c.institution_share ELSE 0 END
        OR pieces <> CASE c.status WHEN 'live' THEN c.quantity ELSE 0 END`
  ),
  promise(
    "the instalments of a plan are what its charges handed over",
    `SELECT p.id, p.status,
        COALESCE((SELECT SUM(i.amount) FROM billingschedule_installment i
          WHERE i.plan_id = p.id AND i.deleted_at IS NULL AND i.status <> 'cancelled'), 0) AS parts,
        COALESCE((SELECT SUM(c.planned_share) FROM practice_charge c
          WHERE c.plan_id = p.id AND c.status = 'live'), 0) AS shares
      FROM billingschedule_plan p WHERE p.status = 'active' AND parts <> shares`
  ),
  promise(
    "work taken back or never finished is not owed",
    `SELECT c.id, e.status FROM practice_charge c JOIN practice_encounter e ON e.id = c.source_id
      WHERE c.source_type = 'practice.encounter' AND c.status = 'live' AND e.status <> 'closed'
     UNION ALL SELECT c.id, r.status FROM practice_charge c JOIN practice_reception r ON r.id = c.source_id
      WHERE c.source_type = 'practice.reception' AND c.status = 'live' AND r.status = 'left'
     UNION ALL SELECT c.id, u.status FROM practice_charge c JOIN practice_usage u ON u.id = c.source_id
      WHERE c.source_type = 'practice.usage' AND c.status = 'live' AND u.status <> 'live'`
  ),
  promise(
    "the stock is the sum of its movements, and no lot goes under zero",
    `SELECT v.id FROM product_variant v WHERE
      COALESCE((SELECT SUM(direction * quantity) FROM stock_movement m WHERE m.variant_id = v.id), 0)
      <> COALESCE((SELECT SUM(quantity) FROM stock_summary s WHERE s.variant_id = v.id), 0)
     UNION ALL SELECT lot_key FROM stock_balance WHERE lot_key <> '' AND quantity < 0`
  ),
  promise(
    "a use took from the stock what it says, and nothing once it is taken back",
    `SELECT u.id, u.status, u.quantity, COALESCE((SELECT SUM(m.direction * m.quantity) FROM stock_movement m
        WHERE m.source_type = 'practice.usage' AND m.source_id = u.id), 0) AS moved
      FROM practice_usage u WHERE moved <> CASE u.status WHEN 'live' THEN -u.quantity ELSE 0 END`
  ),
  promise(
    "the laboratory and the supplier are owed what came back and what came in",
    `SELECT o.id, o.status, o.cost, ${LEDGER("practice.lab_order", "o.id")} AS owed
      FROM practice_lab_order o WHERE owed <> CASE WHEN o.status IN ('returned', 'rework') THEN -o.cost ELSE 0 END
     UNION ALL SELECT g.id, g.status, g.total, ${LEDGER("practice.goods", "g.id")} AS owed
      FROM practice_goods_receipt g WHERE owed <>
        CASE WHEN g.status = 'live' AND g.supplier_account_id IS NOT NULL THEN -g.total ELSE 0 END`
  ),
  promise(
    "no more sessions are used than were given",
    `SELECT package_id, SUM(units) AS remaining FROM entitlement_movement
      GROUP BY package_id HAVING remaining < 0`
  ),
];

export { PROMISES };
