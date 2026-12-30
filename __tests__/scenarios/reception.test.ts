import { describe, expect, it } from "vitest";

import { openPractice, tl } from "../support/practice";
import type { Row, Values } from "../support/practice";

type Admitted = { readonly id: string; readonly queueNo: number };

/** An outpatient clinic with a doctor, an examination of 1.000 lira and two files. */
const openDesk = () => {
  const practice = openPractice();
  const { add, answer, call, client, employee, list } = practice;
  const doctor = employee("Dr. Elif Kaya");
  const service = (name: string, lira = 1000): Row =>
    add("services.service", {
      name,
      sale_price: lira * 10_000,
      vat_rate: 1000,
      duration: 30,
    });
  const exam = service("Muayene");
  const ayse = client("Ayşe Demir");
  return {
    ...practice,
    ayse,
    bora: client("Bora Can"),
    doctor,
    exam,
    service,
    admit: (more: Values = {}): Admitted =>
      call<Admitted>("reception.admit", {
        client: ayse.id,
        staff: doctor.id,
        services: [{ service: exam.id }],
        ...more,
      }),
    visits: (filters: Values = {}): Row[] =>
      list("reception.visit", { filters }).rows,
    charges: (): Row[] =>
      list("billing.charge", {
        filters: { client: [ayse.id], status: ["open", "paid"] },
      }).rows,
    owes: (of: Row = ayse): number =>
      (practice.file(of.id).account as { balance: number }).balance,
    see: (reception: string, more: Values = {}): string =>
      call<{ ids: string[] }>("encounters.open", {
        reception,
        kind: "Muayene",
        ...more,
      }).ids[0] as string,
    refusal: (channel: string, input: unknown): string => {
      const given = answer<{
        ok: boolean;
        message: string;
        fields: { message: string }[];
      }>(channel, input);
      expect(given.ok).toBe(false);
      return given.fields[0]?.message ?? given.message;
    },
  };
};

describe("the desk", () => {
  it("takes an appointment in only under the file it was given to", () => {
    const desk = openDesk();
    const { id: appointment } = desk.call<{ id: string }>("calendar.book", {
      client: desk.ayse.id,
      service: desk.exam.id,
      staff: desk.doctor.id,
      startsAt: "2026-12-22T14:00",
    });
    expect(
      desk.refusal("reception.admit", {
        client: desk.bora.id,
        staff: desk.doctor.id,
        appointment,
        services: [],
      })
    ).toBe("Bu randevu seçtiğiniz dosyanın değil; dosyayı yeniden seçin.");
    expect(desk.visits()).toEqual([]);
    desk.admit({ appointment, services: [] });
    expect(desk.visits()).toMatchObject([{ client: desk.ayse.id }]);
  });

  it("gives a number, charges what they came for, and the work is not charged again", () => {
    const desk = openDesk();
    const { call } = desk;
    const first = desk.admit();
    const second = desk.admit({ client: desk.bora.id, services: [] });
    expect([first.queueNo, second.queueNo]).toEqual([1, 2]);
    expect(desk.owes()).toBe(tl(1000));
    expect(call("billing.reception.debt", { visit: first.id })).toMatchObject({
      open: tl(1000),
      charges: [{ amount: tl(1000) }],
    });
    expect(call("billing.reception.debt", { visit: second.id })).toBeNull();
    expect(desk.visits({ status: ["waiting"] })).toMatchObject([
      {
        queue_no: 1,
        arrived_time: "12:00",
        services: "Muayene",
        client_share: tl(1000),
        reception_status: "waiting",
      },
      { queue_no: 2, services: null, client_share: null },
    ]);
    expect(desk.refusal("reception.admit", { client: desk.ayse.id })).toContain(
      "zaten kabul"
    );
    const test = desk.service("EKG", 400);
    const encounter = desk.see(first.id);
    expect(desk.get("reception.visit", first.id)["reception_status"]).toBe(
      "in_room"
    );
    call("encounters.close", {
      encounter,
      services: [{ service: desk.exam.id, quantity: 2 }, { service: test.id }],
    });
    // One examination was charged at the desk; the second and the test are not.
    expect(desk.owes()).toBe(tl(2400));
    expect(desk.get("reception.visit", first.id)["reception_status"]).toBe(
      "done"
    );
    call("encounters.reopen", { encounter, reason: "Eksik yazıldı" });
    expect(desk.owes()).toBe(tl(1000));
    call("encounters.close", {
      encounter,
      services: [{ service: desk.exam.id }],
    });
    expect(desk.owes()).toBe(tl(1000));
    // The numbers begin again in the morning.
    desk.later(1);
    expect(desk.admit().queueNo).toBe(1);
  });

  it("credits whoever saw the client, and counts the desk's charge once", () => {
    const desk = openDesk();
    const { call } = desk;
    const other = desk.employee("Dr. Can Ak");
    const { id } = desk.admit({ staff: null });
    call("reception.assign", { visit: id, staff: desk.doctor.id });
    call("reception.call", { visit: id });
    call("reception.call", { visit: id });
    const services = [{ service: desk.exam.id }];
    const encounter = desk.see(id, { staff: other.id });
    call("encounters.close", { encounter, services });
    expect(desk.charges()).toMatchObject([{ staff: other.id }]);
    expect(desk.refusal("encounters.open", { reception: id, kind: "K" })).toBe(
      "Bu kabul bitti."
    );
    desk.later(1);
    const next = desk.admit().id;
    const [one, two] = [desk.see(next), desk.see(next, { staff: other.id })];
    call("encounters.close", { encounter: one, services });
    call("encounters.close", { encounter: two, services });
    expect(desk.charges()).toHaveLength(3);
  });

  it("takes an appointment's client, doctor and hour", () => {
    const desk = openDesk();
    const { id: appointment } = desk.call<{ id: string }>("calendar.book", {
      client: desk.ayse.id,
      service: desk.exam.id,
      staff: desk.doctor.id,
      startsAt: "2026-12-22T14:00",
    });
    const { id } = desk.admit({ client: null, staff: null, appointment });
    expect(desk.get("calendar.appointment", appointment)).toMatchObject({
      appointment_status: "arrived",
    });
    expect(desk.get("reception.visit", id)).toMatchObject({
      client: desk.ayse.id,
      staff: desk.doctor.id,
    });
    const encounter = desk.see(id);
    desk.call("encounters.close", {
      encounter,
      services: [{ service: desk.exam.id }],
    });
    expect(desk.get("calendar.appointment", appointment)).toMatchObject({
      appointment_status: "done",
    });
    expect(desk.refusal("reception.admit", {})).toBe("Dosya seçin.");
  });

  it("does not charge what was bought before", () => {
    const desk = openDesk();
    const pack = desk.add("services.package", {
      name: "Muayene paketi",
      service: desk.exam.id,
      sessions: 2,
      sale_price: 18_000_000,
      vat_rate: 1000,
    });
    desk.call("plans.package.sell", { client: desk.ayse.id, package: pack.id });
    const { id } = desk.admit();
    expect(desk.owes()).toBe(tl(1800));
    desk.call("encounters.close", {
      encounter: desk.see(id),
      services: [{ service: desk.exam.id }],
    });
    expect(desk.owes()).toBe(tl(1800));
  });

  it("asks a part of an institution only by a policy in force", () => {
    const desk = openDesk();
    const insurer = desk.institution("Ege Sigorta");
    desk.add("services.coverage-rule", {
      institution: insurer.id,
      service: desk.exam.id,
      share_kind: "percent",
      rate: 8000,
    });
    const policy = desk.add("party.coverage", {
      client: desk.ayse.id,
      institution: insurer.id,
      policy_no: "P-1",
    });
    const { id } = desk.admit();
    expect(desk.visits()[0]).toMatchObject({ institution: insurer.id });
    expect(desk.owes()).toBeLessThan(tl(1000));
    desk.call("reception.left", { visit: id, reason: "Beklemedi" });
    expect(desk.owes()).toBe(0);
    expect(desk.refusal("reception.call", { visit: id })).toContain("ayrılmış");
    const without = desk.admit({ coverage: null });
    expect(desk.owes()).toBe(tl(1000));
    desk.call("reception.left", { visit: without.id, reason: "Beklemedi" });
    expect(
      desk.refusal("reception.admit", {
        client: desk.bora.id,
        coverage: policy.id,
      })
    ).toContain("poliçe");
    desk.admit({ coverage: policy.id });
  });

  it("does not let go of someone who is being seen", () => {
    const desk = openDesk();
    const { id } = desk.admit();
    desk.see(id);
    expect(
      desk.refusal("reception.left", { visit: id, reason: "Beklemedi" })
    ).toContain("açık görüşme");
    expect(desk.refusal("reception.call", { visit: desk.ayse.id })).toBe(
      "Kabul bulunamadı."
    );
    expect(
      desk.refusal("encounters.open", { reception: desk.ayse.id, kind: "K" })
    ).toBe("Kabul bulunamadı.");
    expect(
      desk.answer<{ ok: boolean }>("reception.visit:remove", {
        id,
        version: 1,
      }).ok
    ).toBe(false);
  });

  it("prints a slip without a name, with what is to be paid when asked", () => {
    const desk = openDesk();
    const { id } = desk.admit();
    const slip = (record: string, params: Values = {}): string =>
      desk.call<{ html: string }>("outputs.render", {
        output: "queue-slip",
        record,
        params,
      }).html;
    expect(slip(id)).toContain("Dr. Elif Kaya");
    expect(slip(id)).not.toContain("Ayşe");
    expect(slip(id)).not.toContain("Ödenecek");
    expect(slip(id, { withCharges: true })).toContain("Ödenecek");
    const bare = desk.admit({
      client: desk.bora.id,
      staff: null,
      services: [],
    });
    expect(slip(bare.id, { withCharges: true })).not.toContain("Ödenecek");
  });

  it("leaves no one waiting for a doctor who left", () => {
    const desk = openDesk();
    const { id } = desk.admit();
    const other = desk.employee("Dr. Can Ak");
    desk.call("staff.handover.run", {
      staff: desk.doctor.id,
      leftOn: "2026-12-22",
      targets: [other.id],
    });
    expect(desk.get("reception.visit", id)["staff"]).toBeNull();
  });
});
