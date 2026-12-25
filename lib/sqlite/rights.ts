import type {
  Consumption,
  EntitlementPackage,
} from "@handijitcom/domain-entitlement";
import { PRACTICE_RECORD_TYPES } from "@handijitcom/engine-practice-management";

import type { PracticeServices } from "./services";

/** Where a right comes from, as its package keeps it. */
const ENTITLEMENT_SOURCES = {
  package: "practice.package_sale",
  report: "practice.report",
  approval: "practice.approval",
} as const;

/** Sessions given to a file: by an institution's report or approval, or bought as a package. */
type GivenRight = {
  readonly client: string;
  readonly service: string;
  readonly source: keyof typeof ENTITLEMENT_SOURCES;
  readonly amount: number;
  readonly from: string;
  readonly to: string | null;
  /**
   * What gave it, so that it can be taken back; one right for each id. A sector's id says what of
   * its own gave it (`<report>|<service>|<month>`): a bare id is a right given by hand.
   */
  readonly id: string;
  readonly note?: string;
};

/** What a session is paid with when it was bought or given before. */
type PracticeRights = {
  readonly give: (right: GivenRight) => void;
  /** Takes back what an id gave: a right nobody used is gone, a used one ends with what is left. */
  readonly takeBack: (
    client: string,
    source: GivenRight["source"],
    id: string,
    reason: string
  ) => void;
  /**
   * Uses what the file has of the service, up to `quantity`; answers how many it covered, and how
   * many of those an institution gave (its report or its approval): they are its to pay.
   */
  readonly use: (what: {
    readonly client: string;
    readonly service: string;
    readonly quantity: number;
    readonly on: string;
    readonly source: { readonly type: string; readonly id: string };
  }) => { readonly covered: number; readonly given: number };
  /** How many of a service the file has left on a day. */
  readonly left: (client: string, service: string, on: string) => number;
  /** Gives back what a source used of a service. */
  readonly giveBack: (
    client: string,
    service: string,
    source: { readonly type: string; readonly id: string }
  ) => void;
};

/**
 * The kind a right is kept under: domain-entitlement names it in lower-case letters and digits, and
 * a right is of one service.
 */
const kindOf = (service: string): string => `s${service.replaceAll("-", "")}`;
const serviceOf = (kind: string): string =>
  kind.slice(1).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/u, "$1-$2-$3-$4-$5");

const BY_HAND = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}(?:\|\d{4}-\d{2})?$/u;
/** Whether a right was given by hand; a package and a sector's record take theirs back themselves. */
const isByHand = ({
  sourceId,
  sourceType,
}: Pick<EntitlementPackage, "sourceId" | "sourceType">): boolean =>
  sourceType !== ENTITLEMENT_SOURCES.package &&
  BY_HAND.test(sourceId as string);

const createRights = ({
  entitlement,
}: Pick<PracticeServices, "entitlement">): PracticeRights => {
  const ownerOf = (id: string) => ({ type: PRACTICE_RECORD_TYPES.client, id });
  const left: PracticeRights["left"] = (client, service, on) =>
    entitlement.balance(ownerOf(client), { asOf: on, kind: kindOf(service) })
      .lines[0]?.remaining ?? 0;
  return {
    give: ({ client, service, source, amount, from, to, id, note = "" }) => {
      entitlement.packages.grant({
        ownerType: PRACTICE_RECORD_TYPES.client,
        ownerId: client,
        kind: kindOf(service),
        unit: "session",
        amount,
        startsOn: from,
        ...(to === null ? {} : { expiresOn: to }),
        sourceType: ENTITLEMENT_SOURCES[source],
        sourceId: id,
        note,
      });
    },
    takeBack: (client, source, id, reason) => {
      for (const right of entitlement.packages.list({ owner: ownerOf(client) }))
        if (
          right.sourceType === ENTITLEMENT_SOURCES[source] &&
          right.sourceId === id &&
          (right.state === "active" || right.state === "pending")
        )
          if (right.used === 0)
            entitlement.packages.cancel(right.id, {
              version: right.version,
              reason,
            });
          else entitlement.packages.close(right.id, { reason });
    },
    left,
    use: ({ client, service, quantity, on, source }) => {
      const owner = ownerOf(client);
      const amount = Math.min(left(client, service, on), quantity);
      if (amount === 0) return { covered: 0, given: 0 };
      const { movements } = entitlement.ledger.consume({
        owner,
        kind: kindOf(service),
        amount,
        on,
        sourceType: source.type,
        sourceId: `${source.id}|${service}`,
      });
      return {
        covered: amount,
        given: movements
          .filter(
            ({ packageId }) =>
              entitlement.packages.get(packageId)?.sourceType !==
              ENTITLEMENT_SOURCES.package
          )
          .reduce((sum, { units }) => sum - units, 0),
      };
    },
    giveBack: (client, service, source) => {
      const consumed = entitlement.ledger.forSource({
        owner: ownerOf(client),
        sourceType: source.type,
        sourceId: `${source.id}|${service}`,
      }) as Consumption;
      entitlement.ledger.reverse(consumed.id);
    },
  };
};

export type { GivenRight, PracticeRights };
export { createRights, ENTITLEMENT_SOURCES, isByHand, kindOf, serviceOf };
