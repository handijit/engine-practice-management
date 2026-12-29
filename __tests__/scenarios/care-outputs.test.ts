import { describe, expect, it } from "vitest";

import { DAY, openPractice } from "../support/practice";
import type { Values } from "../support/practice";

/** A clinic with a doctor, an examination and a file. */
const openClinic = (address: string | null = "Çınar Sokak 4") => {
  const practice = openPractice();
  const { add, call, client, employee } = practice;
  const company = call<{ version: number }>("core.company.get");
  call("core.company.save", {
    version: company.version,
    name: "Nar Klinik",
    address,
    phone: "0412 000 00 00",
  });
  const doctor = employee("Dr. Elif Kaya");
  const exam = add("services.service", {
    name: "Muayene",
    sale_price: 10_000_000,
    vat_rate: 1000,
    duration: 30,
  });
  const ayse = client("Ayşe Demir");
  /** A printout's words, without its marks and styles. */
  const print = (output: string, record: string, params: Values = {}): string =>
    call<{ html: string }>("outputs.render", { output, record, params })
      .html.replace(/<style[\s\S]*?<\/style>/g, "")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ");
  return {
    ...practice,
    ayse,
    doctor,
    exam,
    print,
    refused: (output: string, record: string, params: Values = {}) =>
      practice.refusal("outputs.render", { output, record, params }),
    book: (startsAt: string, more: Values = {}): string =>
      call<{ id: string }>("calendar.book", {
        client: ayse.id,
        service: exam.id,
        staff: doctor.id,
        startsAt,
        ...more,
      }).id,
    see: (): string =>
      call<{ ids: string[] }>("encounters.open", {
        client: ayse.id,
        staff: doctor.id,
        kind: "Muayene",
      }).ids[0] as string,
  };
};

describe("what a client takes home", () => {
  it("says an animal's owner, kind and weight of that day beside its medicines", () => {
    const { add, animal, call, owner, print, doctor } = openClinic();
    const pamuk = animal("Pamuk", owner("Ece Kaya"), {
      species: "dog",
      breed: "Golden",
    });
    const open = (): string =>
      call<{ ids: string[] }>("encounters.open", {
        client: pamuk.id,
        staff: doctor.id,
        kind: "Muayene",
      }).ids[0] as string;
    const first = open();
    call("encounters.save", {
      encounter: first,
      version: 1,
      medications: [{ name: "Amoksisilin", dose: "250 mg" }],
      summary: "Su verin.",
    });
    const read = (encounter: string) =>
      call<{ weight: unknown }>("encounters.get", { encounter }).weight;
    expect(read(first)).toBeNull();
    // Not weighed, there is no box for it.
    expect(print("prescription-note", first)).not.toContain("KİLO");
    const kilo = add("forms.measure-type", {
      name: "Kilo",
      code: "kilo",
      unit: "kg",
    });
    call("forms.measure.save", {
      client: pamuk.id,
      on: DAY,
      items: [{ type: kilo.id, value: 125_000 }],
    });
    expect(read(first)).toEqual({ value: 125_000, unit: "kg", on: DAY });
    const paper = print("prescription-note", first);
    for (const words of [
      "SAHİP Ece Kaya",
      "KİLO 12,5 kg",
      "TÜR Köpek, Golden",
      "250 mg",
      "Bu not resmî reçete yerine geçmez.",
    ])
      expect(paper).toContain(words);
    // Nobody calls an ambulance for an animal.
    expect(print("info-note", first)).not.toContain("112");
  });

  it("has the medicines, the shared words and the next visit, never the private note", () => {
    const clinic = openClinic();
    const { call, print } = clinic;
    const encounter = clinic.see();
    for (const output of ["prescription-note", "info-note"])
      expect(clinic.refused(output, encounter)).toBe("INVALID");
    call("encounters.save", {
      encounter,
      version: 1,
      summary: "Tuzu azaltın.",
      privateNote: "GİZLİ NOT",
      nextControlOn: "2027-03-22",
      medications: [
        { name: "İlaç A", dose: "5 mg", usage: "Günde 1", duration: "30 gün" },
      ],
    });
    const prescription = print("prescription-note", encounter);
    for (const word of ["İlaç A", "Günde 1", "e-Reçete yerine geçmez"])
      expect(prescription).toContain(word);
    clinic.book("2027-01-05T10:00");
    const note = print("info-note", encounter);
    for (const word of [
      "Tuzu azaltın.",
      "22.03.2027",
      "05.01.2027 10:00",
      "0412 000 00 00 numarasını, acil durumda 112'yi arayınız",
      "Dr. Elif Kaya",
    ])
      expect(note).toContain(word);
    call("encounters.close", {
      encounter,
      services: [{ service: clinic.exam.id, quantity: 2 }],
    });
    const sheet = print("session-sheet", encounter);
    expect(sheet).toContain("Muayene × 2");
    // The table's titles are written alike.
    expect(sheet).toContain("Yapılan Uzman İmza");
    expect(sheet).toContain("Tuzu azaltın.");
    const month = print("session-sheet", clinic.ayse.id, {
      from: "2026-12-01",
      to: "2026-12-31",
    });
    expect(month).toContain("Muayene × 2");
    for (const paper of [prescription, note, sheet, month])
      expect(paper).not.toContain("GİZLİ NOT");
    expect(
      clinic.refused("session-sheet", clinic.ayse.id, { from: "2027-01-01" })
    ).toBe("NOT_FOUND");
    const open = clinic.see();
    expect(print("session-sheet", open)).toContain("Muayene");
    // Finished the next morning, three hours before the hour it began at: it has its start only.
    clinic.clock.now += 21 * 3_600_000;
    call("encounters.close", { encounter: open, services: [] });
    expect(print("session-sheet", open)).toMatch(/GÖRÜŞME 1 .*12:00 Muayene/u);
  });

  it("of an animal is its owner's prescription", () => {
    const clinic = openClinic();
    const pet = clinic.animal("Boncuk", clinic.owner("Ali Can"));
    const [encounter = ""] = clinic.call<{ ids: string[] }>("encounters.open", {
      client: pet.id,
      staff: clinic.doctor.id,
      kind: "Muayene",
    }).ids;
    clinic.call("encounters.save", {
      encounter,
      version: 1,
      medications: [{ name: "Damla" }],
    });
    const paper = clinic.print("prescription-note", encounter);
    expect(paper).toContain("Boncuk");
    expect(paper).not.toContain("e-Reçete");
    // Its sheet is signed by its owner; it has no parent to sign for it.
    const sheet = clinic.print("session-sheet", encounter);
    expect(sheet).toContain("SAHİP");
    expect(sheet).not.toContain("VELİSİ");
  });

  it("is a card without an address while the practice wrote none", () => {
    const clinic = openClinic(null);
    expect(
      clinic.print("appointment-card", clinic.book(`${DAY}T16:00`))
    ).not.toMatch(/undefined|null|Çınar/u);
  });

  it("is a card with the hour of the visit", () => {
    const clinic = openClinic();
    const card = clinic.print("appointment-card", clinic.book(`${DAY}T16:00`));
    for (const word of ["22.12.2026 16:00", "Muayene", "Dr. Elif Kaya"])
      expect(card).toContain(word);
    const room = clinic.add("calendar.resource", {
      name: "Oda 1",
      resource_kind: "room",
    });
    clinic.print(
      "appointment-card",
      clinic.book(`${DAY}T17:00`, { staff: null, resources: [room.id] })
    );
    const group = clinic.add("party.group", {
      name: "Grup",
      members: [clinic.ayse.id, clinic.client("Bora Can").id],
    });
    expect(
      clinic.refused(
        "appointment-card",
        clinic.book(`${DAY}T15:00`, { client: null, group: group.id })
      )
    ).toBe("INVALID");
  });
});

describe("a plan on paper", () => {
  it("has its items by phase and its goals", () => {
    const clinic = openClinic();
    const plan = clinic.add("plans.plan", {
      client: clinic.ayse.id,
      title: "Tedavi planı",
      plan_kind: "treatment",
    });
    expect(clinic.refused("plan", plan.id)).toBe("INVALID");
    for (const phase of ["Acil", "Temel", "Temel"])
      clinic.add("plans.item", {
        plan: plan.id,
        service: clinic.exam.id,
        quantity: 1,
        phase,
        area: "16",
      });
    clinic.add("plans.goal", {
      plan: plan.id,
      level: "long",
      text: "Ağrısız çiğneme",
    });
    const paper = clinic.print("plan", plan.id);
    for (const word of ["ACİL", "TEMEL", "16", "3.000,00", "Ağrısız çiğneme"])
      expect(paper).toContain(word);
    clinic.call("plans.present", { plan: plan.id });
    const { id } = clinic.call<{ id: string }>("plans.revise", {
      plan: plan.id,
      reason: "Yeni bulgu",
    });
    expect(clinic.print("plan", id)).toContain("Sürüm 2");
  });
});

describe("the staff's lists", () => {
  it("are the day by person and whom to call", () => {
    const clinic = openClinic();
    expect(clinic.print("day-list", DAY)).toContain("RANDEVU YOK");
    clinic.book(`${DAY}T16:00`, { note: "Tahlil getirecek" });
    const day = clinic.print("day-list", DAY, { staff: clinic.doctor.id });
    for (const word of ["DR. ELİF KAYA", "16:00 – 16:30", "Tahlil getirecek"])
      expect(day).toContain(word);
    expect(clinic.refused("day-list", "dün")).toBe("INVALID");
    clinic.call("followups.add", {
      client: clinic.ayse.id,
      dueOn: DAY,
      detail: "Sonuç sorulacak",
    });
    const calls = clinic.print("call-list", DAY);
    for (const word of ["Ayşe Demir", "0532", "Sonuç sorulacak"])
      expect(calls).toContain(word);
    expect(clinic.refused("call-list", DAY, { kinds: "x" })).toBe("INVALID");
  });
});
