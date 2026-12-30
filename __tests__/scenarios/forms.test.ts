import { findText } from "@handijitcom/domain-privacy/testing";
import { describe, expect, it } from "vitest";

import { DAY, openPractice, versionOf } from "../support/practice";
import type { Practice, Row, Values } from "../support/practice";

const scale = (code: string, label: string) => ({
  kind: "scale",
  code,
  label,
  min: 0,
  max: 3,
});
const FIELDS = [
  scale("uyku", "Uyku"),
  scale("istah", "İştah"),
  { kind: "yes_no", code: "agri", label: "Ağrı var mı?" },
  { kind: "text", code: "not", label: "Not" },
  { kind: "photo", code: "foto", label: "Fotoğraf" },
  {
    kind: "choice",
    code: "taraf",
    label: "Taraf",
    options: [
      { code: "sag", label: "Sağ" },
      { code: "sol", label: "Sol" },
    ],
    multiple: true,
  },
];

const template = (clinic: Practice, name: string, more: Values = {}): Row => {
  const { id } = clinic.call<{ id: string }>("forms.template.fields.save", {
    code: name,
    name,
    kind: "scale",
    fields: FIELDS,
    ...more,
  });
  const made = clinic.get("forms.template", id);
  clinic.call("forms.template.publish", versionOf(made));
  return clinic.get("forms.template", id);
};
const start = (clinic: Practice, form: Row, client: Row): string =>
  clinic.call<string>("forms.response.start", {
    template: form.id,
    owner: { type: "practice.client", id: client.id },
    target: { type: "practice.client", id: client.id },
  });
const answer = (clinic: Practice, id: string, values: Values) =>
  clinic.call<{ version: number }>("forms.response.answer", {
    id,
    version: clinic.call<{ response: Row }>("forms.response.get", { id })
      .response.version,
    values,
  });
const scoresOf = (clinic: Practice, response: string) =>
  clinic.call<{ scores: Values[] }>("forms.response.get", { id: response })
    .scores;

describe("a scale", () => {
  it("is made for a branch, published and scored by its own formula", () => {
    const clinic = openPractice();
    const branch = clinic.add("staff.skill", { name: "Psikoloji" });
    const made = template(clinic, "Ölçek");
    const form = clinic.change("forms.template", made, {
      discipline: branch.id,
    });
    expect(form).toMatchObject({ discipline: branch.id, revision_no: 1 });
    expect(clinic.list("forms.template").rows[0]?.["discipline"]).toBe(
      branch.id
    );
    expect(
      clinic.change("forms.template", form, { name: "Ölçek 1" })["discipline"]
    ).toBe(branch.id);

    const profile = { template: form.id, version: null, requiredAtClose: true };
    expect(clinic.call("forms.profile.get", { template: form.id })).toEqual({
      version: null,
      requiredAtClose: false,
      scores: [],
    });
    expect(
      clinic.refusal("forms.profile.save", {
        ...profile,
        scores: [{ name: "Toplam", formula: "uyku + yok" }],
      })
    ).toBe("INVALID");
    const scores = [
      { name: "Toplam", formula: "uyku + istah + agri" },
      { name: "Sıfıra bölünür", formula: "10 / (uyku - uyku)" },
      { name: "Yön", formula: 'EĞER(taraf = "sag"; 1; 0)' },
    ];
    const saved = clinic.call<{ version: number }>("forms.profile.save", {
      ...profile,
      scores,
    });
    clinic.call("forms.profile.save", {
      ...profile,
      version: saved.version,
      scores,
    });
    expect(
      clinic.call("forms.profile.get", { template: form.id })
    ).toMatchObject({ requiredAtClose: true, scores });
    expect(
      clinic.refusal("forms.profile.save", {
        ...profile,
        template: branch.id,
        scores: [],
      })
    ).toBe("NOT_FOUND");

    const client = clinic.client("Zeynep");
    const response = start(clinic, form, client);
    answer(clinic, response, { uyku: 2, agri: true });
    expect(scoresOf(clinic, response)[0]).toEqual({
      name: "Toplam",
      value: null,
      missing: ["İştah"],
      problem: null,
    });
    answer(clinic, response, { uyku: 2, istah: 3, agri: true, taraf: ["sag"] });
    const [total, zero, side] = scoresOf(clinic, response);
    expect(total).toMatchObject({ value: 600, missing: [] });
    expect(zero).toMatchObject({
      value: null,
      problem: expect.any(String) as unknown,
    });
    expect(side).toMatchObject({ value: 100 });

    // Only what was completed is summed up for the person, with nothing said of it.
    const plain = start(clinic, template(clinic, "Not kâğıdı"), client);
    const finish = (of: string): void => {
      const { version } = clinic.call<{ response: Row }>("forms.response.get", {
        id: of,
      }).response;
      clinic.call("forms.response.complete", { id: of, version });
    };
    const summary = { output: "scale-summary", record: client.id };
    expect(clinic.refusal("outputs.render", summary)).toBe("NOT_FOUND");
    answer(clinic, plain, { uyku: 1, istah: 1, agri: true });
    finish(plain);
    finish(response);
    const { rows } = clinic.call<{ rows: Values[] }>("forms.scores", {
      client: client.id,
    });
    expect(rows).toMatchObject([{ id: response, name: "Ölçek" }]);
    const paper = JSON.stringify(clinic.call("outputs.render", summary));
    for (const text of ["ÖLÇEK SONUÇ ÖZETİ", "Toplam", ">6<", "Zeynep"])
      expect(paper.toLocaleUpperCase("tr")).toContain(
        text.toLocaleUpperCase("tr")
      );

    // A question added later: the old answers keep the version they were given on.
    const draft = clinic.call<{ version: number; fields: Values[] }>(
      "forms.template.fields.get",
      { id: form.id }
    );
    clinic.call("forms.template.fields.save", {
      id: form.id,
      version: draft.version,
      fields: [...draft.fields, scale("enerji", "Enerji")],
    });
    clinic.call("forms.profile.save", {
      ...profile,
      version: saved.version,
      scores: [{ name: "Enerji", formula: "enerji" }],
    });
    expect(scoresOf(clinic, response)[0]).toMatchObject({
      value: null,
      problem: expect.stringContaining("sürüm") as unknown,
    });
  });

  it("stands in the client's history, holds the file and is taken back", () => {
    const clinic = openPractice();
    const form = template(clinic, "Öykü");
    const client = clinic.client("Zeynep");
    const response = start(clinic, form, client);
    const list = (more: Values = {}) =>
      clinic.call<{ rows: Row[] }>("forms.response.list", {
        client: client.id,
        ...more,
      }).rows;
    expect(list()).toHaveLength(1);
    expect(list({ template: form.id })).toHaveLength(1);
    const timeline = () =>
      clinic.call<{ rows: Values[] }>("party.timeline", {
        client: client.id,
        kinds: ["form"],
      }).rows;
    expect(timeline()).toMatchObject([
      { id: response, title: "Öykü", detail: "open" },
    ]);
    const { forms } = clinic.engine().services;
    answer(clinic, response, { uyku: 1 });
    const { version } = list()[0] as Row;
    forms.responses.complete(response as never, version);
    expect(timeline()).toMatchObject([{ detail: "completed" }]);
    expect(clinic.refusal("party.client:remove", versionOf(client))).toBe(
      "BLOCKED"
    );
    // A completed form is opened again before it can go.
    const done = list()[0] as Row;
    expect(clinic.refusal("forms.response.remove", versionOf(done))).toBe(
      "CONFLICT"
    );
    forms.responses.reopen(response as never, done.version);
    clinic.call("forms.response.remove", versionOf(list()[0] as Row));
    expect(list()).toEqual([]);
    expect(clinic.refusal("forms.response.get", { id: response })).toBe(
      "NOT_FOUND"
    );
  });
});

const measure = (clinic: Practice, name: string, more: Values = {}): Row =>
  clinic.add("forms.measure-type", { name, code: name.toLowerCase(), ...more });
const n = (value: number): number => Math.round(value * 10_000);
type Measured = Row & {
  code: string;
  value: number;
  measured_on: string;
  ref_low: number | null;
  ref_high: number | null;
  is_computed: boolean;
};
const measured = (clinic: Practice, client: Row): Measured[] =>
  clinic.call<{ rows: Measured[] }>("forms.measure.list", { client: client.id })
    .rows;
const write = (
  clinic: Practice,
  client: Row,
  on: string,
  items: readonly Values[]
) =>
  clinic.call("forms.measure.save", {
    client: client.id,
    on,
    items,
    // Whether a value far from the last one is meant is asked elsewhere (`plainly-said`).
    accept: ["unusual"],
  });
const valuesOf = (clinic: Practice, client: Row, code: string) =>
  measured(clinic, client)
    .filter((row) => row.code === code)
    .map(({ measured_on, value }) => [measured_on, value / 10_000]);

/** Weight, height and what is worked out of them. */
const body = (clinic: Practice) => {
  const kilo = measure(clinic, "Kilo", {
    unit: "kg",
    min_value: n(1),
    max_value: n(400),
  });
  const boy = measure(clinic, "Boy", { unit: "cm" });
  const bki = measure(clinic, "BKİ", {
    code: "bki",
    formula: "kilo / ((boy / 100) * (boy / 100))",
  });
  return { kilo, boy, bki };
};

describe("what is measured", () => {
  it("a laboratory's result keeps the range its paper gives, apart from what is measured here", () => {
    const clinic = openPractice();
    const { kilo } = body(clinic);
    const client = clinic.client("Zeynep");
    const read = () =>
      clinic.call<{ rows: Values[]; hasLab: boolean }>("forms.measure.list", {
        client: client.id,
      });
    expect(read()).toEqual({ rows: [], hasLab: false });
    const sugar = measure(clinic, "Açlık şekeri", {
      code: "aks",
      measure_kind: "lab",
      unit: "mg/dL",
    });
    write(clinic, client, DAY, [
      { type: kilo.id, value: n(80) },
      { type: sugar.id, value: n(92), refLow: n(70), refHigh: n(100) },
    ]);
    const { hasLab, rows } = read();
    expect(hasLab).toBe(true);
    expect(rows).toMatchObject([
      { kind: "lab", ref_low: n(70), ref_high: n(100) },
      { kind: "measure", ref_low: null, ref_high: null },
    ]);
    expect(
      clinic.list("forms.measure-type", { filters: { kind: ["lab"] } }).total
    ).toBe(1);
  });

  it("a formula is worked out each day from the latest of its parts", () => {
    const clinic = openPractice();
    const { kilo, boy } = body(clinic);
    const client = clinic.client("Zeynep");
    write(clinic, client, "2026-10-01", [{ type: kilo.id, value: n(80) }]);
    expect(valuesOf(clinic, client, "bki")).toEqual([]);
    write(clinic, client, "2026-11-01", [
      { type: kilo.id, value: n(75) },
      { type: boy.id, value: n(200) },
    ]);
    write(clinic, client, DAY, [{ type: kilo.id, value: n(120) }]);
    expect(valuesOf(clinic, client, "bki")).toEqual([
      [DAY, 30],
      ["2026-11-01", 18.75],
      // Somebody grown was as tall before the height was written.
      ["2026-10-01", 20],
    ]);
    const rows = measured(clinic, client);

    // The height was written wrong: every day that read it is worked out again.
    const height = rows.find(({ code }) => code === "boy") as Measured;
    write(clinic, client, "2026-10-01", [
      { ...versionOf(height), type: boy.id, value: n(160) },
    ]);
    expect(valuesOf(clinic, client, "bki")).toEqual([
      [DAY, 46.875],
      ["2026-11-01", 29.2969],
      ["2026-10-01", 31.25],
    ]);
    const moved = measured(clinic, client).find(
      ({ code }) => code === "boy"
    ) as Measured;
    clinic.call("forms.measure.remove", versionOf(moved));
    expect(valuesOf(clinic, client, "bki")).toEqual([]);
    expect(valuesOf(clinic, client, "kilo")).toHaveLength(3);
    expect(
      clinic.call<{ rows: Values[] }>("party.timeline", {
        client: client.id,
        kinds: ["measurement"],
      }).rows
    ).toHaveLength(3);
  });

  it("refuses what cannot be: a day to come, a value out of its bounds, a computed one", () => {
    const clinic = openPractice();
    const { kilo, boy, bki } = body(clinic);
    const [client, other] = [clinic.client("Zeynep"), clinic.client("Ali")];
    const refused = (on: string, item: Values) =>
      clinic.refusal("forms.measure.save", {
        client: client.id,
        on,
        items: [item],
      });
    expect(refused("2027-01-01", { type: kilo.id, value: n(80) })).toBe(
      "INVALID"
    );
    for (const value of [n(0.5), n(500)])
      expect(refused(DAY, { type: kilo.id, value })).toBe("INVALID");
    expect(refused(DAY, { type: bki.id, value: n(20) })).toBe("INVALID");
    expect(refused(DAY, { type: client.id, value: n(20) })).toBe("NOT_FOUND");
    write(clinic, other, DAY, [
      { type: kilo.id, value: n(80) },
      { type: boy.id, value: n(180) },
    ]);
    const rows = measured(clinic, other);
    const weight = rows.find(({ code }) => code === "kilo") as Measured;
    expect(
      refused(DAY, { ...versionOf(weight), type: kilo.id, value: n(70) })
    ).toBe("INVALID");
    expect(
      clinic.refusal(
        "forms.measure.remove",
        versionOf(rows.find(({ code }) => code === "bki") as Measured)
      )
    ).toBe("WRONG_STATUS");
    expect(
      clinic.refusal("forms.measure.remove", { id: client.id, version: 1 })
    ).toBe("NOT_FOUND");
  });

  it("a place is kept with the value and is no part of a formula", () => {
    const clinic = openPractice();
    const { boy, kilo } = body(clinic);
    const knee = measure(clinic, "Diz", {
      qualifiers: [{ name: "Sağ" }, { name: "Sol" }],
    });
    expect(knee["qualifiers"]).toEqual([{ name: "Sağ" }, { name: "Sol" }]);
    const client = clinic.client("Zeynep");
    write(clinic, client, DAY, [
      { type: knee.id, qualifier: "Sağ", value: n(-5) },
      { type: knee.id, qualifier: "Sol", value: n(120) },
      { type: kilo.id, qualifier: "Giysili", value: n(80) },
      { type: boy.id, value: n(180) },
    ]);
    expect(measured(clinic, client)).toHaveLength(4);
  });

  it("a value keeps the range its laboratory wrote beside it", () => {
    const clinic = openPractice();
    const iron = measure(clinic, "Demir", { ref_low: n(60), ref_high: n(170) });
    const client = clinic.client("Zeynep");
    write(clinic, client, DAY, [{ type: iron.id, value: n(40) }]);
    const ranges = () =>
      measured(clinic, client).map(({ ref_low, ref_high }) => [
        ref_low,
        ref_high,
      ]);
    // Its type's range at first, and the one it was written with stays.
    clinic.change("forms.measure-type", iron, { ref_low: n(50) });
    expect(ranges()).toEqual([[n(60), n(170)]]);
    const correct = (more: Values) => ({
      client: client.id,
      on: DAY,
      items: [
        {
          ...versionOf(measured(clinic, client)[0] as Measured),
          type: iron.id,
          value: n(41),
          ...more,
        },
      ],
    });
    clinic.call(
      "forms.measure.save",
      correct({ refLow: null, refHigh: n(150) })
    );
    expect(ranges()).toEqual([[null, n(150)]]);
    clinic.call("forms.measure.save", correct({}));
    expect(ranges()).toEqual([[null, n(150)]]);
    expect(
      clinic.refusal(
        "forms.measure.save",
        correct({ refLow: n(9), refHigh: n(5) })
      )
    ).toBe("INVALID");
  });

  it("the types answer for each other's formulas", () => {
    const clinic = openPractice();
    const { kilo, boy, bki } = body(clinic);
    const refused = (row: Row, values: Values) =>
      clinic.refusal("forms.measure-type:save", {
        ...versionOf(row),
        ...values,
      });
    expect(refused(bki, { formula: "kilo / yok" })).toBe("INVALID");
    // What the index reads keeps its code, and stays.
    expect(refused(kilo, { code: "agirlik" })).toBe("INVALID");
    expect(clinic.refusal("forms.measure-type:remove", versionOf(boy))).toBe(
      "INVALID"
    );
    expect(refused(kilo, { code: "1kilo" })).toBe("INVALID");
    expect(refused(kilo, { max_value: 0 })).toBe("INVALID");
    // A worked-out number stands alone: nobody's range is written beside it.
    expect(refused(bki, { ref_high: n(25) })).toBe("INVALID");
    expect(refused(bki, { ref_low: n(18) })).toBe("INVALID");
    expect(refused(kilo, { ref_low: n(2), ref_high: n(1) })).toBe("INVALID");
    const client = clinic.client("Zeynep");
    write(clinic, client, DAY, [
      { type: kilo.id, value: n(80) },
      { type: boy.id, value: n(180) },
    ]);
    expect(clinic.refusal("forms.measure-type:remove", versionOf(bki))).toBe(
      "BLOCKED"
    );
    const spare = measure(clinic, "Nabız");
    clinic.call("forms.measure-type:remove", versionOf(spare));
    expect(
      clinic
        .list("forms.measure-type", {
          sort: { field: "code", direction: "asc" },
        })
        .rows.map((row) => row["code"])
    ).toEqual(["bki", "boy", "kilo"]);
  });
});

describe("the code list", () => {
  it("is the user's own, searched by code and words", () => {
    const clinic = openPractice();
    const code = clinic.add("forms.code", {
      code: "E11.9",
      text: "Tip 2 diyabet",
      chronic_group: "Diyabet",
    });
    expect(code["code_system"]).toBe("ICD-10");
    for (const search of ["e11", "diyabet"])
      expect(clinic.list("forms.code", { search }).total).toBe(1);
    expect(
      clinic.list("forms.code", { sort: { field: "text", direction: "desc" } })
        .total
    ).toBe(1);
    expect(
      clinic.refusal("forms.code:save", { code: "e11.9", text: "Aynısı" })
    ).toBe("CONFLICT");
  });
});

/** The input that writes a file's own fields, over the version on the page. */
const customOf = (clinic: Practice, row: Row, values: Values) => ({
  client: row.id,
  version: (clinic.file(row.id) as unknown as { custom: Row }).custom.version,
  values,
});

describe("the practice's own fields", () => {
  it("are kept on the file, searched, and apart for people and animals", () => {
    const clinic = openPractice();
    const field = (entity: string, label: string, more: Values = {}) =>
      clinic.call<{ field: Row }>("forms.custom-field.save", {
        entity,
        field: { key: "alan", label, type: "text", searchable: true, ...more },
      }).field;
    const job = field("client", "Meslek", { required: true });
    field("animal", "Tasma");
    const client = clinic.client("Zeynep");
    const animal = clinic.animal("Boncuk", clinic.owner("Deniz"));
    const save = (row: Row, values: Values) => customOf(clinic, row, values);
    expect(clinic.refusal("party.custom.save", save(client, {}))).toBe(
      "INVALID"
    );
    clinic.call("party.custom.save", save(client, { alan: "Öğretmen" }));
    clinic.call("party.custom.save", save(animal, { alan: "Kırmızı" }));
    expect(clinic.file(client.id)).toMatchObject({
      custom: { values: { alan: "Öğretmen" }, fields: [{ label: "Meslek" }] },
    });
    expect(clinic.file(animal.id)).toMatchObject({
      custom: { values: { alan: "Kırmızı" }, fields: [{ label: "Tasma" }] },
    });
    const found = (channel: string, search: string) =>
      clinic.list(channel, { search }).total;
    expect(found("party.client", "öğretmen")).toBe(1);

    const renamed = clinic.call<{ field: Row }>("forms.custom-field.save", {
      entity: "client",
      id: job.id,
      version: job.version,
      field: { label: "İş", searchable: false },
    }).field;
    expect(found("party.client", "öğretmen")).toBe(0);
    expect(found("party.animal", "kırmızı")).toBe(1);
    const second = clinic.call<{ field: Row }>("forms.custom-field.save", {
      entity: "client",
      field: { key: "hobi", label: "Hobi", type: "text" },
    }).field;
    expect(
      clinic
        .call<{ fields: Row[] }>("forms.custom-field.reorder", {
          entity: "client",
          ids: [second.id, job.id],
        })
        .fields.map(({ id }) => id)
    ).toEqual([second.id, job.id]);
    const list = (includeArchived: boolean) =>
      clinic.call<{ fields: Row[] }>("forms.custom-field.list", {
        entity: "client",
        includeArchived,
      }).fields;
    const [, current] = list(false) as [Row, Row];
    expect(current["label"]).toBe(renamed["label"]);
    const { field: archived } = clinic.call<{ field: Row }>(
      "forms.custom-field.archive",
      versionOf(current)
    );
    expect(list(false)).toHaveLength(1);
    expect(list(true)).toHaveLength(2);
    clinic.call("forms.custom-field.restore", versionOf(archived));
    expect(list(false)).toHaveLength(2);
    expect(
      clinic.refusal("forms.custom-field.save", {
        entity: "client",
        field: { key: "bos", label: "", type: "text" },
      })
    ).toBe("INVALID");
    expect(
      clinic.refusal("forms.custom-field.archive", {
        id: client.id,
        version: 1,
      })
    ).toBe("NOT_FOUND");
  });
});

describe("a person destroyed", () => {
  it("takes the answers, the measurements and the own fields along", async () => {
    const clinic = openPractice();
    const { data, privacy } = clinic.engine();
    const form = template(clinic, "Öykü");
    const { kilo } = body(clinic);
    clinic.call("forms.custom-field.save", {
      entity: "client",
      field: { key: "meslek", label: "Meslek", type: "text" },
    });
    const client = clinic.client("Zeynep Karadağ");
    clinic.call(
      "party.custom.save",
      customOf(clinic, client, { meslek: "Gemici" })
    );
    answer(clinic, start(clinic, form, client), { not: "Uyuyamıyor" });
    write(clinic, client, DAY, [
      { type: kilo.id, qualifier: "Montlu", value: n(61.234) },
    ]);
    const words = ["Karadağ", "Gemici", "Uyuyamıyor", "Montlu"];
    for (const word of words) expect(findText(data.db, word)).not.toEqual([]);
    const { items } = await privacy.disposal.execute({
      reason: "request",
      items: [
        {
          subject: "party.contact",
          id: client["contact_id"] as string,
          method: "delete",
        },
      ],
    });
    expect(items[0]).toMatchObject({ outcome: "done" });
    expect(findText(data.db, ...words)).toEqual([]);
    expect(clinic.list("forms.template").total).toBe(1);
  });
});
