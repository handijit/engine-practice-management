import type { PracticeCharges } from "./charges";
import { ENCOUNTER_TYPE } from "./encounters";
import type { PracticeEncounters } from "./encounters";
import type { PracticeWorld } from "./world";

/** A session done and charged to the client, that a right given later can still pay. */
type ChargedSession = {
  readonly encounter: string;
  readonly service: string;
  readonly on: string;
  /** What the client was charged for it, in kuruş. */
  readonly amount: number;
};

type Between = {
  readonly client: string;
  readonly services: readonly string[];
  readonly from: string;
  readonly to: string;
};
/** Finished sessions, for a sector that gives rights after they were held. */
type PracticeSessions = {
  /** Those of some services that no right covered, between two days; one invoiced is left out. */
  readonly charged: (what: Between) => readonly ChargedSession[];
  /** Gives back what an institution's rights paid between two days; each is to be covered anew. */
  readonly release: (
    what: Between & { readonly reason: string }
  ) => readonly Pick<ChargedSession, "encounter" | "service">[];
  readonly cover: PracticeEncounters["cover"];
};

const createSessions = (
  { data }: Pick<PracticeWorld, "data">,
  charges: PracticeCharges,
  encounters: PracticeEncounters
): PracticeSessions => {
  const held = data.db.prepare(
    `SELECT id FROM practice_encounter WHERE client_id = ? AND status = 'closed'
       AND deleted_at IS NULL AND seen_on BETWEEN ? AND ? ORDER BY seen_on, started_at, id`
  );
  return {
    charged: ({ client, services, from, to }) =>
      (held.all(client, from, to) as { id: string }[]).flatMap(({ id }) => {
        const row = encounters.need(id);
        const open = encounters
          .servicesOf(row)
          .filter(
            ({ charged, covered, planItem, service }) =>
              planItem === null &&
              covered + charged === 0 &&
              services.includes(service)
          )
          .map(({ service }) => service);
        return charges
          .ofSource({ type: ENCOUNTER_TYPE, id })
          .filter(
            (charge) =>
              open.includes(charge.product_id) &&
              charge.client_share > 0 &&
              charges.isFree(charge)
          )
          .map((charge) => ({
            encounter: id,
            service: charge.product_id,
            on: row.seen_on,
            amount: charge.client_share,
          }));
      }),
    release: ({ client, services, from, to, reason }) =>
      (held.all(client, from, to) as { id: string }[]).flatMap(({ id }) =>
        services
          .filter((service) => encounters.release(id, service, reason))
          .map((service) => ({ encounter: id, service }))
      ),
    cover: encounters.cover,
  };
};

export type { ChargedSession, PracticeSessions };
export { createSessions };
