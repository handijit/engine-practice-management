import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import { rescale } from "@handijitcom/decimal";
import { isEngineError } from "@handijitcom/engine-kit";
import { PRACTICE_RECORD_TYPES } from "@handijitcom/engine-practice-management";
import { z } from "zod";

import { ownDiscount } from "../charges";
import type { ChargeRow, PracticeCharges } from "../charges";
import { needFile } from "../client";
import type { EncounterRow, PracticeEncounters } from "../encounters";
import type { PracticeRights } from "../rights";
import type { PracticeStock } from "../stock";
import type { PracticeWorld } from "../world";
import { CLOSING, ENDING, endingOf } from "./encounters";

const { encounter: ENCOUNTER, planItem, usage } = PRACTICE_RECORD_TYPES;

/** Undoes what a question wrote to find its answer. */
class Undone extends Error {}

/**
 * The step that ends an encounter: what it starts from, and who would owe how much for what is on
 * the screen. The amounts are not worked out a second time: the end itself is written and undone.
 */
const closingModule = (
  world: PracticeWorld,
  {
    charges,
    encounters,
    rights,
    stock,
  }: {
    readonly charges: PracticeCharges;
    readonly encounters: PracticeEncounters;
    readonly rights: PracticeRights;
    readonly stock: PracticeStock;
  }
): OperationTable => {
  const { data, operations } = world;
  const { db } = data;
  const nameOf = db.prepare("SELECT name FROM product_product WHERE id = ?");
  const cardName = (productId: string): string =>
    (nameOf.get(productId) as { name: string }).name;
  const accountName = db.prepare("SELECT name FROM party_account WHERE id = ?");
  const visitOf = db.prepare(
    // The nights of a stay are charged when it ends, not by what was done during it.
    `SELECT service_id AS service, plan_item_id AS planItem FROM practice_appointment
     WHERE id = ? AND kind <> 'overnight'`
  );
  const namedLike = db.prepare(
    `SELECT s.id AS id FROM practice_service s JOIN product_product p ON p.id = s.product_id
     WHERE s.deleted_at IS NULL AND p.deleted_at IS NULL AND p.status = 'active'
       AND practice_fold(p.name) = practice_fold(?) LIMIT 1`
  );
  const usedIn = db.prepare(
    "SELECT id, product_id AS product, quantity FROM practice_usage WHERE encounter_id = ? AND status = 'live' AND at_close = 1 AND deleted_at IS NULL ORDER BY created_at, id"
  );

  /** Runs `work` on the file as it is and leaves the file as it was. */
  const asked = <T>(work: () => T): T => {
    let answer: { readonly value: T } | undefined;
    try {
      data.transaction(() => {
        answer = { value: work() };
        throw new Undone();
      });
    } catch (cause) {
      if (!(cause instanceof Undone)) throw cause;
    }
    return (answer as { readonly value: T }).value;
  };

  const chargedAtDesk = (row: EncounterRow) =>
    row.reception_id === null
      ? []
      : charges
          .ofSource({
            type: PRACTICE_RECORD_TYPES.reception,
            id: row.reception_id,
          })
          .map(({ product_id: product, quantity }) => ({
            service: product,
            quantity: quantity / 10_000,
          }));

  /** What was done, as far as it is known before anybody says it. */
  const startOf = (row: EncounterRow) => {
    const line = (
      service: string,
      quantity = 1,
      price: number | null = null
    ) => ({ service, name: cardName(service), quantity, price });
    const before = encounters.servicesOf(row);
    if (before.length > 0)
      return {
        services: before
          .filter((kept) => kept.planItem === null)
          .map(({ price, quantity, service }) =>
            line(service, quantity, price)
          ),
        planItems: before.flatMap((kept) => kept.planItem ?? []),
      };
    const visit =
      row.appointment_id === null
        ? undefined
        : (visitOf.get(row.appointment_id) as
            { service: string; planItem: string | null } | undefined);
    const desk = chargedAtDesk(row);
    if (visit?.planItem != null)
      return {
        services: desk.map((each) => line(each.service, each.quantity)),
        planItems: [visit.planItem],
      };
    const known = [
      ...desk,
      ...(visit === undefined ||
      desk.some(({ service }) => service === visit.service)
        ? []
        : [{ service: visit.service, quantity: 1 }]),
    ];
    const like = namedLike.get(row.kind) as { id: string } | undefined;
    return {
      services: (known.length > 0 || like === undefined
        ? known
        : [{ service: like.id, quantity: 1 }]
      ).map((each) => line(each.service, each.quantity)),
      planItems: [],
    };
  };

  /** Who owes how much of a charge. */
  const partsOf = (row: ChargeRow) => ({
    client: row.client_share,
    institution: row.institution_share,
    institutionName:
      (
        accountName.get(row.institution_account_id) as
          { name: string } | undefined
      )?.name ?? null,
  });

  return operationTable(operations, "encounters", {
    "encounters.closing": operation({
      input: z.object(ENDING),
      run: (from) =>
        asked(() => {
          let ended: string;
          try {
            ended = endingOf(world, encounters, from);
          } catch (cause) {
            // Nobody is written to have seen them yet: that is asked first.
            if (!isEngineError(cause) || cause.fields[0]?.field !== "staff")
              throw cause;
            return {
              needsStaff: true,
              client: null,
              clientName: "",
              nextControlOn: null,
              discount: null,
              services: [],
              planItems: [],
              supplies: null,
            };
          }
          const row = encounters.need(ended);
          const supplies = encounters.suppliesOf(row);
          return {
            needsStaff: false,
            client: row.client_id,
            clientName: needFile(world, row.client_id).display_name,
            nextControlOn: row.next_control_on,
            discount: encounters.discountOf(row),
            ...startOf(row),
            /** What it had used before it was opened again; null: what the services use. */
            supplies:
              supplies?.map((supply) => ({
                ...supply,
                name: cardName(supply.product),
                unit: stock.unitOf(supply.product),
              })) ?? null,
          };
        }),
    }),
    "encounters.preview": operation({
      input: z.object({ ...ENDING, ...CLOSING }),
      run: ({ appointment, encounter, reception, staff, ...what }) => {
        try {
          return asked(() => {
            const id = endingOf(world, encounters, {
              appointment,
              encounter,
              reception,
              staff,
            });
            // Agreed with instalments, its debt stands already: ending it writes nothing new.
            const owed = new Set(
              what.services
                .flatMap(({ planItem: item }) => item ?? [])
                .filter(
                  (item) =>
                    charges.ofSource({ type: planItem, id: item }).length > 0
                )
            );
            encounters.close(id, what);
            const row = encounters.need(id);
            const own = charges.ofSource({ type: ENCOUNTER, id });
            const given = charges.ofSource({
              type: ENCOUNTER,
              id: `${id}|given`,
            });
            const lines = encounters.servicesOf(row).map((line) => {
              const { charged, covered, quantity, service } = line;
              const of = (rows: readonly ChargeRow[]) =>
                rows.find(({ product_id: product }) => product === service);
              const isOwed = owed.has(line.planItem ?? "");
              const mine = isOwed
                ? undefined
                : line.planItem === null
                  ? of(own)
                  : of(charges.ofSource({ type: planItem, id: line.planItem }));
              const its = of(given);
              return {
                service,
                name: cardName(service),
                planItem: line.planItem,
                quantity,
                charged,
                isOwed,
                /** From what was bought before, and how many of it stay. */
                fromPackage: covered - line.given,
                given: line.given,
                left:
                  covered === 0
                    ? null
                    : rights.left(row.client_id, service, row.seen_on),
                /** An institution gave them, and nobody is written to pay them. */
                isUnowed: line.given > 0 && its === undefined,
                unitPrice:
                  mine === undefined ? null : rescale(mine.unit_price, 4, 2),
                // Its own; what is taken off all is said once.
                discount: mine === undefined ? 0 : ownDiscount(mine),
                client: 0,
                institution: 0,
                institutionName: null,
                ...(mine === undefined ? {} : partsOf(mine)),
                ...(its === undefined
                  ? {}
                  : {
                      client: (mine?.client_share ?? 0) + its.client_share,
                      institution:
                        (mine?.institution_share ?? 0) + its.institution_share,
                      institutionName: partsOf(its).institutionName,
                    }),
              };
            });
            const supplies = (
              usedIn.all(id) as {
                id: string;
                product: string;
                quantity: number;
              }[]
            ).map((used) => {
              const { isKept, onHand } = stock.held(used.product);
              return {
                product: used.product,
                name: cardName(used.product),
                quantity: used.quantity,
                client: charges
                  .ofSource({ type: usage, id: used.id })
                  .reduce((sum, { client_share: share }) => sum + share, 0),
                /** What there was before it. */
                onHand: onHand + used.quantity,
                isShort: isKept && onHand < 0,
              };
            });
            const payers = new Map<string, number>();
            for (const { institution, institutionName } of lines)
              if (institutionName !== null)
                payers.set(
                  institutionName,
                  (payers.get(institutionName) ?? 0) + institution
                );
            return {
              problem: null,
              lines,
              supplies,
              /** What was taken off all of it. */
              discount: [
                ...own,
                ...(usedIn.all(id) as { id: string }[]).flatMap((used) =>
                  charges.ofSource({ type: usage, id: used.id })
                ),
              ].reduce((sum, { whole_discount: part }) => sum + (part ?? 0), 0),
              client: [...lines, ...supplies].reduce(
                (sum, line) => sum + line.client,
                0
              ),
              institutions: [...payers].map(([name, amount]) => ({
                name,
                amount,
              })),
            };
          });
        } catch (cause) {
          if (!isEngineError(cause)) throw cause;
          return {
            problem: cause.message,
            lines: [],
            supplies: [],
            discount: 0,
            client: 0,
            institutions: [],
          };
        }
      },
    }),
  });
};

export { closingModule };
