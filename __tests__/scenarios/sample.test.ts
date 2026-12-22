import { definePracticeProgram } from "@handijitcom/engine-practice-management";
import { describe, expect, it } from "vitest";

import { sampleOf } from "../../host/sample";
import { openPractice } from "../support/practice";

describe.each(["people", "animals"] as const)(
  "the host's sample of %s",
  (clients) => {
    it("fills every screen and is cleared without a trace", () => {
      const practice = openPractice({
        program: definePracticeProgram({
          id: "sample-test",
          name: "Sample Test",
          glyph: "program-frame",
          clients,
        }),
        sector: { sample: sampleOf(clients) },
      });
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
  }
);
