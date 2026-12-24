import {
  definePracticeProgram,
  MODULE_LIST,
  recordsOf,
} from "@handijitcom/engine-practice-management";
import { describe, expect, it } from "vitest";

import { DAY, openPractice, versionOf } from "../support/practice";
import type { Practice, Row, Values } from "../support/practice";

const PRICE = 10_000_000;
const HOUR = 3_600_000;

type Opened = Values & {
  readonly id: string;
  readonly version: number;
  readonly status: string;
  readonly diagnoses: Values[];
  readonly medications: Values[];
  readonly measurements: (Values & { id: string; version: number })[];
  readonly addenda: Values[];
  readonly services: Values[];
};

/** A clinic with a doctor, an examination, a file, and an encounter one line away. */
const openClinic = (options: Parameters<typeof openPractice>[0] = {}) => {
  const practice = openPractice(options);
  const { add, call, client, employee } = practice;
  const doctor = employee("Dr. Elif Kaya");
  const service = (name: string, more: Values = {}): Row =>
    add("services.service", {
      name,
      sale_price: PRICE,
      vat_rate: 1000,
      duration: 30,
      ...more,
    });
  const exam = service("Muayene");
  const ayse = client("Ayşe Demir");
  const start = (values: Values = {}): string[] =>
    call<{ ids: string[] }>("encounters.open", {
      client: ayse.id,
      staff: doctor.id,
      kind: "Muayene",
      ...values,
    }).ids;
  const get = (encounter: string): Opened =>
    call<Opened>("encounters.get", { encounter });
  const save = (encounter: string, values: Values): { version: number } =>
    call("encounters.save", {
      encounter,
      version: get(encounter).version,
      ...values,
    });
  const close = (encounter: string, values: Values = {}) =>
    call<{ appointment: string | null }>("encounters.close", {
      encounter,
      ...values,
    });
  const book = (values: Values = {}): string =>
    call<{ id: string }>("calendar.book", {
      client: ayse.id,
      service: exam.id,
      staff: doctor.id,
      startsAt: `${DAY}T12:00`,
      ...values,
    }).id as string;
  const events: Values[] = [];
  const { events: bus } = practice.engine().hooks;
  for (const type of [
    "practice.encounter.closed",
    "practice.encounter.reopened",
  ] as const)
    bus.on(type, (event) => {
      events.push(event as unknown as Values);
    });
  return {
    ...practice,
    ayse,
    book,
    close,
    doctor,
    events,
    exam,
    encounter: get,
    save,
    service,
    start,
    statusOf: (appointment: string): string =>
      call<{ status: string }>("calendar.open", { appointment }).status,
  };
};
const measureType = (clinic: Pick<Practice, "add">): Row =>
  clinic.add("forms.measure-type", {
    code: "ates",
    name: "Ateş",
    unit: "°C",
    ref_low: 360_000,
    ref_high: 375_000,
  });

describe("an encounter", () => {
  it.each([false, true])(
    "of a visit writes that they came; one already waiting stays so (%s)",
    (isWaiting) => {
      const clinic = openClinic();
      const appointment = clinic.book();
      const status = () =>
        clinic.call<Values>("calendar.open", { appointment })["status"];
      if (isWaiting) clinic.call("calendar.arrive", { appointment });
      expect(status()).toBe(isWaiting ? "arrived" : "planned");
      clinic.start({ appointment });
      expect(status()).toBe("arrived");
    }
  );

  it("is opened from the file, written in parts and read back", () => {
    const clinic = openClinic();
    const fever = measureType(clinic);
    const [id = ""] = clinic.start();
    clinic.save(id, {
      complaint: "Baş ağrısı",
      findings: "Boğaz kızarık",
      privateNote: "Gizli bir söz",
      summary: "Dinlenin",
      nextControlOn: "2027-01-05",
      diagnoses: [
        { system: "icd10", code: "J02", text: "Akut farenjit" },
        { text: "Yorgunluk", rank: "secondary" },
      ],
      medications: [{ name: "Parasetamol", dose: "500 mg", usage: "Günde 3" }],
      measurements: [{ type: fever.id, value: 385_000 }],
    });
    const read = clinic.encounter(id);
    expect(read).toMatchObject({
      client: clinic.ayse.id,
      clientName: "Ayşe Demir",
      staffName: "Dr. Elif Kaya",
      day: DAY,
      isLocked: false,
      statusLabel: "Açık",
      privateNote: "Gizli bir söz",
      diagnoses: [{ code: "J02" }, { text: "Yorgunluk" }],
      medications: [{ name: "Parasetamol" }],
      weight: null,
      measurements: [
        {
          name: "Ateş",
          value: 385_000,
          ref_low: 360_000,
          ref_high: 375_000,
        },
      ],
    });
    // What is not named in a save stays as it was; what is, is replaced.
    clinic.save(id, { diagnoses: [{ text: "Farenjit" }] });
    expect(clinic.encounter(id)).toMatchObject({
      complaint: "Baş ağrısı",
      diagnoses: [{ text: "Farenjit" }],
      medications: [{ name: "Parasetamol" }],
      measurements: [{ name: "Ateş" }],
    });
    expect(
      clinic.refusal("encounters.save", { encounter: id, version: 1 } as never)
    ).toBe("VERSION_CONFLICT");
  });

  it("is listed, and shown in the file's history, summary and dossier without its private note", () => {
    const clinic = openClinic();
    const [id = ""] = clinic.start();
    clinic.save(id, {
      privateNote: "Gizli bir söz",
      summary: "Dinlenin",
      diagnoses: [{ system: "icd10", code: "J02", text: "Akut farenjit" }],
      medications: [{ name: "Parasetamol" }],
    });
    clinic.start({ client: clinic.client("Veli Can").id });
    const listed = clinic.list("encounters.encounter", {
      filters: {
        client: [clinic.ayse.id],
        staff: [clinic.doctor.id],
        status: ["open"],
        date: { from: DAY, to: DAY },
      },
    });
    expect(listed.rows).toMatchObject([
      { id, date: DAY, diagnoses: "J02 Akut farenjit", summary: "Dinlenin" },
    ]);
    expect(clinic.list("encounters.encounter", { search: "veli" }).total).toBe(
      1
    );
    for (const channel of [
      "encounters.encounter:save",
      "encounters.encounter:remove",
    ])
      expect(
        clinic.refusal(channel, {
          ...versionOf(listed.rows[0] as Row),
        } as never)
      ).toBe("WRONG_STATUS");
    const history = clinic.call<{ entries: Values[] }>("party.timeline", {
      client: clinic.ayse.id,
    });
    expect(JSON.stringify(history)).toContain("J02 Akut farenjit");
    const file = clinic.call<{ summary: Values }>("party.open", {
      client: clinic.ayse.id,
    });
    expect(JSON.stringify(file)).toContain('"openEncounters":[{');
    const sheets = clinic
      .engine()
      .hooks.dossier.flatMap((find) => find(clinic.ayse.id));
    expect(sheets.find(({ name }) => name === "Görüşmeler")?.rows).toHaveLength(
      1
    );
    expect(sheets.find(({ name }) => name === "İlaçlar")?.rows).toHaveLength(1);
    for (const shown of [listed, history, file, sheets])
      expect(JSON.stringify(shown)).not.toContain("Gizli bir söz");
  });

  it("is refused for nobody, by nobody and in the future", () => {
    const clinic = openClinic();
    const refused = (values: Values): string | undefined =>
      clinic.refusal("encounters.open", {
        client: clinic.ayse.id,
        staff: clinic.doctor.id,
        kind: "Muayene",
        ...values,
      } as never);
    expect(refused({ client: null })).toBe("INVALID");
    expect(refused({ staff: null })).toBe("INVALID");
    expect(refused({ startedAt: `${DAY}T10:00:00Z` })).toBe("INVALID");
    expect(clinic.refusal("encounters.get", { encounter: "x" } as never)).toBe(
      "NOT_FOUND"
    );
    // Two in the morning is still the practice's own day.
    const [id = ""] = clinic.start({ startedAt: "2026-12-21T23:30:00.000Z" });
    expect(clinic.encounter(id)["day"]).toBe(DAY);
  });

  it("of an appointment says its client is here, and is one however often it is opened", () => {
    const clinic = openClinic();
    const branch = clinic.add("staff.skill", { name: "Dahiliye" });
    const service = clinic.service("Kontrol", { discipline: branch.id });
    const appointment = clinic.book({ service: service.id });
    const [id = ""] = clinic.start({
      appointment,
      client: null,
      staff: null,
    });
    expect(clinic.statusOf(appointment)).toBe("arrived");
    expect(clinic.encounter(id)).toMatchObject({
      client: clinic.ayse.id,
      staff: clinic.doctor.id,
      discipline: branch.id,
      appointment,
    });
    expect(clinic.start({ appointment })).toEqual([id]);
    const given = clinic.book({ startsAt: `${DAY}T15:00` });
    clinic.call("calendar.cancel", {
      appointment: given,
      reason: "Vazgeçti",
      by: "client",
    });
    expect(
      clinic.refusal("encounters.open", {
        appointment: given,
        kind: "Muayene",
      } as never)
    ).toBe("WRONG_STATUS");
  });
});

describe("closing an encounter", () => {
  it("says what was done, spends the rights, moves the plan on and books the next visit", () => {
    const clinic = openClinic();
    const filling = clinic.service("Dolgu");
    const pack = clinic.add("services.package", {
      name: "Muayene paketi",
      service: clinic.exam.id,
      sessions: 2,
      sale_price: PRICE,
      vat_rate: 1000,
    });
    clinic.call("plans.package.sell", {
      client: clinic.ayse.id,
      package: pack.id,
    });
    const plan = clinic.add("plans.plan", {
      client: clinic.ayse.id,
      title: "Tedavi",
      plan_kind: "treatment",
    });
    const item = clinic.add("plans.item", {
      plan: plan.id,
      service: filling.id,
      quantity: 1,
    });
    clinic.call("plans.present", { plan: plan.id });
    clinic.call("plans.decide", {
      plan: plan.id,
      items: [{ item: item.id, decision: "accepted" }],
    });
    const gauze = clinic.add("catalog.product", {
      name: "Gazlı bez",
      group: clinic.list("catalog.group").rows[0]?.id,
      vat_rate: 2000,
    });
    const appointment = clinic.book();
    const [id = ""] = clinic.start({ appointment });
    const remaining = (): number =>
      clinic.call<{ services: { remaining: number }[] }>(
        "plans.entitlement.balance",
        { client: clinic.ayse.id }
      ).services[0]?.remaining ?? 0;
    const itemStatus = (): unknown =>
      clinic.list("plans.item", { filters: { plan: [plan.id] } }).rows[0]?.[
        "item_status"
      ];
    const { appointment: next } = clinic.close(id, {
      services: [
        { service: clinic.exam.id },
        { service: filling.id, planItem: item.id, price: 150_000 },
      ],
      supplies: [{ product: gauze.id, quantity: 10_000 }],
      nextControlOn: "2027-01-05",
      next: {
        service: clinic.exam.id,
        staff: clinic.doctor.id,
        startsAt: "2027-01-05T10:00",
      },
    });
    expect(remaining()).toBe(1);
    expect(itemStatus()).toBe("done");
    expect(clinic.statusOf(appointment)).toBe("done");
    expect(clinic.statusOf(next as string)).toBe("planned");
    expect(clinic.events).toMatchObject([
      {
        type: "practice.encounter.closed",
        on: DAY,
        services: [
          { service: clinic.exam.id, covered: 1, price: null },
          { service: filling.id, covered: 0, planItem: item.id },
        ],
        supplies: [{ product: gauze.id, lot: null }],
        nextControlOn: "2027-01-05",
      },
    ]);
    expect(clinic.encounter(id)).toMatchObject({
      status: "closed",
      visit: { service: clinic.exam.id, serviceName: "Muayene" },
      others: [],
      services: [{ serviceName: "Muayene" }, { serviceName: "Dolgu" }],
    });
    // The examination is from the package; the plan's item waits for its money.
    const debt = () =>
      clinic.call<{
        account: string;
        open: number;
        charges: { charge: string; amount: number }[];
      } | null>("billing.encounter.debt", { encounter: id });
    const owed = debt();
    expect(owed).toMatchObject({
      open: 100_000,
      charges: [{ amount: 100_000 }],
    });
    const { id: paid } = clinic.call<{ id: string }>("billing.collect", {
      account: owed?.account,
      amount: owed?.open,
      method: "cash",
      charges: owed?.charges,
    });
    expect(debt()).toBeNull();
    clinic.call("billing.collect.reverse", {
      payment: paid,
      reason: "Yanlış hesap",
    });
    expect(debt()?.open).toBe(100_000);
    // Reopened, everything it did is taken back.
    clinic.call("encounters.reopen", { encounter: id, reason: "Eksik yazdım" });
    expect(remaining()).toBe(2);
    expect(itemStatus()).not.toBe("done");
    expect(clinic.events[1]).toMatchObject({ reason: "Eksik yazdım" });
    clinic.close(id);
    expect(clinic.file(clinic.ayse.id)).toMatchObject({
      openEncounters: [],
      nextControlOn: "2027-01-05",
    });
  });

  it("waits for the forms that are its condition, and for a sensible answer", () => {
    const clinic = openClinic();
    const { id: form } = clinic.call<{ id: string }>(
      "forms.template.fields.save",
      {
        code: "anamnez",
        name: "Anamnez",
        kind: "session",
        fields: [{ kind: "text", code: "not", label: "Not" }],
      }
    );
    clinic.call(
      "forms.template.publish",
      versionOf(clinic.get("forms.template", form))
    );
    clinic.call("forms.profile.save", {
      template: form,
      version: clinic.call<{ version: number | null }>("forms.profile.get", {
        template: form,
      }).version,
      requiredAtClose: true,
      scores: [],
    });
    const [id = ""] = clinic.start();
    const refused = (values: Values = {}): string | undefined =>
      clinic.refusal("encounters.close", { encounter: id, ...values } as never);
    expect(refused()).toBe("BLOCKED");
    const response = clinic.call<string>("forms.response.start", {
      template: form,
      owner: { type: "practice.encounter", id },
      target: { type: "practice.client", id: clinic.ayse.id },
    });
    const version = (): number =>
      clinic.call<{ response: Row }>("forms.response.get", { id: response })
        .response.version;
    clinic.call("forms.response.answer", {
      id: response,
      version: version(),
      values: { not: "Yok" },
    });
    clinic.call("forms.response.complete", {
      id: response,
      version: version(),
    });
    expect(refused({ nextControlOn: DAY })).toBe("INVALID");
    const twice = { service: clinic.exam.id };
    expect(refused({ services: [twice, twice] })).toBe("INVALID");
    clinic.close(id);
    expect(refused()).toBe("WRONG_STATUS");
    expect(clinic.encounter(id)["responses"] as unknown[]).toHaveLength(1);
  });
});

describe("a closed encounter", () => {
  it("is corrected within a day, then only added to (S02)", () => {
    const clinic = openClinic();
    const fever = measureType(clinic);
    const [id = ""] = clinic.start();
    clinic.save(id, {
      complaint: "Baş ağrısı",
      measurements: [{ type: fever.id, value: 370_000 }],
    });
    const add = {
      encounter: id,
      staff: clinic.doctor.id,
      text: "Sonuç geldi",
      reason: "Tahlil",
    };
    expect(clinic.refusal("encounters.addendum", add as never)).toBe(
      "WRONG_STATUS"
    );
    expect(
      clinic.refusal("encounters.reopen", {
        encounter: id,
        reason: "Yanlış",
      } as never)
    ).toBe("WRONG_STATUS");
    clinic.close(id);
    const saving = (): string | undefined =>
      clinic.refusal("encounters.save", {
        encounter: id,
        version: clinic.encounter(id).version,
        complaint: "Başka",
      } as never);
    expect(saving()).toBe("WRONG_STATUS");
    clinic.clock.now += 25 * HOUR;
    expect(saving()).toBe("LOCKED");
    expect(
      clinic.refusal("encounters.reopen", {
        encounter: id,
        reason: "Yanlış",
      } as never)
    ).toBe("LOCKED");
    clinic.call("encounters.addendum", add);
    const read = clinic.encounter(id);
    expect(read).toMatchObject({
      isLocked: true,
      complaint: "Baş ağrısı",
      addenda: [{ text: "Sonuç geldi", staffName: "Dr. Elif Kaya" }],
    });
    // No other way in: a measurement of it is not written on its own either.
    const measured = read.measurements[0] as Row;
    expect(
      clinic.refusal("forms.measure.remove", versionOf(measured) as never)
    ).toBe("LOCKED");
    // A merge moves it to the file that is kept; what it says is the same.
    const kept = clinic.client("Ayşe Demir");
    clinic.call("party.duplicates.merge", {
      keep: kept.id,
      merge: clinic.ayse.id,
      version: clinic.get("party.client", clinic.ayse.id).version,
    });
    expect(clinic.encounter(id)["client"]).toBe(kept.id);
  });

  it("is not changed by Geri al once it is locked", () => {
    const clinic = openClinic();
    const [id = ""] = clinic.start();
    clinic.save(id, { complaint: "Baş ağrısı" });
    clinic.close(id);
    clinic.clock.now += 25 * HOUR;
    try {
      clinic.engine().undo.undo();
    } catch {
      // Refused: nothing changed.
    }
    expect(clinic.encounter(id)).toMatchObject({
      status: "closed",
      complaint: "Baş ağrısı",
    });
  });

  it("holds its file from destruction only while it is open", () => {
    const clinic = openClinic();
    const [id = ""] = clinic.start();
    const holds = (): (string | null)[] =>
      clinic
        .engine()
        .hooks.disposalHolds.map((find) => find(clinic.ayse.id))
        .filter((why) => why !== null);
    expect(holds()).toEqual(["Kapanmamış görüşme var."]);
    clinic.call("encounters.cancel", { encounter: id, reason: "Yanlış dosya" });
    expect(holds()).toEqual([]);
    expect(
      clinic.refusal("encounters.save", {
        encounter: id,
        version: clinic.encounter(id).version,
      } as never)
    ).toBe("WRONG_STATUS");
  });
});

describe("a group's encounter", () => {
  it("is one for each who came, with a note they share", () => {
    const clinic = openClinic();
    const [veli, can] = [clinic.client("Veli Can"), clinic.client("Can Er")];
    const group = clinic.add("party.group", {
      name: "Öfke grubu",
      members: [clinic.ayse.id, veli.id, can.id],
    });
    const appointment = clinic.book({ client: null, group: group.id });
    clinic.call("calendar.noShow", { appointment, client: can.id });
    const ids = clinic.start({ appointment, client: null, staff: null });
    expect(ids).toHaveLength(2);
    const [first = "", second = ""] = ids;
    expect(clinic.encounter(first)["others"]).toEqual([
      expect.objectContaining({ id: second, status: "open" }),
    ]);
    clinic.call("encounters.shared.save", {
      encounter: first,
      findings: "Ortak konu: öfke",
    });
    expect(clinic.encounter(second)["findings"]).toBe("Ortak konu: öfke");
    clinic.close(first);
    expect(clinic.statusOf(appointment)).not.toBe("done");
    clinic.close(second);
    expect(clinic.statusOf(appointment)).toBe("done");
    const [alone = ""] = clinic.start();
    expect(
      clinic.refusal("encounters.shared.save", {
        encounter: alone,
        findings: "x",
      } as never)
    ).toBe("INVALID");
  });
});

describe("a practice that writes no medicine", () => {
  it("has none in a person's whole file", () => {
    const clinic = openPractice({
      program: definePracticeProgram({
        id: "diet",
        name: "Diet",
        glyph: "program-frame",
        hasMedicines: false,
      }),
    });
    const { id } = clinic.client("Ayşe Yılmaz");
    const names = clinic
      .engine()
      .hooks.dossier.flatMap((find) => find(id).map(({ name }) => name));
    expect(names).toContain("Görüşmeler");
    expect(names).not.toContain("İlaçlar");
  });
});

describe("a practice that writes no diagnosis", () => {
  const program = definePracticeProgram({
    id: "talk",
    name: "Talk",
    glyph: "program-frame",
    modules: MODULE_LIST.filter((module) => module !== "diagnoses"),
  });

  it("has none in a file, a report, a list or a sheet, and calls nobody by theirs", () => {
    const clinic = openClinic({ program });
    clinic.start();
    const { id } = clinic.ayse;
    const [visits] = clinic
      .engine()
      .hooks.dossier.flatMap((find) => find(id))
      .filter(({ name }) => name === "Görüşmeler");
    expect(visits?.columns.map(({ header }) => header)).toEqual([
      "Tarih",
      "Tür",
      "Uzman",
      "Yakınma",
      "Bulgu",
      "Özet",
    ]);
    for (const row of visits?.rows ?? []) expect(row).toHaveLength(6);
    const reports = JSON.stringify(clinic.call("dashboard.report.list", {}));
    expect(reports).not.toContain("Tanı");
    expect(() => clinic.call("forms.code:list", {})).toThrow(/kapalı/);
  });

  it("draws its records without what it does not write", () => {
    const texts = (of: typeof program): string =>
      JSON.stringify(
        recordsOf(of).filter(({ id }) =>
          ["encounter", "followup_rule"].includes(id)
        )
      );
    expect(texts(program)).not.toContain('"diagnoses"');
    expect(texts(program)).not.toContain('"Tanı grubuna göre"');
    const whole = definePracticeProgram({
      id: "all",
      name: "All",
      glyph: "program-frame",
      plans: { isPriced: false },
    });
    expect(texts(whole)).toContain('"diagnoses"');
    expect(texts(whole)).toContain('"Tanı grubuna göre"');
    // Nothing of a plan without prices is put off.
    expect(texts(whole)).not.toContain('"plan_item_postponed","label"');
  });
});
