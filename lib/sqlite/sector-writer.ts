import type { SampleCall } from "@handijitcom/engine-kit/sqlite";

/** A saved record, as the next write names it; an institution has its account beside. */
type SectorRow = {
  readonly id: string;
  readonly version: number;
  readonly account_id?: string;
};
type Values = Readonly<Record<string, unknown>>;
type PaymentMethod = "card" | "cash" | "wire_transfer";
/** An amount of a product as it is received: its lot and the lot's last day when it is tracked. */
type ReceivedLine = {
  readonly product: SectorRow;
  readonly quantity: number;
  readonly lot?: string;
  readonly expiresOn?: string;
};

/** What `createSectorWriter` answers. */
type SectorWriter = {
  /** Saves a record by its channel. */
  readonly add: (channel: string, values: Values) => SectorRow;
  /** A record's row by its name, among those written before. */
  readonly named: (channel: string, name: string) => SectorRow;
  /** Who works Monday to Friday, unless `more` says otherwise. */
  readonly employee: (name: string, title: string, more?: Values) => SectorRow;
  /** A service of so many minutes at its price; `stages` by their names. */
  readonly service: (
    name: string,
    lira: number,
    minutes: number,
    more?: Values & { readonly stages?: readonly string[] }
  ) => SectorRow;
  readonly client: (name: string, phone: string, more?: Values) => SectorRow;
  /** A product in a group, the group by its name. */
  readonly product: (name: string, group: string, more?: Values) => SectorRow;
  readonly receive: (
    supplier: SectorRow,
    on: string,
    lines: readonly ReceivedLine[],
    more?: Values
  ) => void;
  readonly book: (
    client: SectorRow,
    of: { readonly service: SectorRow; readonly staff: SectorRow },
    startsAt: string,
    more?: Values
  ) => string;
  /** Someone was seen: an encounter with its notes, still open. */
  readonly encounter: (
    client: SectorRow,
    staff: SectorRow,
    of: { readonly kind: string; readonly startedAt?: string },
    notes: Values
  ) => string;
  /** Ends an encounter with what was done. */
  readonly close: (
    encounter: string,
    services: readonly SectorRow[],
    more?: Values
  ) => void;
  /** Takes `lira` of what an encounter left to pay, or all of it. */
  readonly collect: (
    encounter: string,
    method: PaymentMethod,
    lira?: number
  ) => void;
  /** A plan with its items, not shown yet. */
  readonly plan: (
    client: SectorRow,
    values: Values,
    items: readonly (Values & { readonly service: SectorRow })[]
  ) => { readonly id: string; readonly items: readonly SectorRow[] };
  /** A work sent to a laboratory. */
  readonly labWork: (
    client: SectorRow,
    laboratory: SectorRow,
    values: Values
  ) => string;
};

/** The scale quantities and measured values are kept in. */
const QTY = 10_000;
const qty = (value: number): number => Math.round(value * QTY);
/** Kuruş of a lira amount, and ten-thousandths of a lira for a unit price. */
const kurus = (lira: number): number => Math.round(lira * 100);
const unitPrice = (lira: number): number => Math.round(lira * 10_000);
/** `day` moved by whole days. */
const daysFrom = (day: string, count: number): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + count * 86_400_000)
    .toISOString()
    .slice(0, 10);

const titled = (titles: readonly string[]): readonly Values[] =>
  titles.map((title) => ({ title }));

/**
 * How a sector's setup and sample write (engine document section 8): the engine's own operations
 * in liras, minutes and names, so that a sector file reads as its lists do.
 */
const createSectorWriter = (call: SampleCall): SectorWriter => {
  const add = (channel: string, values: Values): SectorRow => {
    // A script is answered the whole reply, a test's world its row.
    const answer = call<SectorRow | { readonly row: SectorRow }>(
      `${channel}:save`,
      values
    );
    return "row" in answer ? answer.row : answer;
  };
  const named = (channel: string, name: string): SectorRow => {
    const { rows } = call<{ rows: (SectorRow & { name: string })[] }>(
      `${channel}:list`,
      { limit: 200 }
    );
    const row = rows.find((each) => each.name === name);
    if (row === undefined) throw new Error(`${channel}: no "${name}"`);
    return row;
  };
  return {
    add,
    named,
    employee: (name, title, more = {}) =>
      add("staff.employee", {
        name,
        title,
        hours: ["1", "2", "3", "4", "5"].map((day) => ({
          day,
          start: "09:00",
          end: "18:00",
        })),
        ...more,
      }),
    service: (name, lira, minutes, { stages = [], ...more } = {}) =>
      add("services.service", {
        name,
        sale_price: unitPrice(lira),
        vat_rate: 1_000,
        duration: minutes,
        stages: titled(stages),
        ...more,
      }),
    client: (name, phone, more = {}) =>
      add("party.client", { name, phone, ...more }),
    product: (name, group, more = {}) =>
      add("catalog.product", {
        name,
        group: named("catalog.group", group).id,
        vat_rate: 1_000,
        ...more,
      }),
    receive: (supplier, on, lines, more = {}) => {
      call("stock.receive", {
        supplier: supplier.account_id,
        on,
        lines: lines.map(({ product, quantity, ...lot }) => ({
          product: product.id,
          quantity: qty(quantity),
          ...lot,
        })),
        ...more,
      });
    },
    book: (client, { service, staff }, startsAt, more = {}) =>
      call<{ id: string }>("calendar.book", {
        client: client.id,
        service: service.id,
        staff: staff.id,
        startsAt,
        // The sample stands on any day, a Sunday too.
        override: "Örnek veri",
        ...more,
      }).id,
    encounter: (client, staff, { kind, startedAt }, notes) => {
      const { ids } = call<{ ids: string[] }>("encounters.open", {
        client: client.id,
        staff: staff.id,
        kind,
        ...(startedAt === undefined ? {} : { startedAt }),
      });
      const encounter = ids[0] as string;
      call("encounters.save", { encounter, version: 1, ...notes });
      return encounter;
    },
    close: (encounter, services, more = {}) => {
      call("encounters.close", {
        encounter,
        services: services.map(({ id }) => ({ service: id })),
        ...more,
      });
    },
    collect: (encounter, method, lira) => {
      const debt = call<{
        account: string;
        charges: { charge: string; amount: number }[];
      } | null>("billing.encounter.debt", { encounter });
      if (debt === null) return;
      let left = lira === undefined ? Number.MAX_SAFE_INTEGER : kurus(lira);
      const charges = debt.charges
        .map(({ charge, amount }) => {
          const paid = Math.min(amount, left);
          left -= paid;
          return { charge, amount: paid };
        })
        .filter(({ amount }) => amount > 0);
      call("billing.collect", {
        account: debt.account,
        amount: charges.reduce((sum, { amount }) => sum + amount, 0),
        method,
        charges,
      });
    },
    plan: (client, values, items) => {
      const { id } = add("plans.plan", {
        client: client.id,
        plan_kind: "treatment",
        ...values,
      });
      return {
        id,
        items: items.map(({ service, ...more }) =>
          add("plans.item", {
            plan: id,
            service: service.id,
            quantity: 1,
            ...more,
          })
        ),
      };
    },
    labWork: (client, laboratory, values) =>
      call<{ id: string }>("labwork.send", {
        client: client.id,
        laboratory: laboratory.account_id,
        ...values,
      }).id,
  };
};

export type { SectorRow, SectorWriter };
export { createSectorWriter, daysFrom, kurus, qty, unitPrice };
