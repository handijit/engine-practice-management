// "Bitir" waits for the open items of the client's plans: they come at once however many plans the
// practice has made. Seven years of a clinic of six, every item of theirs still open, which is the
// most there is to look through; runs with `VOLUME=1` only.
import { expect, it } from "vitest";

import { openPractice } from "../../support/practice";
import { copier, DAYS, keyed, WORKS, WRITTEN } from "../../support/years";

/** What a screen may take to open (engine document, S17), by the middle one of three goes. */
const SCREEN_MS = 300;

it("reads the open items of one client's plans at once", () => {
  const { add, call, client, engine, list } = openPractice();
  const { id: person } = client("Ayşe Demir");
  const plan = add("plans.plan", {
    client: person,
    title: "Tedavi planı",
    plan_kind: "treatment",
  });
  const item = add("plans.item", {
    plan: plan.id,
    service: add("services.service", { name: "Dolgu", sale_price: 100_000 }).id,
    quantity: 1,
  });
  call("plans.present", { plan: plan.id });
  call("plans.decide", {
    plan: plan.id,
    items: [{ item: item.id, decision: "accepted" }],
  });
  const raw = engine().data.db;
  const copy = copier({ engine } as never);
  raw.exec("PRAGMA foreign_keys = OFF; BEGIN");
  copy("practice_plan", `t.id = '${plan.id}'`, {
    ...WRITTEN,
    id: keyed("id"),
    client_id: keyed("client_id"),
  });
  copy("practice_plan_item", `t.id = '${item.id}'`, {
    ...WRITTEN,
    id: keyed("id"),
    plan_id: keyed("plan_id"),
  });
  raw.exec("COMMIT; PRAGMA foreign_keys = ON");
  const asked = {
    filters: { client: [person], status: ["accepted", "in_progress"] },
    limit: 200,
  };
  expect(list("plans.item", { filters: { status: ["accepted"] } }).total).toBe(
    DAYS * WORKS + 1
  );
  const took = [1, 2, 3]
    .map(() => {
      const from = performance.now();
      expect(list("plans.item", asked).rows.map(({ id }) => id)).toEqual([
        item.id,
      ]);
      return performance.now() - from;
    })
    .sort((a, b) => a - b)[1] as number;
  console.info(`plans.item by client: ${took.toFixed(1)} ms`);
  expect(took).toBeLessThan(SCREEN_MS);
}, 600_000);
