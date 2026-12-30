import type { PracticeWorld } from "@handijitcom/engine-practice-management/sqlite";

import { createPrices } from "../../lib/sqlite/modules/services";

type Shared = {
  /** In kuruş, as everything here. */
  readonly price: number;
  readonly institutionShare: number;
  readonly clientShare: number;
};

/** What one of a service costs on a day and who pays which part, by what every charge is written with. */
const priceShares = (
  world: PracticeWorld,
  question: {
    readonly service: string;
    readonly institution: string | null;
    readonly date: string;
  }
): Shared => {
  const prices = createPrices(world);
  const price = prices.priceOf(question);
  const institutionShare = prices.shareOf({
    ...question,
    total: price,
    quantity: 1,
  });
  return { price, institutionShare, clientShare: price - institutionShare };
};

export type { Shared };
export { priceShares };
