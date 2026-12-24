import {
  ALL_RECORDS,
  definePracticeProgram,
} from "@handijitcom/engine-practice-management";
import { describe, expect, it } from "vitest";

import { sampleOf } from "../../host/sample";
import { openPractice } from "../support/practice";
import type { Practice } from "../support/practice";

const open = (clients: "animals" | "people"): Practice =>
  openPractice({
    program: definePracticeProgram({
      id: "sample-test",
      name: "Sample Test",
      glyph: "program-frame",
      clients,
    }),
    sector: { sample: sampleOf({ clients }) },
  });

describe.each(["people", "animals"] as const)(
  "the host's sample of %s",
  (clients) => {
    it("fills every screen and is cleared without a trace", () => {
      const practice = open(clients);
      const files = clients === "animals" ? "party.animal" : "party.client";
      practice.call("sample.load");
      expect(practice.list(files).total).toBeGreaterThan(2);
      expect(
        practice.call<{ rows: object[] }>("forms.response.open", { limit: 5 })
      ).toMatchObject({ total: 1, rows: [{ name: "Başvuru formu" }] });
      // The day is as the coming night would find it, and a night later still goes whole.
      const calls = (): number =>
        practice.call<{ total: number }>("followups.list", { view: "due" })
          .total;
      const called = calls();
      expect(called).toBeGreaterThan(0);
      expect(practice.call("followups.scan")).toMatchObject({ added: 0 });
      practice.call("shell.day.start");
      expect(calls()).toBe(called);
      practice.later(40);
      practice.call("shell.day.start");
      expect(calls()).toBeGreaterThan(called);
      practice.call("sample.clear");
      expect(calls()).toBe(0);
      expect(
        practice
          .engine()
          .data.db.prepare("SELECT COUNT(*) AS n FROM reminder_followup")
          .get()
      ).toEqual({ n: 0 });
      for (const channel of [
        files,
        "services.service",
        "staff.employee",
        "forms.template",
        "party.institution",
        "calendar.appointment",
        "calendar.waitlist",
        "encounters.encounter",
        "plans.plan",
        "billing.charge",
        "billing.payment",
        "catalog.product",
        "stock.receipt",
        "stock.usage",
        "labwork.order",
        "reception.visit",
      ])
        expect(practice.list(channel).total, channel).toBe(0);
    });

    it("a year of nights later leaves the file as it was before", () => {
      const practice = open(clients);
      const { db } = practice.engine().data;
      /** Every row of every table but the journal, which forgets nothing. */
      const file = (): Record<string, unknown> =>
        Object.fromEntries(
          (
            db
              .prepare(
                "SELECT name FROM sqlite_schema WHERE type = 'table' AND name <> 'data_journal' AND name NOT LIKE '%fts%'"
              )
              .all() as { name: string }[]
          ).map(({ name }) => [
            name,
            db
              .prepare(`SELECT * FROM "${name}"`)
              .all()
              .map((row) => ({
                ...(row as object),
                updated_at: null,
                version: null,
              })),
          ])
        );
      practice.call("shell.day.start");
      const before = file();
      practice.call("sample.load");
      for (let month = 0; month < 12; month += 1) {
        practice.later(30);
        practice.call("shell.day.start");
      }
      practice.call("sample.clear");
      expect(file()).toEqual(before);
    });

    it("writes a copy of any record, or refuses it in a sentence", () => {
      const practice = open(clients);
      practice.call("sample.load");
      const { operations, ops } = practice.engine();
      let copied = 0;
      for (const { channel, fields, module } of ALL_RECORDS) {
        if (channel === undefined || !operations.isModuleOn(module)) continue;
        const save = ops[`${channel}:save`];
        if (save === undefined || ops[`${channel}:list`] === undefined)
          continue;
        for (const row of practice.list(channel, { limit: 30 }).rows) {
          const values = Object.fromEntries(
            Object.entries(fields)
              .filter(([, { readOnly }]) => readOnly !== true)
              .map(([name]) => [name, row[name]])
          );
          const said = save({ ...values, id: null, version: null }) as {
            ok: boolean;
            message?: string;
          };
          expect(
            said.ok || (said.message as string).length > 10,
            `${channel}: ${String(said.message)}`
          ).toBe(true);
          copied += 1;
        }
      }
      expect(copied).toBeGreaterThan(30);
    });
  }
);
