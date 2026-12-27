// A page whose read is refused never opens: the data process answers each read the records' pages and
// drawers wait for, over the sample, and again once everything that can be cancelled is.
import {
  ALL_RECORDS,
  definePracticeProgram,
} from "@handijitcom/engine-practice-management";
import { expect, test } from "vitest";

import { sampleOf } from "../host/sample";
import { openPractice } from "./support/practice";
import type { Row } from "./support/practice";

/** What the page or the drawer of a record reads, with the name the record is asked by. */
const PAGES = [
  ["encounters.encounter", "encounters.get", "encounter"],
  ["encounters.encounter", "billing.encounter.debt", "encounter"],
  ["calendar.appointment", "calendar.open", "appointment"],
  ["calendar.appointment", "billing.stay.debt", "appointment"],
  ["reception.visit", "billing.reception.debt", "visit"],
  ["plans.plan", "plans.revisions", "plan"],
  ["billing.invoice", "billing.invoice.open", "invoice"],
  ["billing.charge", "billing.charge.open", "charge"],
  ["billing.payment", "billing.payment.open", "payment"],
  ["labwork.order", "labwork.open", "order"],
  ["stock.receipt", "stock.receive.open", "receipt"],
  ["catalog.product", "stock.item.view", "product"],
  ["forms.response", "forms.response.get", "id"],
  ["forms.template", "forms.template.fields.get", "id"],
  ["forms.template", "forms.profile.get", "template"],
] as const;
/** What a file's page reads of it, an animal's and its owner's too. */
const FILE_READS = [
  "party.open",
  "party.duplicates.merged",
  "party.timeline",
  "consent.state",
  "messaging.recipient",
] as const;
const REASON = "Yanlış yazıldı";
/** What takes a record back or gives it up. */
const ENDS = [
  ["billing.invoice", "billing.invoice.cancel", "invoice"],
  ["billing.payment", "billing.collect.reverse", "payment"],
  ["billing.charge", "billing.charge.cancel", "charge"],
  ["encounters.encounter", "encounters.reopen", "encounter"],
  ["encounters.encounter", "encounters.cancel", "encounter"],
  ["reception.visit", "reception.left", "visit"],
  ["labwork.order", "labwork.cancel", "order"],
  ["stock.usage", "stock.consume.reverse", "usage"],
  ["stock.receipt", "stock.receive.reverse", "receipt"],
  ["plans.plan", "plans.revise", "plan"],
] as const;

test.each(["people", "animals"] as const)(
  "the reads of a practice of %s are answered whatever became of the record",
  (clients) => {
    const program = definePracticeProgram({
      id: "reads-test",
      name: "Reads Test",
      glyph: "program-frame",
      clients,
      hasGroups: true,
    });
    const practice = openPractice({
      program,
      sector: { sample: sampleOf({ clients }) },
    });
    practice.call("sample.load");
    const files = clients === "animals" ? "party.animal" : "party.client";
    /** The answers of the forms have a list of their own. */
    const every = (channel: string): readonly { readonly id: string }[] =>
      channel === "forms.response"
        ? every(files).flatMap(
            ({ id }) =>
              practice.call<{ rows: { id: string }[] }>("forms.response.list", {
                client: id,
              }).rows
          )
        : practice.list(channel, { limit: 200 }).rows;
    /** The answer is a value, never a refusal. */
    const isAnswered = (channel: string, input: unknown): boolean => {
      try {
        practice.call(channel, input);
        return true;
      } catch {
        return false;
      }
    };
    // What the sample has not: an invoice that was issued, and a debt in instalments.
    const [client, service] = [every(files)[0], every("services.service")[0]];
    const owed = (): string =>
      practice.call<{ id: string }>("billing.charge.add", {
        client: client?.id,
        product: service?.id,
        price: 100_000,
      }).id;
    const { accountId: account } = practice.file(client?.id as string);
    const draft = practice.call<Row>("billing.invoice.draft", {
      account,
      charges: [owed()],
    });
    practice.call("billing.invoice.issue", {
      invoice: draft.id,
      version: draft.version,
    });
    const instalments = practice.call<{ id: string }>("billing.plan.create", {
      client: client?.id,
      charges: [owed()],
      downPayment: 0,
      count: 2,
      firstDue: "2027-01-22",
    }).id;
    const readAll = (): void => {
      const reads: [string, unknown][] = [
        ["billing.plan.open", { plan: instalments }],
        ...PAGES.flatMap(([record, channel, key]) =>
          every(record).map(({ id }): [string, unknown] => [
            channel,
            { [key]: id },
          ])
        ),
        ...every(files).flatMap(({ id }) =>
          FILE_READS.map((channel): [string, unknown] => [
            channel,
            { client: id },
          ])
        ),
        ...ALL_RECORDS.flatMap(({ channel }) =>
          every(channel ?? "").map(({ id }): [string, unknown] => [
            `${channel ?? ""}:get`,
            id,
          ])
        ),
      ];
      expect(new Set(reads.map(([channel]) => channel)).size).toBeGreaterThan(
        40
      );
      expect(
        reads.filter(([channel, input]) => !isAnswered(channel, input))
      ).toEqual([]);
    };
    readAll();
    practice.call("billing.plan.cancel", { plan: instalments, reason: REASON });
    const ended: string[] = ENDS.filter(
      ([record, channel, key]) =>
        every(record).filter(({ id }) =>
          isAnswered(channel, { [key]: id, reason: REASON })
        ).length > 0
    ).map(([, channel]) => channel);
    for (const { id } of every("calendar.appointment"))
      if (
        isAnswered("calendar.cancel", {
          appointment: id,
          reason: REASON,
          by: "client",
        })
      )
        ended.push("calendar.cancel");
    expect(new Set(ended).size).toBeGreaterThan(9);
    readAll();
  },
  120_000
);
