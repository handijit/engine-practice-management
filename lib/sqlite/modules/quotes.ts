import type { Kurus, Price4, Qty4 } from "@handijitcom/decimal";
import type { CommercialDocument } from "@handijitcom/domain-commercial-document";
import { documentRecordService } from "@handijitcom/domain-commercial-document/sqlite";
import type { RecordService } from "@handijitcom/engine-kit";
import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import type { QUOTE_DECISIONS } from "@handijitcom/engine-practice-management";
import {
  practiceError,
  PRACTICE_RECORD_TYPES,
  QUOTE,
} from "@handijitcom/engine-practice-management";
import { z } from "zod";

import { needFile } from "../client";
import { day, id, noteOf, optionalText } from "../input";
import { cardOf } from "../names";
import { paperDiscount } from "../paper-discount";
import { itemBase } from "../plans";
import type { PracticePlans } from "../plans";
import type { PracticeWorld } from "../world";

const QUOTE_TYPE = "quote";
const { plan: PLAN_TYPE } = PRACTICE_RECORD_TYPES;

type Decision = (typeof QUOTE_DECISIONS)[number]["value"];
/** What the documents call each decision (`decisionOf`, the other way round). */
const OUTCOME_OF = {
  waiting: "waiting",
  accepted: "accepted",
  rejected: "rejected",
  replaced: "lost",
  expired: "expired",
} as const satisfies Readonly<Record<Decision, string>>;

/** Opens the quotes' own number series in a new file. */
const ensureQuoteSeries = ({
  services: { documents },
}: Pick<PracticeWorld, "services">): void => {
  if (documents.series.list({ documentType: QUOTE_TYPE }).length === 0)
    documents.series.create({
      documentType: QUOTE_TYPE,
      prefix: "TKL",
      name: "Teklif",
      eDocumentType: null,
      isDefault: true,
    });
};

/** A service on paper with where it is done: "Kompozit dolgu (36, MO)". */
const nameOnPaper = (name: string, attributes: string): string => {
  const { area, detail } = JSON.parse(attributes) as {
    readonly area?: string;
    readonly detail?: string;
  };
  const place = [area, detail].filter(Boolean).join(", ");
  return place === "" ? name : `${name} (${place})`;
};

/** `quotes`: a plan's items on paper, priced and good until a day. */
const quotesModule = (
  world: PracticeWorld,
  plans: PracticePlans
): OperationTable => {
  const { bridge, clock, hooks, operations, outputs, services } = world;
  const { documents } = services;

  const need = (quote: string): CommercialDocument => {
    const document = documents.get(quote);
    if (document?.type !== QUOTE_TYPE)
      throw practiceError("NOT_FOUND", "Teklif bulunamadı.");
    return document;
  };
  const planOf = ({ origin }: Pick<CommercialDocument, "origin">) =>
    plans.plan((origin as { id: string }).id);
  /** Quotes of a plan nobody has answered yet. */
  const openOf = (plan: string) =>
    documents
      .list({
        types: [QUOTE_TYPE],
        origin: { type: PLAN_TYPE, id: plan },
        limit: 200,
      })
      .rows.filter(({ status }) => status === "final");

  const decisionOf = ({
    outcome,
    validUntil,
  }: Pick<CommercialDocument, "outcome" | "validUntil">): string =>
    outcome === "lost"
      ? "replaced"
      : (outcome ??
        ((validUntil as string) < clock.today() ? "expired" : "waiting"));

  const refuse = (): never => {
    throw practiceError(
      "WRONG_STATUS",
      "Verilmiş teklif değişmez; plandan yeni teklif hazırlayın."
    );
  };
  const record = {
    ...documentRecordService(documents, {
      types: [QUOTE_TYPE],
      origin: { type: PLAN_TYPE, field: "plan", filter: "plan" },
      row: (document) => {
        const plan = planOf(document);
        return {
          client: plan.client_id,
          revision: plan.revision,
          decision: decisionOf(document),
        };
      },
      filters: {
        decision: {
          query: (value) => ({
            outcome: (value as readonly string[]).map(
              (decision) => OUTCOME_OF[decision as Decision]
            ),
            asOf: clock.today(),
          }),
        },
      },
    }),
    save: refuse,
    remove: refuse,
    restore: refuse,
  };
  // What the client decides, item by item or by the paper, answers the quote.
  hooks.events.on("practice.plan.decided", ({ planId, items }) => {
    if (items.every(({ decision }) => decision === "undecided")) return;
    const isAccepted = items.some(({ decision }) => decision === "accepted");
    for (const quote of openOf(planId))
      documents.setOutcome(quote.id, isAccepted ? "accepted" : "rejected");
  });

  return {
    ...bridge(QUOTE, record as unknown as RecordService),
    ...operationTable(operations, "quotes", {
      "quotes.fromPlan": operation({
        input: z.object({ plan: id, validUntil: day, note: optionalText }),
        write: true,
        run: ({ plan: planId, validUntil, note }) => {
          const plan = plans.needCurrent(planId);
          if (validUntil < clock.today())
            throw practiceError(
              "INVALID",
              "Geçerlilik bugünden önce olamaz.",
              "validUntil"
            );
          const items = plans
            .itemsOf(planId)
            .filter(({ status }) => status === "planned");
          if (items.length === 0)
            throw practiceError(
              "WRONG_STATUS",
              "Planda karar bekleyen kalem yok."
            );
          for (const { id: older } of openOf(planId))
            documents.setOutcome(older, "lost", "Yeni teklif hazırlandı.");
          const documentDiscount = paperDiscount(
            items.map((item) => ({
              base: itemBase(item),
              whole: item.whole_discount ?? 0,
              rate: plan.discount_rate,
            }))
          );
          const draft = documents.createDraft({
            type: QUOTE_TYPE,
            documentDiscount,
            date: clock.today(),
            validUntil,
            accountId: needFile(world, plan.client_id).account_id,
            pricesIncludeVat: true,
            origin: { type: PLAN_TYPE, id: planId },
            note: noteOf(note),
            lines: items.map((item) => {
              const card = cardOf(world, item.service_id);
              return {
                item: { type: "product.product", id: item.service_id },
                description: nameOnPaper(card.name, item.attributes_json),
                unitCode: "C62",
                quantity: (item.quantity * 10_000) as Qty4,
                unitPrice: (item.unit_price * 100) as Price4,
                discountAmount: (documentDiscount === null
                  ? item.discount
                  : item.discount - (item.whole_discount as number)) as Kurus,
                vatRate: card.vat.sale.rate,
                origin: { type: PRACTICE_RECORD_TYPES.planItem, id: item.id },
              };
            }),
          });
          const quote = documents.finalize(draft.id, draft.version);
          if (plan.status === "draft") plans.present(planId);
          outputs.render({ output: "quote", record: quote.id });
          return { id: quote.id, number: quote.number };
        },
      }),
      /** Everything the paper offers is accepted; a part of it is decided on the plan. */
      "quotes.accept": operation({
        input: z.object({ quote: id }),
        write: true,
        run: ({ quote }) => {
          const document = need(quote);
          if (decisionOf(document) !== "waiting")
            throw practiceError(
              "WRONG_STATUS",
              "Bu teklifin kararı verilmiş ya da süresi geçmiş."
            );
          const { id: plan } = planOf(document);
          const waiting = plans
            .itemsOf(plan)
            .filter(({ status }) => status === "planned");
          plans.decide(
            plan,
            waiting.map((item) => ({ item: item.id, decision: "accepted" }))
          );
          return { plan };
        },
      }),
    }),
  };
};

export { ensureQuoteSeries, quotesModule };
