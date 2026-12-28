import { discountName } from "@handijitcom/app-kit";
import { clientSearchSql } from "@handijitcom/engine-practice-management";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  inClause,
  operation,
  operationTable,
  rangeClause,
  tableRecord,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { newId } from "@handijitcom/data";
import { rescale } from "@handijitcom/decimal";
import type { Kurus, Pct2 } from "@handijitcom/decimal";
import { createStore } from "@handijitcom/data/sqlite";
import {
  CHARGE,
  EXTERNAL_KINDS,
  practiceError,
  PRACTICE_RECORD_TYPES,
} from "@handijitcom/engine-practice-management";
import { z } from "zod";

import { takenBack } from "../account";
import {
  CHARGE_TYPE,
  MANUAL_SALE,
  discountSaid,
  ownDiscount,
  wholeDiscount,
} from "../charges";
import type { ChargeRow, PracticeCharges } from "../charges";
import { cancelling, whyOf } from "../cancelled-money";
import type { CancelWork } from "../cancelled-money";
import { needFile } from "../client";
import { day, discountInput, id } from "../input";
import { lira } from "../lira";
import type { PracticePlans } from "../plans";
import { PRACTICE_TABLE } from "../schema";
import { namesOf, staffNameOf } from "../names";
import type { PracticeStock } from "../stock";
import { refuseWalkIn, WALK_IN } from "../walk-in";
import type { PracticeWorld } from "../world";

const PACKAGE_SALE = "practice.package_sale";
const {
  appointment,
  encounter,
  planItem,
  reception: RECEPTION,
  usage: USAGE,
} = PRACTICE_RECORD_TYPES;

/** What is still open of a charge on both of its accounts. */
const OPEN = `COALESCE((SELECT SUM(o.open_amount) FROM party_movement m
  JOIN party_open_item o ON o.movement_id = m.id
  WHERE m.source_type = '${CHARGE_TYPE}' AND m.source_id = t.id AND m.side = 'debit'), 0)`;
const STATUS = `CASE WHEN t.status = 'cancelled' THEN 'cancelled'
  WHEN ${OPEN} > 0 THEN 'open'
  WHEN t.plan_id IS NOT NULL THEN 'planned' ELSE 'paid' END`;

/** What was paid of it; not said of one the instalments took over, nor of one given up. */
const PAID = `CASE WHEN t.status = 'live' AND t.plan_id IS NULL
  THEN t.client_share + t.institution_share - ${OPEN} END`;

const chargeRecord = ({ data }: PracticeWorld): RecordService => {
  const refuse = (): never => {
    throw practiceError(
      "WRONG_STATUS",
      "Ücret, yapılan işle birlikte yazılır; kendi sayfasından değiştirin."
    );
  };
  return {
    ...tableRecord(data, {
      table: PRACTICE_TABLE.charge,
      joins: `JOIN practice_client c ON c.id = t.client_id
        JOIN product_product p ON p.id = t.product_id`,
      select: `t.charged_on AS date, CASE c.source WHEN '${WALK_IN}' THEN NULL ELSE t.client_id END AS client, p.name AS what,
        t.source_type AS source_kind, t.staff_id AS staff, t.payer_account_id AS payer,
        t.institution_account_id AS institution, t.total AS total,
        t.discount AS discount,
        CASE WHEN t.discount = COALESCE(t.whole_discount, 0) THEN t.whole_rate END AS discount_rate,
        t.institution_share AS institution_share, t.client_share AS client_share,
        ${PAID} AS paid, ${OPEN} AS open, NULLIF(t.external_no, '') AS external_no,
        ${STATUS} AS charge_status${namesOf({ client: "t.client_id", staff: "t.staff_id", institution: "t.institution_account_id" })}`,
      search: clientSearchSql("c"),
      name: "t.charged_on",
      sorts: { date: "t.charged_on" },
      filters: {
        client: "t.client_id",
        institution: "t.institution_account_id",
        staff: "t.staff_id",
        status: (value) => inClause(STATUS, value),
        date: (value) => rangeClause("t.charged_on", value),
      },
      write: refuse,
    }),
    remove: refuse,
    restore: refuse,
  };
};

/**
 * `billing`: what is owed for the work that was done. The work itself writes its charge, so
 * nobody types a debt; an invoice or a receipt written later owes nothing twice.
 */
const billingModule = (
  world: PracticeWorld,
  {
    cancelWork,
    charges,
    plans,
    stock,
  }: {
    readonly cancelWork: CancelWork;
    readonly charges: PracticeCharges;
    readonly plans: PracticePlans;
    readonly stock: Pick<PracticeStock, "giveBack" | "unitOf">;
  }
): OperationTable => {
  const {
    bridge,
    clock,
    data,
    hooks,
    operations,
    program,
    services,
    settings,
  } = world;
  const { ledger } = services.party;
  const table = createStore(data, PRACTICE_TABLE.charge);
  const nameOf = (productId: string): string =>
    (
      data.db
        .prepare("SELECT name FROM product_product WHERE id = ?")
        .get(productId) as { name: string }
    ).name;
  const cancelAll = (
    source: { readonly type: string; readonly id: string },
    why: string
  ): void => {
    for (const row of charges.ofSource(source)) charges.cancel(row.id, why);
  };

  /** The sessions of an encounter that an institution gave, beside what the client owes of it. */
  const givenSource = (encounterId: string) => ({
    type: encounter,
    id: `${encounterId}|given`,
  });

  // --- The work writes its charge -------------------------------------------------------------
  hooks.events.on(
    "practice.encounter.closed",
    ({
      chargedOn,
      clientId,
      encounterId,
      on,
      receptionId,
      services: done,
      staffId,
    }) => {
      // Whoever saw the client did what the desk charged.
      if (receptionId !== null)
        for (const row of charges.ofSource({
          type: RECEPTION,
          id: receptionId,
        }))
          charges.reassign(row, staffId);
      for (const {
        charged,
        covered,
        given,
        planItem: item,
        price,
        quantity,
        service,
        terms: { discount, dueOn, givenPrice, institution, listed } = {},
      } of done) {
        const work = {
          client: clientId,
          product: service,
          on: chargedOn,
          pricedOn: on,
          source: { type: encounter, id: encounterId },
          staff: staffId,
          dueOn,
          isDateless: dueOn === null,
        };
        // A plan's item is charged once it is finished; what a bought right covers was paid before.
        if (item === null && quantity > covered + charged)
          charges.post({
            ...work,
            price,
            listed,
            discount,
            institution,
            quantity: quantity - covered - charged,
          });
        // What an institution's report gave is its to pay, whole.
        if (given > 0 && charges.institutionOn(clientId, on) !== null)
          charges.post({
            ...work,
            price: givenPrice ?? (quantity === given ? price : null),
            source: givenSource(encounterId),
            quantity: given,
            isInstitutions: true,
          });
      }
    }
  );
  hooks.events.on(
    "practice.encounter.covered",
    ({
      clientId,
      covered,
      encounterId,
      given,
      on,
      quantity,
      reason: why,
      service,
      staffId,
    }) => {
      const work = {
        client: clientId,
        product: service,
        on: clock.today(),
        pricedOn: on,
        staff: staffId,
      };
      const source = { type: encounter, id: encounterId };
      const left = quantity - covered;
      const own = charges
        .ofSource(source)
        .find(({ product_id: product }) => product === service);
      if (own === undefined && left > 0)
        charges.post({ ...work, source, quantity: left });
      else if (own !== undefined && left === 0) charges.cancel(own.id, why);
      else if (own !== undefined && covered > 0)
        charges.change(own.id, { quantity: left });
      if (given > 0 && charges.institutionOn(clientId, on) !== null)
        charges.post({
          ...work,
          source: givenSource(encounterId),
          quantity: given,
          isInstitutions: true,
        });
    }
  );
  hooks.events.on(
    "practice.encounter.released",
    ({ encounterId, reason: why, service }) => {
      for (const row of charges.ofSource(givenSource(encounterId)))
        if (row.product_id === service) charges.cancel(row.id, why);
    }
  );
  const seenOn = data.db.prepare(
    "SELECT seen_on AS day FROM practice_encounter WHERE id = ?"
  );
  hooks.chargedFor.push((encounterId, service) => {
    const { day: on } = seenOn.get(encounterId) as { day: string };
    const termsIn = (source: { type: string; id: string }) => {
      const row = charges
        .ofSource(source)
        .find(({ product_id: product }) => product === service);
      return row === undefined ? undefined : charges.termsOf(row, on);
    };
    const source = { type: encounter, id: encounterId };
    const own =
      termsIn(source) ??
      // Taken off by hand, it does not come back with the next end.
      (charges.lastTaken(source, service) === undefined ? {} : { price: 0 });
    const given = termsIn(givenSource(encounterId));
    const givenPrice = given?.price ?? given?.listed?.price;
    return { ...own, ...(givenPrice === undefined ? {} : { givenPrice }) };
  });
  hooks.usagePrice.push((usageId) => {
    const [row] = charges.ofSource({ type: USAGE, id: usageId });
    if (row === undefined) return null;
    const { quantity } = data.db
      .prepare("SELECT quantity FROM practice_usage WHERE id = ?")
      .get(usageId) as { quantity: number };
    // Before what was taken off the whole work: that is taken off once more.
    const price = row.total + (row.whole_discount ?? 0);
    return Math.round((price * 10_000) / quantity);
  });
  const usedIn = data.db.prepare(
    "SELECT id FROM practice_usage WHERE encounter_id = ? AND status = 'live' AND deleted_at IS NULL"
  );
  /** What an encounter charged of its own; what the desk or a plan charged has its own discount. */
  const chargedIn = (encounterId: string): readonly ChargeRow[] =>
    [
      { type: encounter, id: encounterId },
      ...(usedIn.all(encounterId) as { id: string }[]).map(({ id }) => ({
        type: USAGE,
        id,
      })),
    ].flatMap(charges.ofSource);
  hooks.takenOff.push((encounterId) => {
    const parts = chargedIn(encounterId).map(wholeDiscount);
    const [first] = parts;
    const rate = first?.rate ?? null;
    if (rate !== null && parts.every((part) => part?.rate === rate))
      return { rate: rate as Pct2 };
    const amount = chargedIn(encounterId).reduce(
      (sum, row) => sum + (row.whole_discount ?? 0),
      0
    );
    return amount === 0 ? null : { amount: amount as Kurus };
  });
  hooks.takeOff.push((encounterId, discount) => {
    charges.takeOff(
      chargedIn(encounterId)
        .filter(charges.isFree)
        .map(({ id }) => id),
      discount,
      { isBeside: true }
    );
  });
  hooks.events.on(
    "practice.encounter.reopened",
    ({ encounterId, reason: why }) => {
      cancelAll({ type: encounter, id: encounterId }, why);
      cancelAll(givenSource(encounterId), why);
    }
  );
  hooks.events.on(
    "practice.plan_item.done",
    ({ clientId, itemId, on, staffId }) => {
      const source = { type: planItem, id: itemId };
      // An accepted plan paid in instalments was charged when the instalments were agreed.
      const [agreed] = charges.ofSource(source);
      if (agreed !== undefined) {
        // Who did it is known only now.
        if (staffId !== null) charges.reassign(agreed, staffId);
        return;
      }
      const item = plans.item(itemId);
      // Opened again and done once more, it costs what was agreed of it before, by hand too.
      const taken = charges.lastTaken(source, item.service_id);
      charges.post({
        client: clientId,
        product: item.service_id,
        on,
        quantity: item.quantity,
        price:
          taken === undefined
            ? item.unit_price
            : rescale(taken.unit_price, 4, 2),
        ...(taken === undefined
          ? plans.discountsOf(item)
          : { discount: ownDiscount(taken), whole: wholeDiscount(taken) }),
        source,
        staff: staffId,
      });
    }
  );
  hooks.events.on("practice.plan_item.undone", ({ itemId }) => {
    // Agreed to be paid in instalments, it is owed whether it is done yet or not.
    for (const row of charges.ofSource({ type: planItem, id: itemId }))
      if (row.plan_id === null)
        charges.cancel(row.id, "Plan kalemi geri açıldı.");
  });
  hooks.events.on(
    "practice.package.sold",
    ({ clientId, dueOn, on, packageId, price, saleId }) => {
      charges.post({
        client: clientId,
        product: packageId,
        on,
        price,
        source: { type: PACKAGE_SALE, id: saleId },
        institution: null,
        dueOn,
      });
    }
  );
  hooks.events.on(
    "practice.package.cancelled",
    ({ granted, reason: why, saleId, used }) => {
      const source = { type: PACKAGE_SALE, id: saleId };
      if (used === 0) {
        cancelAll(source, why);
        return;
      }
      for (const row of charges.ofSource(source))
        charges.change(row.id, {
          price: Math.round((row.total * used) / granted),
          discount: 0,
          fullTotal: row.total,
        });
    }
  );
  hooks.events.on("practice.package.restored", ({ granted, saleId, used }) => {
    const source = { type: PACKAGE_SALE, id: saleId };
    if (used === 0) charges.revive(source);
    else
      for (const row of charges.ofSource(source))
        charges.change(row.id, {
          // One given up before that was kept is worked out from what its sessions cost.
          price: row.full_total ?? Math.round((row.total * granted) / used),
          fullTotal: null,
        });
  });
  hooks.events.on(
    "practice.usage.recorded",
    ({ clientId, on, price, product, quantity, usageId }) => {
      const isWhole = quantity % 10_000 === 0;
      charges.post({
        client: clientId,
        product,
        on,
        quantity: isWhole ? quantity / 10_000 : 1,
        price: isWhole ? price : Math.round((price * quantity) / 10_000),
        source: { type: USAGE, id: usageId },
        institution: null,
      });
    }
  );
  hooks.events.on("practice.usage.reversed", ({ reason: why, usageId }) => {
    cancelAll({ type: USAGE, id: usageId }, why);
  });
  hooks.events.on(
    "practice.reception.admitted",
    ({ clientId, institution, on, receptionId, services: asked, staffId }) => {
      for (const { covered, price, quantity, service } of asked)
        if (quantity > covered)
          charges.post({
            client: clientId,
            product: service,
            on,
            quantity: quantity - covered,
            price,
            source: { type: RECEPTION, id: receptionId },
            staff: staffId,
            institution,
          });
    }
  );
  hooks.events.on("practice.reception.left", ({ reason: why, receptionId }) => {
    cancelAll({ type: RECEPTION, id: receptionId }, why);
  });
  hooks.chargedAtDesk.push((receptionId, service) =>
    charges
      .ofSource({ type: RECEPTION, id: receptionId })
      .filter((row) => row.product_id === service)
      .reduce((sum, row) => sum + row.quantity / 10_000, 0)
  );
  /** The people of a group each owe for the one appointment. */
  const feeSource = (appointmentId: string, member: string | null) => ({
    type: appointment,
    id: member === null ? appointmentId : `${appointmentId}|${member}`,
  });
  /** Whoever gave an hour up too late, or did not come, owes what the practice's rule says. */
  const fee = (
    setting: "calendar.lateCancelFee" | "calendar.noShowFee",
    appointmentId: string,
    clientIds: readonly string[]
  ): void => {
    const price = settings.read(setting) as number;
    if (price === 0) return;
    const { service, client: single } = data.db
      .prepare(
        "SELECT service_id AS service, client_id AS client FROM practice_appointment WHERE id = ?"
      )
      .get(appointmentId) as { service: string; client: string | null };
    for (const client of clientIds) {
      const source = feeSource(appointmentId, single === null ? client : null);
      // Marked twice, a person of a group owes it once.
      if (charges.ofSource(source).length > 0) continue;
      charges.post({
        client,
        product: service,
        // Owed since it was said, whatever day the hour was.
        on: clock.today(),
        price,
        source,
        institution: null,
      });
    }
  };
  hooks.events.on(
    "practice.appointment.cancelled",
    ({ appointmentId, cancelClass, clientIds }) => {
      if (cancelClass === "late")
        fee("calendar.lateCancelFee", appointmentId, clientIds);
    }
  );
  hooks.events.on(
    "practice.appointment.restored",
    ({ appointmentId, clientIds }) => {
      for (const member of [null, ...clientIds])
        cancelAll(feeSource(appointmentId, member), "İptal geri alındı.");
    }
  );
  hooks.events.on(
    "practice.appointment.no_show",
    ({ appointmentId, clientId }) => {
      fee("calendar.noShowFee", appointmentId, [clientId]);
    }
  );
  hooks.events.on(
    "practice.appointment.no_show_undone",
    ({ appointmentId, member }) => {
      cancelAll(feeSource(appointmentId, member), "“Gelmedi” geri alındı.");
    }
  );

  hooks.events.on(
    "practice.stay.ended",
    ({ appointmentId, clientId, nights, on, service }) => {
      charges.post({
        client: clientId,
        product: service,
        on,
        quantity: nights,
        source: feeSource(appointmentId, null),
      });
    }
  );
  hooks.events.on("practice.stay.reopened", ({ appointmentId }) => {
    cancelAll(feeSource(appointmentId, null), "Çıkış geri alındı.");
  });

  // --- What the others read of it -------------------------------------------------------------
  hooks.statementSources.set(CHARGE_TYPE, (chargeId, { isReversal }) => {
    const row = charges.get(chargeId);
    const work =
      row.discount === 0
        ? nameOf(row.product_id)
        : `${nameOf(row.product_id)} · ${discountName(discountSaid(row))} ${lira(row.discount)}`;
    return {
      document: "charge",
      documentId: chargeId,
      number: "",
      label: takenBack(work, isReversal),
      type: takenBack(program.term("charge"), isReversal),
      description: work,
    };
  });
  hooks.fileUses.push(
    (clientId) =>
      table.count({ where: "client_id = ?", params: [clientId] }) > 0
  );
  hooks.timeline.push({
    kind: "charge",
    get label() {
      return program.term("charge");
    },
    find: (clientId, { before, limit }) =>
      (
        data.db
          .prepare(
            `SELECT t.id AS id, t.created_at AS at, p.name AS title, t.total AS total
             FROM practice_charge t JOIN product_product p ON p.id = t.product_id
             WHERE t.client_id = ? AND t.created_at < ? AND t.status = 'live'
               AND t.deleted_at IS NULL ORDER BY t.created_at DESC, t.id DESC LIMIT ?`
          )
          .all(clientId, before, limit) as {
          id: string;
          at: string;
          title: string;
          total: number;
        }[]
      ).map(({ total, ...entry }) => ({
        ...entry,
        kind: "charge",
        detail: lira(total as number),
      })),
  });

  /** What each account owes of a charge, its parts together. */
  const debtOf = (row: ChargeRow) =>
    [
      ...new Set(
        ledger
          .sourceDebts({ sourceType: CHARGE_TYPE, sourceId: row.id })
          .map(({ movement }) => movement.accountId as string)
      ),
    ].map((account) => {
      const parts = charges.debtsOn(row.id, account);
      const sum = (of: "amount" | "openAmount"): number =>
        parts.reduce((total, { movement }) => total + movement[of], 0);
      return {
        account,
        // One who pays both parts since a merge is asked for the whole at the desk.
        isInstitution:
          account === row.institution_account_id &&
          account !== row.payer_account_id,
        amount: sum("amount"),
        open: sum("openAmount"),
        dueOn:
          parts
            .map(({ dueOn }) => dueOn)
            .filter((dueOn) => dueOn !== null)
            .sort()[0] ?? null,
      };
    });

  /** What the client still owes of some work; null when nothing, or nothing of theirs. */
  const owedFor = (
    sources: readonly { readonly type: string; readonly id: string }[]
  ) => {
    const owed = sources
      .flatMap(charges.ofSource)
      // What is paid in instalments is asked for on their days.
      .filter((row) => row.plan_id === null)
      .flatMap((row) =>
        debtOf(row)
          .filter(({ isInstitution, open }) => !isInstitution && open > 0)
          .map(({ account, open }) => ({
            account,
            charge: row.id,
            amount: open,
          }))
      );
    const [first] = owed;
    if (first === undefined) return null;
    // One collection is from one account.
    const its = owed.filter(({ account }) => account === first.account);
    return {
      account: first.account,
      open: its.reduce((sum, { amount }) => sum + amount, 0),
      charges: its.map(({ charge, amount }) => ({ charge, amount })),
    };
  };

  /** What a charge sold from the stock, while it has not come back. */
  const soldOf = (row: ChargeRow): string | null => {
    if (row.source_type !== USAGE) return null;
    const used = data.db
      .prepare(
        "SELECT product_id AS product, quantity FROM practice_usage WHERE id = ? AND status = 'live'"
      )
      .get(row.source_id) as { product: string; quantity: number } | undefined;
    return used === undefined
      ? null
      : `${(used.quantity / 10_000).toLocaleString("tr-TR")} ${stock.unitOf(used.product)}`;
  };

  return {
    ...bridge(CHARGE, chargeRecord(world)),
    ...operationTable(operations, "billing", {
      "billing.charge.open": operation({
        input: z.object({ charge: id }),
        run: ({ charge }) => {
          const row = charges.get(charge);
          const file = needFile(world, row.client_id);
          return {
            id: row.id,
            version: row.version,
            /** Null: sold to whoever has no file (Kayıtsız müşteri). */
            client: file.source === WALK_IN ? null : row.client_id,
            clientName: file.display_name,
            what: nameOf(row.product_id),
            on: row.charged_on,
            quantity: row.quantity / 10_000,
            // In kuruş, as it is charged and changed.
            unitPrice: rescale(row.unit_price, 4, 2),
            discount: row.discount,
            /** As it was said: an amount, or a share. */
            discountSaid: discountSaid(row),
            total: row.total,
            institution: row.institution_account_id,
            institutionName:
              (
                data.db
                  .prepare(
                    `SELECT k.name FROM party_account a JOIN party_contact k ON k.id = a.contact_id
                     WHERE a.id = ?`
                  )
                  .get(row.institution_account_id) as
                  { readonly name: string } | undefined
              )?.name ?? null,
            institutionShare: row.institution_share,
            clientShare: row.client_share,
            source: { type: row.source_type, id: row.source_id },
            isCancelled: row.status === "cancelled",
            /** What left the stock for it and can come back. */
            sold: soldOf(row),
            externalNo: row.external_no,
            /** Which paper the practice gives for it. */
            paper: settings.read("billing.paper"),
            plan: row.plan_id,
            staffName: staffNameOf(world, row.staff_id),
            debts: debtOf(row),
            /** The invoices, and the drafts of one, it stands on. */
            invoices: services.invoices
              .liveInvoices({ origin: { type: CHARGE_TYPE, id: row.id } })
              .map((paper) => ({
                id: paper.id,
                number: paper.number,
                account: paper.accountId,
              })),
          };
        },
      }),
      /** What the client's own side still owes of an encounter's work: whom to ask, for what. */
      "billing.encounter.debt": operation({
        input: z.object({ encounter: id }),
        run: ({ encounter: encounterId }) => {
          const { reception_id: atDesk, services_json: done } = data.db
            .prepare(
              "SELECT reception_id, services_json FROM practice_encounter WHERE id = ?"
            )
            .get(encounterId) as {
            reception_id: string | null;
            services_json: string;
          };
          const items = (
            JSON.parse(done) as readonly { planItem: string | null }[]
          ).flatMap((each) => each.planItem ?? []);
          const used = data.db
            .prepare("SELECT id FROM practice_usage WHERE encounter_id = ?")
            .all(encounterId) as { id: string }[];
          return owedFor([
            { type: encounter, id: encounterId },
            ...items.map((id) => ({ type: planItem, id })),
            ...used.map(({ id }) => ({ type: USAGE, id })),
            ...(atDesk === null ? [] : [{ type: RECEPTION, id: atDesk }]),
          ]);
        },
      }),
      "billing.reception.debt": operation({
        input: z.object({ visit: id }),
        run: ({ visit }) => owedFor([{ type: RECEPTION, id: visit }]),
      }),
      "billing.usage.debt": operation({
        input: z.object({ usages: z.array(id).min(1).max(100) }),
        run: ({ usages }) =>
          owedFor(usages.map((usage) => ({ type: USAGE, id: usage }))),
      }),
      "billing.stay.debt": operation({
        input: z.object({ appointment: id }),
        run: ({ appointment: stay }) => owedFor([feeSource(stay, null)]),
      }),
      /** A thing sold, or work charged, that no other screen writes. */
      "billing.charge.add": operation({
        input: z.object({
          client: id,
          product: id,
          on: day.optional(),
          quantity: z.number().int().min(1).max(999).default(1),
          price: z.number().int().min(0).max(100_000_000_000).optional(),
          discount: z.number().int().min(0).default(0),
          institution: id.nullable().optional(),
          staff: id.nullable().default(null),
          dueOn: day.nullable().default(null),
        }),
        write: true,
        run: ({ on = clock.today(), ...what }) => {
          if (on > clock.today())
            throw practiceError(
              "INVALID",
              "Ücret ileri bir güne yazılmaz.",
              "on"
            );
          return {
            id: charges.post({
              ...what,
              on,
              source: { type: MANUAL_SALE, id: newId() },
            }),
          };
        },
      }),
      "billing.charge.change": operation({
        input: z.object({
          charge: id,
          price: z.number().int().min(0).max(100_000_000_000).optional(),
          /** All that is taken off it, in the place of every discount before. */
          discount: discountInput.optional(),
          institution: id.nullable().optional(),
        }),
        write: true,
        run: ({ charge, discount, ...patch }) => {
          refuseWalkIn(world, charges.get(charge).payer_account_id);
          charges.change(
            charge,
            discount === undefined
              ? patch
              : { ...patch, discount: 0, whole: null }
          );
          // Once more, on the price as it is now.
          if (discount !== undefined && discount !== null)
            charges.takeOff([charge], discount);
          return { id: charge };
        },
      }),
      /** İskonto uygula: off the whole of the work chosen, in the place of what was taken before. */
      "billing.discount.set": operation({
        input: z.object({
          charges: z.array(id).min(1, "Ücret seçin.").max(200),
          discount: discountInput,
        }),
        write: true,
        run: ({ charges: chosen, discount }) => {
          for (const each of chosen)
            refuseWalkIn(world, charges.get(each).payer_account_id);
          charges.takeOff(chosen, discount);
          return { charges: chosen };
        },
      }),
      "billing.charge.cancel": operation({
        input: z.object({
          charge: id,
          /** What was sold comes back to the shelf with it. */
          isReturned: z.boolean().default(false),
          ...cancelling,
        }),
        write: true,
        run: ({ charge, isReturned, ...said }) => {
          const row = charges.get(charge);
          return cancelWork(row.payer_account_id, said, () => {
            // Putting a use back takes its charge back too.
            if (isReturned && soldOf(row) !== null)
              stock.giveBack(row.source_id, whyOf(said));
            else charges.cancel(charge, whyOf(said));
            return { id: charge };
          });
        },
      }),
      /** What stayed with the one before when a file passed to another owner or payer. */
      "billing.charge.left": operation({
        input: z.object({ client: id }),
        run: ({ client }) => {
          const rows = charges.left(client);
          const names = rows.map(({ payer_account_id: account }) => {
            const { name } = data.db
              .prepare(
                `SELECT k.name FROM party_account a JOIN party_contact k ON k.id = a.contact_id
                 WHERE a.id = ?`
              )
              .get(account) as { name: string };
            return name;
          });
          return {
            amount: rows.reduce((sum, row) => sum + row.client_share, 0),
            names: [...new Set(names)],
          };
        },
      }),
      "billing.charge.follow": operation({
        input: z.object({ client: id }),
        write: true,
        run: ({ client }) => {
          for (const row of charges.left(client)) charges.follow(row);
          return { id: client };
        },
      }),
      "billing.charge.setDue": operation({
        input: z.object({ charge: id, dueOn: day.nullable() }),
        undo: "Ödeme tarihi değişti",
        run: ({ charge, dueOn }) => {
          const row = charges.get(charge);
          const debts = charges.debtsOn(charge, row.payer_account_id);
          if (debts.length === 0)
            throw practiceError("WRONG_STATUS", "Bu ücretin borcu yok.");
          for (const { movement } of debts)
            ledger.setDue({ movementId: movement.id, dueOn });
          return { id: charge };
        },
      }),
      /** The number of a paper written outside the program (e-SMM, a paper receipt). */
      "billing.externalDoc.set": operation({
        input: z.object({
          charges: z.array(id).min(1, "Ücret seçin.").max(200),
          kind: z.enum(
            EXTERNAL_KINDS.map(({ value }) => value) as [string, ...string[]]
          ),
          no: z.string().trim().min(1, "Belge numarasını yazın.").max(40),
          date: day,
        }),
        undo: "Belge no yazıldı",
        run: ({ charges: chosen, kind, no, date }) => {
          for (const each of chosen) {
            const row = charges.get(each);
            if (row.status !== "live")
              throw practiceError(
                "WRONG_STATUS",
                "İptal edilmiş ücrete belge no yazılmaz."
              );
            table.update(each, row.version, {
              external_kind: kind,
              external_no: no,
              external_date: date,
            });
          }
          return { count: chosen.length };
        },
      }),
    }),
  };
};

export { billingModule };
