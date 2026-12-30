import { createStore } from "@handijitcom/data/sqlite";
import {
  defineRecord,
  FIRST_RUN_CHANNELS,
  SETTINGS_CHANNELS,
  SETUP_CHANNELS,
} from "@handijitcom/engine-kit";
import type { FieldMap } from "@handijitcom/engine-kit";
import {
  column,
  defineSectorSchema,
  defineSectorModule,
  operation,
  operationTable,
  tableRecord,
} from "@handijitcom/engine-kit/sqlite";
import type { SampleScript, SetupScript } from "@handijitcom/engine-kit/sqlite";
import { findText } from "@handijitcom/domain-privacy/testing";
import {
  definePracticeProgram,
  phasesOf,
} from "@handijitcom/engine-practice-management";
import type {
  PracticeWorld,
  SectorEngine,
} from "@handijitcom/engine-practice-management/sqlite";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { openPractice } from "../support/practice";
import type { Row } from "../support/practice";

const SCHEMA = defineSectorSchema("deneme", {
  note: {
    columns: {
      client_id: column.ref("practice_client"),
      body: column.required,
    },
  },
});
const MODULE = defineSectorModule("deneme", {
  tables: SCHEMA.tables,
  steps: [SCHEMA.sql],
});
/** A list of the sector's own, which a spreadsheet can bring in. */
const FOOD = defineRecord({
  id: "deneme_food",
  module: "plans",
  class: "main",
  channel: "deneme.food",
  terms: { one: "plan", many: "plan.plural" },
  fields: {
    name: {
      kind: "text",
      label: "Ad",
      required: true,
      maxLength: 120,
      search: true,
    },
  } as FieldMap,
  title: "name",
  list: {
    columns: [{ field: "name" }],
    defaultSort: { field: "name", direction: "asc" },
    filters: [],
  },
  import: { key: "name", headers: { name: ["besin"] } },
  export: { columns: ["name"] },
  print: false,
});
/** A sector's own write beside the engine's. */
const operations = (world: PracticeWorld) =>
  operationTable(world.operations, "core", {
    "deneme.note": operation({
      input: z.object({ client: z.string(), body: z.string() }),
      write: true,
      run: ({ client, body }) => ({
        id: createStore(world.data, SCHEMA.table.note).insert({
          client_id: client,
          body,
        })["id"],
      }),
    }),
  });
const sample: SampleScript = (call) => {
  const { row } = call<{ row: Row }>("party.client:save", {
    name: "Örnek Kişi",
    phone: "0532 111 22 33",
  });
  call("deneme.note", { client: row.id, body: "Örnek not" });
};
const setup: SetupScript = (call, { today }) => {
  call("staff.skill:save", { name: `Genel ${today}` });
};

describe("a program's sector", () => {
  it("writes its ready lists into a new file once, and the first start is still due", () => {
    const practice = openPractice({ sector: { setup } });
    const skills = () =>
      practice.list("staff.skill").rows.map(({ name }) => name);
    expect(skills()).toEqual([]);
    const first = practice.call(FIRST_RUN_CHANNELS.get);
    expect(skills()).toEqual(["Genel 2026-12-22"]);
    expect(practice.call(FIRST_RUN_CHANNELS.get)).toEqual(first);
    expect(skills()).toHaveLength(1);
    expect(practice.call(SETUP_CHANNELS.setup, {})).toEqual({
      done: false,
      chosen: [],
    });
    practice.client("Ayşe Yılmaz");
    expect(practice.call(FIRST_RUN_CHANNELS.get)).toEqual(first);
  });

  it("waits for the question of the first start, and writes the lists of its answer once", () => {
    const program = definePracticeProgram({
      id: "deneme",
      name: "Deneme",
      glyph: "program-frame",
      setup: {
        label: "Branş paketleri",
        isMultiple: true,
        options: [
          { value: "a", label: "Birinci" },
          { value: "b", label: "İkinci" },
        ],
      },
    });
    const practice = openPractice({
      program,
      sector: {
        setup: (call, { chosen }) => {
          for (const name of chosen) call("staff.skill:save", { name });
        },
      },
    });
    const skills = () =>
      practice.list("staff.skill").rows.map(({ name }) => name);
    expect(practice.call(FIRST_RUN_CHANNELS.get)).toMatchObject({ due: true });
    expect(skills()).toEqual([]);
    expect(practice.refusal(SETUP_CHANNELS.setup, { chosen: ["c"] })).toBe(
      "INVALID"
    );
    const chosen = ["b", "a"];
    expect(practice.call(SETUP_CHANNELS.setup, { chosen })).toEqual({
      done: true,
      chosen,
    });
    practice.call(SETUP_CHANNELS.setup, { chosen: ["a"] });
    expect(skills()).toEqual(["a", "b"]);
  });

  it("is the kind of practice the first start was answered, in the file that is already open", () => {
    const seen: string[] = [];
    const practice = openPractice({
      program: definePracticeProgram({
        id: "deneme",
        name: "Deneme",
        glyph: "program-frame",
        setup: {
          label: "Merkezin türü",
          options: [
            {
              value: "school",
              label: "Özel eğitim",
              changes: {
                terms: { staff: "Öğretmen", pupil: "Öğrenci", plan: "BEP" },
                lists: { encounterKinds: ["Bireysel seans"] },
                menu: ["today", "clients", "reports"],
                plans: { kind: "iep", isPriced: false },
                followups: [{ id: "report", label: "Rapor bitişi" }],
                hasGroups: true,
                hasMeasuresTab: true,
                hasMedicines: false,
                bar: ["institutions", "active"],
              },
            },
            { value: "clinic", label: "Fizik tedavi" },
          ],
        },
      }),
      sector: {
        setup,
        sample: (call, { chosen }) => {
          for (const name of chosen) call("staff.skill:save", { name });
        },
        reports: (term, program) => {
          seen.push(`${term("staff")} ${String(program.plans.isPriced)}`);
          return [];
        },
      },
    });
    const { program } = practice.engine();
    const reports = () =>
      practice
        .call<{ reports: { id: string }[] }[]>("dashboard.report.list")
        .flatMap((group) => group.reports.map(({ id }) => id));
    expect(program.term("staff")).toBe("Uzman");
    expect(reports()).toContain("plan-decisions");
    practice.call(SETUP_CHANNELS.setup, { chosen: ["school"] });
    expect(program).toMatchObject({
      hasGroups: true,
      hasMeasuresTab: true,
      hasMedicines: false,
      menu: ["today", "clients", "reports"],
      plans: { kind: "iep", isPriced: false },
      lists: { encounterKinds: ["Bireysel seans"] },
      followups: [{ id: "report", label: "Rapor bitişi" }],
      bar: ["institutions", "active"],
    });
    // The figures under the pages are the kind's own.
    expect(practice.call("dashboard.bar")).toEqual({
      institutions: 0,
      active: 0,
    });
    expect([
      program.term("staff"),
      program.text({ term: "plan" }),
      program.lookup("pupil"),
    ]).toEqual(["Öğretmen", "BEP", "Öğrenci"]);
    expect(practice.call(SETTINGS_CHANNELS.terms)).toMatchObject({
      staff: "Öğretmen",
      pupil: "Öğrenci",
    });
    expect(reports()).not.toContain("plan-decisions");
    expect(seen.at(-1)).toBe("Öğretmen false");
    // The sample is written for the kind that was chosen.
    practice.call("sample.load");
    expect(practice.list("staff.skill").rows.map(({ name }) => name)).toContain(
      "school"
    );
  });

  it("takes its own lists in from a spreadsheet and writes them out", () => {
    const foods = defineSectorSchema("deneme", {
      food: {
        columns: { name: column.required, name_sort: column.sortText },
        search: ["name"],
      },
    });
    const practice = openPractice({
      sector: {
        modules: [
          defineSectorModule("deneme", {
            tables: foods.tables,
            steps: [foods.sql],
          }),
        ],
        records: [FOOD],
        operations: ({ bridge, data }) =>
          bridge(
            FOOD,
            tableRecord(data, {
              table: foods.table.food,
              select: "t.name AS name",
              write: ({ value }) => ({
                name: value("name") as string,
                name_sort: value("name") as string,
              }),
            })
          ),
      },
    });
    const kinds = practice.call<{ kind: string }[]>("transfer.import.kinds");
    expect(kinds.at(-1)).toMatchObject({ kind: "deneme.food" });
    practice.call("deneme.food:save", { name: "Yulaf ezmesi" });
    const tables = practice.call<{ rows: unknown[][] }[]>(
      "transfer.export.tables",
      { kinds: ["deneme.food"] }
    );
    expect(JSON.stringify(tables)).toContain("Yulaf ezmesi");
  });

  it("gives its plans as they are when what is in them is its own", () => {
    let written = 0;
    const revised: unknown[] = [];
    const program = definePracticeProgram({
      id: "deneme",
      name: "Deneme",
      glyph: "program-frame",
      plans: { kind: "diet", isPriced: false, output: "deneme-plan" },
    });
    expect(program.plans.output).toBe("deneme-plan");
    const practice = openPractice({
      program,
      sector: {
        operations: (world) => {
          world.hooks.planContent.push(() => written);
          world.hooks.events.on("practice.plan.revised", (event) => {
            revised.push(event);
          });
          return {};
        },
      },
    });
    const { add, call, client, get, list, refusal } = practice;
    const ayse = client("Ayşe Yılmaz");
    const plan = add("plans.plan", {
      client: ayse.id,
      title: "Beslenme planı",
      plan_kind: "diet",
    });
    const statusOf = (id: string) => get("plans.plan", id)["plan_status"];
    expect(refusal("plans.finish", { plan: plan.id })).toBe("WRONG_STATUS");
    // Nothing is written in it yet: neither the sector's lines nor a goal.
    expect(refusal("plans.give", { plan: plan.id })).toBe("INVALID");
    written = 3;
    call("plans.give", { plan: plan.id });
    // A plan without a priced item is in the person's own request all the same.
    expect(
      practice
        .engine()
        .hooks.dossier.flatMap((sheets) => sheets(ayse.id))
        .find(({ name }) => name === "Planlar")?.rows
    ).toEqual([["Beslenme planı", expect.any(String), "", "", null, null]]);
    expect(get("plans.plan", plan.id)).toMatchObject({
      plan_status: "in_progress",
      presented_on: "2026-12-22",
    });
    expect(refusal("plans.give", { plan: plan.id })).toBe("WRONG_STATUS");

    const { id: next } = call<{ id: string }>("plans.revise", {
      plan: plan.id,
      reason: "Kontrol",
    });
    expect(revised).toEqual([
      expect.objectContaining({
        fromId: plan.id,
        toId: next,
        clientId: ayse.id,
      }),
    ]);
    call("plans.give", { plan: next });
    call("plans.finish", { plan: next });
    expect(statusOf(next)).toBe("completed");
    expect(statusOf(plan.id)).toBe("superseded");
    // What belongs to priced items is not in the program.
    expect(
      list("followups.rule").rows.map(({ trigger }) => trigger)
    ).not.toContain("plan_item_postponed");
    expect(
      call<{ reports: { id: string }[] }[]>("dashboard.report.list").flatMap(
        ({ reports }) => reports.map(({ id }) => id)
      )
    ).toEqual(expect.not.arrayContaining(["plan-decisions"]));
  });

  it("gives sessions by a report, and ends what is left of them when it is taken back", () => {
    let rights: SectorEngine["rights"] | undefined;
    const practice = openPractice({
      sector: {
        operations: (_world, engine) => {
          rights = engine.rights;
          return {};
        },
      },
    });
    const { add, call, client, employee } = practice;
    const [ece, can] = [client("Ece Kaya"), client("Can Demir")];
    const lesson = add("services.service", {
      name: "Bireysel seans",
      sale_price: 1_000_000,
      vat_rate: 1_000,
      duration: 40,
    });
    const give = (of: Row, id: string, amount: number, from = "2026-01-01") =>
      rights?.give({
        client: of.id,
        service: lesson.id,
        source: "report",
        amount,
        from,
        to: null,
        id,
      });
    const left = (of: Row): number =>
      call<{ services: { remaining: number }[] }>("plans.entitlement.balance", {
        client: of.id,
      }).services.reduce((sum, { remaining }) => sum + remaining, 0);
    give(ece, "r1", 8);
    give(ece, "r2", 2);
    give(can, "r3", 4);
    // One session of Can's is used; Ece's are not.
    const { ids } = call<{ ids: string[] }>("encounters.open", {
      client: can.id,
      staff: employee("Dr. Ali").id,
      kind: "Seans",
    });
    call("encounters.close", {
      encounter: ids[0],
      services: [{ service: lesson.id }],
    });
    expect([left(ece), left(can)]).toEqual([10, 3]);
    rights?.takeBack(ece.id, "report", "r1", "Rapor kapandı.");
    rights?.takeBack(can.id, "report", "r3", "Rapor kapandı.");
    expect([left(ece), left(can)]).toEqual([2, 0]);
    // A right of a month to come is taken back before it begins.
    give(ece, "r4", 6, "2999-01-01");
    rights?.takeBack(ece.id, "report", "r4", "Rapor kapandı.");
    expect(
      call<{ rights: { state: string }[] }>("plans.entitlement.balance", {
        client: ece.id,
      }).rights.map(({ state }) => state)
    ).not.toContain("pending");
    // What is over is not taken back twice.
    rights?.takeBack(ece.id, "report", "r1", "Rapor kapandı.");
    expect(left(ece)).toBe(2);
  });

  it("begins with the program's own kinds of goods", () => {
    const groups = (practice: ReturnType<typeof openPractice>) =>
      practice.list("catalog.group").rows.map(({ name }) => name);
    expect(groups(openPractice())).toContain("İlaç");
    const program = definePracticeProgram({
      id: "deneme",
      name: "Deneme",
      glyph: "program-frame",
      lists: { productGroups: ["Dolgu malzemesi", "Alet"] },
    });
    expect(groups(openPractice({ program })).sort()).toEqual([
      "Alet",
      "Dolgu malzemesi",
    ]);
  });

  it("says why when a ready list is refused", () => {
    const practice = openPractice({
      sector: {
        setup: (call) => {
          call("staff.skill:save", { name: "" });
        },
      },
    });
    expect(practice.refusal(FIRST_RUN_CHANNELS.get)).toBe("BLOCKED");
    expect(practice.list("staff.skill").total).toBe(0);
  });

  it("has its reports beside the engine's, in the program's words", () => {
    const practice = openPractice({
      sector: {
        reports: (term) => [
          {
            id: "deneme-files",
            group: "party",
            title: `Deneme ${term("clients")}`,
            description: "Kayıtlı dosyalar.",
            keywords: "",
            source: "SELECT id, display_name AS name FROM practice_client",
            rowKey: "id",
            columns: [{ key: "name", label: "Ad", kind: "text" }],
            filters: [],
          },
        ],
      },
    });
    expect(JSON.stringify(practice.call("dashboard.report.list"))).toContain(
      '"Deneme '
    );
  });

  it("removes its own sample rows, and keeps those of a file somebody used", () => {
    const open = () => {
      const practice = openPractice({
        sector: {
          modules: [MODULE],
          operations,
          sample,
          sampleParts: [["paket_deneme_note", "client_id"]],
        },
      });
      practice.call("sample.load");
      return practice;
    };
    const notes = (practice: ReturnType<typeof open>) =>
      practice.read("SELECT body FROM paket_deneme_note");
    const untouched = open();
    expect(notes(untouched)).toHaveLength(1);
    untouched.call("sample.clear");
    expect(notes(untouched)).toEqual([]);

    const used = open();
    const [kept] = used.list("party.client").rows;
    used.add("plans.plan", {
      client: kept?.id,
      title: "Tedavi planı",
      plan_kind: "treatment",
    });
    used.call("sample.clear");
    expect(notes(used)).toEqual([{ body: "Örnek not" }]);
  });
});

describe("a sector's own table", () => {
  const open = () => {
    const practice = openPractice({
      sector: { modules: [MODULE], operations },
    });
    const write = (client: Row, body: string) =>
      practice.call("deneme.note", { client: client.id, body });
    const notes = () =>
      practice.read("SELECT client_id, body FROM paket_deneme_note");
    return { ...practice, notes, write };
  };

  it("keeps a file from being removed, and goes with it to the one it is merged into", () => {
    const { call, client, get, notes, refusal, write } = open();
    const [kept, going] = [client("Ali Can"), client("Ali Can")];
    write(going, "Not");
    expect(
      refusal("party.client:remove", { id: going.id, version: going.version })
    ).toBe("BLOCKED");
    call("party.duplicates.merge", {
      keep: kept.id,
      merge: going.id,
      version: get("party.client", going.id).version,
    });
    expect(notes()).toEqual([{ client_id: kept.id, body: "Not" }]);
  });

  it("is destroyed with the file", async () => {
    const { client, engine, notes, write } = open();
    const going = client("Ali Can");
    write(going, "Yok edilecek not");
    write(client("Ece Can"), "Kalan not");
    await engine().privacy.disposal.execute({
      reason: "request",
      items: [
        {
          subject: "party.contact",
          id: going["contact_id"] as string,
          method: "delete",
        },
      ],
    });
    expect(notes().map(({ body }) => body)).toEqual(["Kalan not"]);
    expect(findText(engine().data.db, "Yok edilecek")).toEqual([]);
  });
});

describe("a plan's phases", () => {
  it("are the program's in its order, then the practice's own, and last none", () => {
    const item = (id: number, phase?: string) => ({ id, phase });
    expect(
      phasesOf(
        [item(1), item(2, "Kontrol"), item(3, "Estetik"), item(4, "Acil")],
        ["Acil", "Temel", "Estetik"]
      ).map(({ name, items }) => [name, items.map(({ id }) => id)])
    ).toEqual([
      ["Acil", [4]],
      ["Estetik", [3]],
      ["Kontrol", [2]],
      ["", [1]],
    ]);
  });
});

describe("a service done in stages", () => {
  it("gives them to a plan's item that names none, and its place to the quote", () => {
    const practice = openPractice();
    const { add, call, change, get } = practice;
    const implant = add("services.service", {
      name: "İmplant",
      sale_price: 200_000_000,
      vat_rate: 1000,
      stages: [{ title: "Cerrahi" }, { title: "Ölçü" }],
    });
    expect(implant["stages"]).toEqual([
      { title: "Cerrahi" },
      { title: "Ölçü" },
    ]);
    const plan = add("plans.plan", {
      client: practice.client("Ayşe Yılmaz").id,
      title: "Tedavi planı",
      plan_kind: "treatment",
    });
    const item = (more: Readonly<Record<string, unknown>>) =>
      add("plans.item", {
        plan: plan.id,
        service: implant.id,
        quantity: 1,
        ...more,
      });
    const usual = item({ area: "36", detail: "MO" });
    expect(usual["stages"]).toEqual([{ title: "Cerrahi" }, { title: "Ölçü" }]);
    expect(item({ stages: [{ title: "Tek seans" }] })["stages"]).toEqual([
      { title: "Tek seans" },
    ]);
    // Taken off by hand they stay off.
    expect(change("plans.item", usual, { stages: [] })["stages"]).toEqual([]);

    const quote = call<{ id: string }>("quotes.fromPlan", {
      plan: plan.id,
      validUntil: "2027-01-05",
      note: "",
    });
    expect(get("quotes.quote", quote.id)).toBeDefined();
    const { html } = call<{ html: string }>("outputs.render", {
      output: "quote",
      record: quote.id,
    });
    expect(html).toContain("İmplant (36, MO)");
  });
});
