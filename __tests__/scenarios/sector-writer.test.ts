import { createSectorWriter } from "@handijitcom/engine-practice-management/sqlite";
import { expect, it } from "vitest";

import { openPractice, tl } from "../support/practice";

/** A visit of a service at 1.000 lira, ended with what was done. */
const seen = (lira: number) => {
  const practice = openPractice();
  const write = createSectorWriter(practice.call);
  const client = write.client("Ayşe Yılmaz", "0532 111 22 33");
  const staff = write.employee("Elif Demir", "Hekim");
  const services = ["Muayene", "Dolgu"].map((name) =>
    write.service(name, lira, 30)
  );
  const encounter = write.encounter(client, staff, { kind: "Kontrol" }, {});
  write.close(encounter, services);
  const charges = () =>
    practice.call<{ charges: { amount: number }[] } | null>(
      "billing.encounter.debt",
      { encounter }
    )?.charges ?? [];
  return { charges, encounter, write };
};

it("finds a record by its name, and says which one it could not", () => {
  const write = createSectorWriter(openPractice().call);
  const service = write.service("İmplant", 1_000, 30, {
    stages: ["Cerrahi", "Ölçü"],
  });
  expect(write.named("services.service", "İmplant")).toMatchObject({
    id: service.id,
    stages: [{ title: "Cerrahi" }, { title: "Ölçü" }],
  });
  expect(() => write.named("services.service", "Kontrol")).toThrow(
    'services.service: no "Kontrol"'
  );
});

it("collects a part of a visit's debt, then the rest, and nothing where nothing is owed", () => {
  const { charges, encounter, write } = seen(1_000);
  const owed = () => charges().reduce((sum, { amount }) => sum + amount, 0);
  const all = owed();
  expect(all).toBeGreaterThanOrEqual(tl(1_000));
  write.collect(encounter, "cash", 400);
  expect(owed()).toBe(all - tl(400));
  write.collect(encounter, "card");
  expect(owed()).toBe(0);
  write.collect(encounter, "card");
  expect(owed()).toBe(0);
});
