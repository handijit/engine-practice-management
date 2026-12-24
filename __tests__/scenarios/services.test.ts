import { describe, expect, it } from "vitest";

import { attach, note } from "../support/documents";
import { DAY, openPractice, tl, versionOf } from "../support/practice";
import type { Practice, Row, Values } from "../support/practice";

/** A service's price as the card keeps it: at 1/10 000 of a lira. */
const price = (lira: number): number => lira * 10_000;

const service = (clinic: Practice, name: string, more: Values = {}): Row =>
  clinic.add("services.service", {
    name,
    sale_price: price(1000),
    vat_rate: 1000,
    ...more,
  });
type Resolved = {
  price: number;
  source: string;
  institutionShare: number;
  clientShare: number;
  isExcluded: boolean;
};
const resolve = (
  clinic: Practice,
  of: Row,
  institution: Row | null = null,
  date = DAY
): Resolved =>
  clinic.call<Resolved>("services.price.resolve", {
    service: of.id,
    institution: institution?.["account_id"] ?? null,
    date,
  });

describe("a service", () => {
  it("keeps its time, its papers and what the doctor wrote about its risks", () => {
    const clinic = openPractice();
    const branch = clinic.add("staff.skill", { name: "Cerrahi" });
    const made = service(clinic, "Diş çekimi", {
      duration: 45,
      prep_time: 10,
      discipline: branch.id,
      checklist: [{ title: "Röntgen" }],
      consent_risks: "Kanama",
    });
    expect(made).toMatchObject({
      duration: 45,
      prep_time: 10,
      discipline: branch.id,
      checklist: [{ title: "Röntgen" }],
      consent_risks: "Kanama",
      active: true,
    });
    const plain = service(clinic, "Muayene");
    expect(plain).toMatchObject({
      duration: 30,
      discipline: null,
      consent_risks: null,
    });
    const list = (filters: Values) =>
      clinic
        .list("services.service", { filters })
        .rows.map((row) => row["name"]);
    expect(list({})).toEqual(["Diş çekimi", "Muayene"]);
    expect(list({ discipline: [branch.id] })).toEqual(["Diş çekimi"]);
    expect(
      clinic.change("services.service", made, { duration: 60 })["checklist"]
    ).toEqual([{ title: "Röntgen", without_file: false }]);
  });

  it("sold in a package, priced in a list or named by a rule is not removed", () => {
    const clinic = openPractice();
    const institution = clinic.institution("Güven Sigorta");
    const [packed, listed, ruled, free] = [
      service(clinic, "Seans"),
      service(clinic, "Kontrol"),
      service(clinic, "Tahlil"),
      service(clinic, "Rapor"),
    ];
    const bundle = clinic.add("services.package", {
      name: "10 seans",
      service: packed.id,
      sessions: 10,
      sale_price: price(8000),
      vat_rate: 1000,
    });
    expect(bundle).toMatchObject({
      service: packed.id,
      sessions: 10,
      valid_days: null,
    });
    clinic.add("services.price-list", {
      name: "2026",
      institution: institution["account_id"],
      lines: [{ service: listed.id, price: price(500) }],
    });
    clinic.add("services.coverage-rule", {
      institution: institution["account_id"],
      service: ruled.id,
      share_kind: "excluded",
    });
    for (const row of [packed, listed, ruled])
      expect(clinic.refusal("services.service:remove", versionOf(row))).toBe(
        "BLOCKED"
      );
    clinic.call("services.service:remove", versionOf(free));
    clinic.call("services.package:remove", versionOf(bundle));
    clinic.call(
      "services.service:remove",
      versionOf(clinic.get("services.service", packed.id))
    );
    expect(clinic.list("services.service").total).toBe(2);
    expect(clinic.list("services.package").total).toBe(0);
  });

  it("is brought back with its price, and a package only while its service is there", () => {
    const clinic = openPractice();
    const packed = service(clinic, "Seans", { duration: 45 });
    const bundle = clinic.add("services.package", {
      name: "10 seans",
      service: packed.id,
      sessions: 10,
      sale_price: price(8000),
      vat_rate: 1000,
    });
    /** What the list offers after a removal: the row, one version on. */
    const gone = (channel: string, row: Row) => {
      clinic.call(`${channel}:remove`, versionOf(row));
      return { id: row.id, version: row.version + 1 };
    };
    const bundleAway = gone("services.package", bundle);
    const serviceAway = gone("services.service", packed);
    expect(clinic.refusal("services.package:restore", bundleAway)).toBe(
      "CONFLICT"
    );
    clinic.call("services.service:restore", serviceAway);
    clinic.call("services.package:restore", bundleAway);
    expect(clinic.get("services.service", packed.id)).toMatchObject({
      name: "Seans",
      duration: 45,
      sale_price: packed["sale_price"],
    });
    expect(clinic.get("services.package", bundle.id)).toMatchObject({
      service: packed.id,
      sessions: 10,
    });
  });

  it("a price list is brought back without a service removed meanwhile", () => {
    const clinic = openPractice();
    const institution = clinic.institution("Güven Sigorta");
    const [visit, other] = [
      service(clinic, "Muayene"),
      service(clinic, "Kontrol"),
    ];
    const list = clinic.add("services.price-list", {
      name: "2026",
      institution: institution["account_id"],
      lines: [
        { service: visit.id, price: price(850) },
        { service: other.id, price: price(400) },
      ],
    });
    clinic.call("services.price-list:remove", versionOf(list));
    clinic.call("services.service:remove", versionOf(other));
    clinic.call("services.price-list:restore", {
      id: list.id,
      version: list.version + 1,
    });
    expect(clinic.get("services.price-list", list.id)).toMatchObject({
      name: "2026",
      line_count: 1,
      lines: [{ service: visit.id, price: price(850) }],
    });
    expect(resolve(clinic, visit, institution).price).toBe(tl(850));
  });

  it("says which of its papers the file has, and which one ran out", () => {
    const clinic = openPractice();
    const made = service(clinic, "Ameliyat", {
      checklist: [{ title: "Onam" }, { title: "Tahlil" }, { title: "Rapor" }],
    });
    const client = clinic.client("Zeynep");
    attach(clinic, client.id, "İmzalı onam", { category: "onam" });
    attach(clinic, client.id, "Kan", {
      category: "Tahlil",
      expiresOn: "2026-12-01",
    });
    expect(
      clinic.call("services.checklist", { service: made.id, client: client.id })
    ).toEqual({
      items: [
        {
          title: "Onam",
          isThere: true,
          lacksFile: false,
          isExpired: false,
          lacks: [],
        },
        {
          title: "Tahlil",
          isThere: true,
          lacksFile: false,
          isExpired: true,
          lacks: [],
        },
        {
          title: "Rapor",
          isThere: false,
          lacksFile: false,
          isExpired: false,
          lacks: [],
        },
      ],
    });
    expect(
      clinic.refusal("services.checklist", {
        service: client.id,
        client: client.id,
      })
    ).toBe("NOT_FOUND");
  });

  it("takes a paper by its file, or by its number and last day where the service says so", () => {
    const clinic = openPractice();
    const titles = ["Rapor", "Sevk", "Poliçe", "Sigorta", "Pasaport"];
    const made = service(clinic, "Ameliyat", {
      checklist: [
        { title: "Veli izni" },
        ...titles.map((title) => ({ title, without_file: true })),
        { title: "Tahlil", without_file: true },
      ],
    });
    const client = clinic.client("Zeynep");
    const both = { number: "12", expiresOn: "2027-06-01" };
    note(clinic, client.id, "Veli izni", both);
    note(clinic, client.id, "Rapor", both);
    note(clinic, client.id, "Sevk", { expiresOn: "2027-06-01" });
    note(clinic, client.id, "Poliçe", { number: "12" });
    note(clinic, client.id, "Sigorta");
    // Of two written for one paper, the one nearer to being whole counts.
    note(clinic, client.id, "Sevk");
    attach(clinic, client.id, "Kan", { category: "Tahlil" });
    const items = () =>
      clinic.call<{ items: Row[] }>("services.checklist", {
        service: made.id,
        client: client.id,
      }).items;
    const missing = { isThere: false, isExpired: false };
    const there = {
      isThere: true,
      isExpired: false,
      lacksFile: false,
      lacks: [],
    };
    expect(items()).toEqual([
      { title: "Veli izni", ...missing, lacksFile: true, lacks: [] },
      { title: "Rapor", ...there },
      { title: "Sevk", ...missing, lacksFile: false, lacks: ["Belge no"] },
      {
        title: "Poliçe",
        ...missing,
        lacksFile: false,
        lacks: ["Son geçerlilik tarihi"],
      },
      {
        title: "Sigorta",
        ...missing,
        lacksFile: false,
        lacks: ["Belge no", "Son geçerlilik tarihi"],
      },
      // Nothing is written of it yet: the paper itself is missing, not a field of one.
      { title: "Pasaport", ...missing, lacksFile: false, lacks: [] },
      { title: "Tahlil", ...there },
    ]);
    // A list written by 1.0.0 is bare titles: every one of its papers needs its file.
    clinic
      .engine()
      .data.db.prepare(
        "UPDATE practice_service SET checklist_json = ? WHERE id = ?"
      )
      .run(JSON.stringify(["Rapor"]), made.id);
    expect(items()).toEqual([
      { title: "Rapor", ...missing, lacksFile: true, lacks: [] },
    ]);
    expect(clinic.get("services.service", made.id)["checklist"]).toEqual([
      { title: "Rapor", without_file: false },
    ]);
  });
});

describe("S03: what an institution pays", () => {
  it("70 % of one, nothing of another; the two shares are the price", () => {
    const clinic = openPractice();
    const institution = clinic.institution("Güven Sigorta");
    const [visit, extra, fixed] = [
      service(clinic, "Muayene"),
      service(clinic, "Estetik", { sale_price: price(300) }),
      service(clinic, "Küçük iş", { sale_price: price(50) }),
    ];
    const rule = (values: Values): Row =>
      clinic.add("services.coverage-rule", {
        institution: institution["account_id"],
        ...values,
      });
    const general = rule({ rate: 7000 });
    rule({ service: extra.id, share_kind: "excluded" });
    rule({ service: fixed.id, share_kind: "fixed", amount: tl(80) });
    expect(resolve(clinic, visit, institution)).toMatchObject({
      price: tl(1000),
      institutionShare: tl(700),
      clientShare: tl(300),
      isExcluded: false,
    });
    expect(resolve(clinic, extra, institution)).toMatchObject({
      institutionShare: 0,
      clientShare: tl(300),
      isExcluded: true,
    });
    // It never pays more than the price.
    expect(resolve(clinic, fixed, institution)).toMatchObject({
      institutionShare: tl(50),
      clientShare: 0,
    });
    expect(resolve(clinic, visit)).toMatchObject({
      institutionShare: 0,
      clientShare: tl(1000),
    });
    const refused = (values: Values) =>
      clinic.refusal("services.coverage-rule:save", {
        institution: institution["account_id"],
        ...values,
      });
    expect(refused({ rate: 5000 })).toBe("CONFLICT");
    expect(refused({ service: visit.id })).toBe("INVALID");
    expect(refused({ service: visit.id, share_kind: "fixed" })).toBe("INVALID");
    expect(
      clinic.change("services.coverage-rule", general, { rate: 3333 })["rate"]
    ).toBe(3333);
    // The kuruş left over is the client's.
    const odd = service(clinic, "Kuruşlu", { sale_price: price(0.1) });
    const { institutionShare, clientShare } = resolve(clinic, odd, institution);
    expect(institutionShare + clientShare).toBe(10);
    expect(
      clinic.list("services.coverage-rule", {
        filters: { institution: [institution["account_id"]] },
      }).total
    ).toBe(3);
  });

  it("its own prices count on their days, the one that began last first", () => {
    const clinic = openPractice();
    const institution = clinic.institution("Güven Sigorta");
    const [visit, other] = [
      service(clinic, "Muayene"),
      service(clinic, "Kontrol"),
    ];
    const list = (name: string, from: string | null, lira: number): Row =>
      clinic.add("services.price-list", {
        name,
        institution: institution["account_id"],
        valid_from: from,
        lines: [{ service: visit.id, price: price(lira) }],
      });
    const standing = list("Genel", null, 900);
    list("Aralık", "2026-12-01", 800);
    expect(resolve(clinic, visit, institution)).toMatchObject({
      price: tl(800),
      source: "price_list",
    });
    expect(resolve(clinic, visit, institution, "2026-11-01").price).toBe(
      tl(900)
    );
    expect(resolve(clinic, other, institution)).toMatchObject({
      price: tl(1000),
      source: "card",
    });
    expect(resolve(clinic, visit)).toMatchObject({ source: "card" });

    const changed = clinic.change("services.price-list", standing, {
      lines: [
        { service: visit.id, price: price(850) },
        { service: other.id, price: price(400) },
      ],
      valid_to: "2026-11-30",
    });
    expect(changed).toMatchObject({ line_count: 2, valid_to: "2026-11-30" });
    const fewer = clinic.change("services.price-list", changed, {
      lines: [{ service: other.id, price: price(400) }],
    });
    expect(fewer["lines"]).toEqual([{ service: other.id, price: price(400) }]);
    const refused = (values: Values) =>
      clinic.refusal("services.price-list:save", {
        ...versionOf(fewer),
        ...values,
      });
    expect(
      refused({
        lines: [
          { service: visit.id, price: 1 },
          { service: visit.id, price: 2 },
        ],
      })
    ).toBe("INVALID");
    expect(refused({ valid_from: "2027-01-01" })).toBe("INVALID");
    clinic.call("services.price-list:remove", versionOf(fewer));
    expect(
      clinic.list("services.price-list", { search: "güven" }).rows
    ).toHaveLength(1);
    expect(
      clinic.refusal("services.price.resolve", {
        service: institution.id,
        date: DAY,
      })
    ).toBe("NOT_FOUND");
  });
});
