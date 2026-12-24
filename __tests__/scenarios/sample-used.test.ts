import { moduleTables } from "@handijitcom/engine-kit/sqlite";
import { auditSampleRemoval } from "@handijitcom/engine-kit/testing";
import { describe, expect, it } from "vitest";

import { sampleOf } from "../../host/sample";
import { PRACTICE_MIGRATION_CHAIN } from "../../lib/sqlite/chain";
import { openPractice } from "../support/practice";
import { PROMISES } from "../support/promises";
import type { Practice, Row } from "../support/practice";

type Values = Readonly<Record<string, unknown>>;

const open = (): Practice => {
  const practice = openPractice({
    sector: { sample: sampleOf({ clients: "people" }) },
  });
  practice.call("sample.load");
  return practice;
};
const all = (practice: Practice, sql: string): Values[] =>
  practice.engine().data.db.prepare(sql).all() as Values[];
const named = (practice: Practice, channel: string, name: string): Row =>
  practice
    .list(channel, { limit: 50 })
    .rows.find((row) =>
      [row["name"], row["display_name"]].includes(name)
    ) as Row;

/** Every id of the file. */
const idsOf = (practice: Practice): Set<string> =>
  new Set(
    moduleTables(PRACTICE_MIGRATION_CHAIN)
      .list()
      .filter(({ key }) => key.length === 1)
      .flatMap(({ key, name }) =>
        all(practice, `SELECT "${String(key[0])}" AS id FROM "${name}"`).map(
          ({ id }) => String(id)
        )
      )
  );
/** The promises of the money, the stock and the rights that do not hold. */
const broken = (practice: Practice): string[] =>
  PROMISES.flatMap(({ check, name }) => {
    const found = check(practice);
    return found === null ? [] : [`${name}: ${JSON.stringify(found)}`];
  });

const book = (practice: Practice, more: Values = {}): string =>
  practice.call<{ id: string }>("calendar.book", {
    client: named(practice, "party.client", "Zeynep Koç").id,
    service: named(practice, "services.service", "Kontrol").id,
    staff: named(practice, "staff.employee", "Murat Kaya").id,
    startsAt: "2026-12-24T16:00",
    ...more,
  }).id;
const debtOf = (practice: Practice) => {
  const [encounter] = all(
    practice,
    "SELECT id FROM practice_encounter WHERE status = 'closed'"
  );
  return practice.call<{
    account: string;
    charges: { charge: string; amount: number }[];
  }>("billing.encounter.debt", { encounter: encounter?.["id"] });
};

/** What somebody did on the sample, and the names that stay for it. */
const OWN: Readonly<
  Record<string, { does: (practice: Practice) => void; clients: string[] }>
> = {
  "an hour given to a file": {
    does: (practice) => void book(practice),
    clients: ["Zeynep Koç"],
  },
  "a debt of the sample's paid": {
    does: (practice) => {
      const debt = debtOf(practice);
      practice.call("billing.collect", {
        account: debt.account,
        amount: 5_000,
        method: "cash",
        charges: [{ charge: debt.charges[0]?.charge, amount: 5_000 }],
      });
    },
    clients: ["Ayşe Yılmaz"],
  },
  "a person's own file, seen by a sample employee": {
    does: (practice) => {
      const own = practice.client("Kendi Kaydım");
      practice.call("encounters.open", {
        client: own.id,
        staff: named(practice, "staff.employee", "Elif Demir").id,
        kind: "Kontrol",
      });
    },
    clients: ["Kendi Kaydım"],
  },
  "goods of the sample's used for a person's own file": {
    does: (practice) => {
      practice.call("stock.consume", {
        client: practice.client("Kendi Kaydım").id,
        product: named(practice, "catalog.product", "Muayene eldiveni").id,
        quantity: 20_000,
        staff: named(practice, "staff.employee", "Elif Demir").id,
      });
    },
    clients: ["Kendi Kaydım"],
  },
  "a package of the sample's sold": {
    does: (practice) => {
      practice.call("plans.package.sell", {
        client: practice.client("Kendi Kaydım").id,
        package: named(practice, "services.package", "10 seanslık paket").id,
      });
    },
    clients: ["Kendi Kaydım"],
  },
  "a call written by hand": {
    does: (practice) => {
      practice.call("followups.add", {
        client: named(practice, "party.client", "Kemal Aydın").id,
        dueOn: "2026-12-30",
        detail: "Aranacak",
      });
    },
    clients: ["Kemal Aydın"],
  },
};

describe("an own record on the sample", () => {
  it.each(Object.entries(OWN))("%s", (_, { clients, does }) => {
    const practice = open();
    does(practice);
    practice.later(1);
    practice.call("shell.day.start");
    const own = all(
      practice,
      `SELECT id FROM practice_appointment UNION SELECT id FROM treasury_movement UNION SELECT id FROM practice_encounter
       UNION SELECT id FROM practice_usage UNION SELECT id FROM practice_client UNION SELECT id FROM practice_charge
       UNION SELECT id FROM entitlement_package
       EXCEPT SELECT row_id FROM data_sample`
    ).map(({ id }) => String(id));
    let answer: { rows: number; kept?: number } = { rows: 0 };
    expect(
      auditSampleRemoval({
        data: practice.engine().data as never,
        registry: moduleTables(PRACTICE_MIGRATION_CHAIN),
        clear: () => {
          answer = practice.call("sample.clear");
        },
        // What the sample's nights sold them goes; the person and the service stand without it.
        holders: ["practice_client", "practice_package", "practice_service"],
      })
    ).toEqual([]);
    expect(answer.rows).toBeGreaterThan(0);
    expect(answer.kept).toBeGreaterThan(0);
    const after = idsOf(practice);
    expect(own.filter((id) => !after.has(id))).toEqual([]);
    expect(
      practice
        .list("party.client", { limit: 50 })
        .rows.map((row) => row["name"])
    ).toEqual(clients);
    expect(broken(practice)).toEqual([]);
    expect(all(practice, "PRAGMA foreign_key_check")).toEqual([]);
    expect(practice.call("sample.status")).toEqual({ rows: 0 });
    // The day goes on, and there is nothing of the sample's left to clear.
    practice.call("shell.day.start");
    expect(practice.call("sample.clear")).toEqual({ rows: 0 });
  });
});
