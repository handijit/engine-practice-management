// "Geri al" keeps its word: whatever offers it is done here on rows of its own and taken back, and
// what it wrote is as it was. A receipt that cannot go back whole does not offer it, and nothing
// else on the screens does.
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { definePracticeProgram } from "@handijitcom/engine-practice-management";
import { expect, it } from "vitest";

import { sampleOf } from "../../host/sample";
import { attach } from "../support/documents";
import { openPractice, tl } from "../support/practice";
import type { Practice, Row } from "../support/practice";

const openAnimals = (): Practice =>
  openPractice({
    program: definePracticeProgram({
      id: "taken-back",
      name: "Taken Back",
      glyph: "program-frame",
      clients: "animals",
    }),
  });

/** What a removal's notice offers to bring back: a row of each, with something in its fields. */
const REMOVED: Readonly<
  Record<string, () => { readonly practice: Practice; readonly row: Row }>
> = {
  "party.client": () => {
    const practice = openPractice();
    const row = practice.client("Ayşe Demir", { alert_note: "Penisilin" });
    return { practice, row };
  },
  "party.owner": () => {
    const practice = openAnimals();
    return { practice, row: practice.owner("Ayşe Demir") };
  },
  "party.animal": () => {
    const practice = openAnimals();
    const row = practice.animal("Pamuk", practice.owner("Ayşe Demir"), {
      microchip: "900111000222333",
    });
    return { practice, row };
  },
  "party.institution": () => {
    const practice = openPractice();
    return { practice, row: practice.institution("Anka Sigorta") };
  },
  "staff.employee": () => {
    const practice = openPractice();
    return { practice, row: practice.employee("Dr. Elif Kaya") };
  },
};

it.each(Object.entries(REMOVED))("a removed %s comes back", (channel, open) => {
  const { practice, row } = open();
  const read = () => ({
    ...practice.get(channel, row.id),
    version: null,
    updated_at: null,
  });
  const was = read();
  const gone = practice.call<Row>(`${channel}:remove`, {
    id: row.id,
    version: row.version,
  });
  expect(practice.list(channel).total).toBe(0);
  practice.call(`${channel}:restore`, { id: row.id, version: gone.version });
  expect(read()).toEqual(was);
  expect(practice.list(channel).total).toBe(1);
});

it("a removed document comes back", () => {
  const practice = openPractice();
  const { attachments } = practice.engine().services;
  const id = attach(practice, practice.client("Ayşe Demir").id, "Röntgen");
  const { version } = attachments.getDocument(id) as { version: number };
  const gone = attachments.removeDocument({ documentId: id, version } as never);
  attachments.restoreDocument({
    documentId: id,
    version: gone.version,
  } as never);
  expect(attachments.getDocument(id)).toMatchObject({ title: "Röntgen" });
});

type Payment = { readonly amount: number; readonly canTakeBack: boolean };

/** A file that owes 1.000 TL, and the ways its money is taken. */
const openTill = () => {
  const practice = openPractice();
  const exam = practice.add("services.service", {
    name: "Muayene",
    sale_price: tl(1000),
    vat_rate: 1000,
    duration: 30,
  });
  const { id: client } = practice.client("Ayşe Demir");
  const account = practice.file(client).accountId;
  const owe = () =>
    practice.call<{ id: string }>("billing.charge.add", {
      client,
      product: exam.id,
      price: tl(1000),
    }).id;
  return {
    ...practice,
    owe,
    balance: (): number =>
      practice.call<{ balance: number }>("party.account.state", { account })
        .balance,
    collect: (method: string): string =>
      practice.call<{ id: string }>("billing.collect", {
        account,
        amount: tl(600),
        method,
        accept: ["over_debt"],
      }).id,
    deposit: (): string =>
      practice.call<{ id: string }>("billing.deposit.take", {
        client,
        amount: tl(400),
        method: "cash",
      }).id,
    open: (payment: string) =>
      practice.call<Payment>("billing.payment.open", { payment }),
    reverse: (payment: string) =>
      practice.call("billing.collect.reverse", { payment, reason: "Yanlış" }),
  };
};
type Till = ReturnType<typeof openTill>;

const PAID: Readonly<Record<string, (till: Till) => string>> = {
  "cash for a debt": (till) => {
    till.owe();
    return till.collect("cash");
  },
  "a card's payment": (till) => {
    till.owe();
    return till.collect("card");
  },
  "a transfer": (till) => {
    till.owe();
    return till.collect("wire_transfer");
  },
  "an advance nothing is written for": (till) => till.collect("cash"),
  "a deposit that waits": (till) => till.deposit(),
  "a deposit a debt has used": (till) => {
    const id = till.deposit();
    till.owe();
    return id;
  },
};

it.each(Object.entries(PAID))("%s is taken back", (_, pay) => {
  const till = openTill();
  const id = pay(till);
  const { amount, canTakeBack } = till.open(id);
  expect(canTakeBack).toBe(true);
  const owed = till.balance();
  till.reverse(id);
  expect(till.balance()).toBe(owed + amount);
  expect(till.open(id).canTakeBack).toBe(false);
});

it("yesterday's payment is taken back today", () => {
  const till = openTill();
  till.owe();
  const id = till.collect("cash");
  till.later(1);
  expect(till.open(id).canTakeBack).toBe(true);
  till.reverse(id);
  expect(till.balance()).toBe(tl(1000));
});

it("a payment some of which was given back does not offer to go back whole", () => {
  const till = openTill();
  till.owe();
  const id = till.collect("cash");
  till.call("billing.refund", {
    payment: id,
    amount: tl(100),
    method: "cash",
    reason: "Fazla ödeme",
  });
  expect(till.open(id).canTakeBack).toBe(false);
  expect(
    till.refusal("billing.collect.reverse", { payment: id, reason: "Hepsi" })
  ).toBe("WRONG_STATUS");
});

type MoneyRow = {
  readonly id: string;
  readonly kind: string;
  readonly undo: string | null;
  readonly isCollection: boolean;
  readonly isTakenBack: boolean;
};

it.each(["people", "animals"] as const)(
  "every movement of the sample's till of %s does what its row offers",
  (clients) => {
    const openSample = () => {
      const practice = openPractice({
        program: definePracticeProgram({
          id: "taken-back",
          name: "Taken Back",
          glyph: "program-frame",
          clients,
        }),
        sector: { sample: sampleOf({ clients }) },
      });
      practice.call("sample.load");
      // The till holds enough for any of them to go back.
      practice.call("treasury.transfer", {
        from: "wire_transfer",
        amount: tl(50_000),
      });
      const { rows } = practice.call<{ rows: MoneyRow[] }>(
        "treasury.movements",
        { limit: 200 }
      );
      return { practice, rows };
    };
    const count = openSample().rows.length;
    expect(count).toBeGreaterThan(3);
    const kinds = new Set<string>();
    for (let index = 0; index < count; index += 1) {
      const { practice, rows } = openSample();
      const { id, isCollection, kind, undo } = rows[index] as MoneyRow;
      if (isCollection) {
        expect(
          practice.call<Payment>("billing.payment.open", { payment: id })
            .canTakeBack
        ).toBe(true);
        practice.call("billing.collect.reverse", {
          payment: id,
          reason: "Yanlış",
        });
      } else if (undo === null) continue;
      else if (kind === "payment")
        practice.call("treasury.pay.reverse", {
          payment: id,
          reason: "Yanlış",
        });
      else
        practice.call("treasury.movement.reverse", {
          movement: id,
          reason: "Yanlış",
        });
      kinds.add(kind);
    }
    expect([...kinds]).toEqual(
      expect.arrayContaining(["collection", "expense"])
    );
  }
);

it("a mistake is taken back though the till no longer has the money", () => {
  const till = openTill();
  till.owe();
  const id = till.collect("cash");
  till.call("treasury.transfer", { from: "cash", amount: tl(550) });
  till.call("billing.collect.reverse", { payment: id, reason: "Yanlış" });
  expect(
    till
      .engine()
      .services.treasury.balances()
      .rows.find(({ account }) => account.kind === "cash")?.balance
  ).toBe(tl(-550));
});

it("is offered beside a done message for nothing else", () => {
  const folder = resolve(import.meta.dirname, "../../lib/react");
  const offered = readdirSync(folder, { recursive: true, encoding: "utf8" })
    .filter((file) => /\.tsx?$/u.test(file))
    .flatMap((file) =>
      readFileSync(resolve(folder, file), "utf8")
        // A debt's messages are said by one function (`say`), given the way back.
        .split(
          /action: \{\s+label: "Geri al"(?!,\s+onClick: \(\) => void act\(back\))|\bsay\(\w+, [^,;]+, async/u
        )
        .slice(1)
        .map((part) => /(?:call|run)\(\s*["`]([^"`]+)/u.exec(part)?.[1])
    );
  // `record` is an owner or an institution, `subject` a client or an animal.
  expect(offered.toSorted()).toEqual([
    "party.${record}:restore",
    "party.${subject}:restore",
    // A debt that comes from no work: taken away again, or what it was before the change.
    "party.charge.change",
    "party.charge.reverse",
    "plans.entitlement.restore",
    "plans.item.retreat",
    "plans.item:restore",
    "staff.employee:restore",
  ]);
});
