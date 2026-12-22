import { findText } from "@handijitcom/domain-privacy/testing";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

import { attach } from "../support/documents";
import { openPractice } from "../support/practice";

describe("a restored copy of the data", () => {
  it("has its people destroyed again before anyone looks", async () => {
    const clinic = openPractice();
    const [gone] = [clinic.client("Zeynep Karadağ"), clinic.client("Ali Can")];
    const path = join(clinic.directory, "yedek.db");
    clinic.request({ type: "copy-to", path });
    const { run } = clinic.call<{ run: string }>("retention.dispose", {
      reason: "request",
      items: [
        { subject: "party.contact", id: gone.contact_id, method: "delete" },
      ],
    });
    await vi.waitFor(() => {
      expect(
        clinic.call<{ finishedAt: string | null }>("retention.run.get", {
          id: run,
        }).finishedAt
      ).not.toBeNull();
    });
    clinic.request({ type: "replace-with", path });
    await vi.waitFor(() => {
      expect(clinic.list("party.client").total).toBe(1);
    });
    expect(findText(clinic.engine().data.db, "Karadağ")).toEqual([]);
  });

  it("is told again at the next start when the destruction was refused", () => {
    let isRefused = true;
    const asked: unknown[] = [];
    const clinic = openPractice({
      sector: {
        operations: () => ({
          "retention.repeat": (input) => {
            asked.push(input);
            return { ok: !isRefused };
          },
        }),
      },
    });
    const path = join(clinic.directory, "yedek.db");
    clinic.request({ type: "copy-to", path });
    try {
      clinic.request({ type: "replace-with", path });
    } catch {
      // The restore itself is done; what follows it is owed.
    }
    expect(asked).toHaveLength(1);
    isRefused = false;
    clinic.restart();
    expect(asked).toHaveLength(2);
    clinic.restart();
    expect(asked).toHaveLength(2);
  });

  it("names the files its documents need, each as the user knows it", () => {
    const clinic = openPractice();
    attach(clinic, clinic.client("Zeynep").id, "Röntgen");
    expect(JSON.stringify(clinic.request({ type: "attachments" }))).toContain(
      `${"a".repeat(64)}.jpg`
    );
  });
});
