import { describe, expect, it } from "vitest";

import { openPractice, tl } from "../support/practice";
import type { Values } from "../support/practice";

const IN = "2026-12-23T12:00";
const OUT = "2026-12-26T12:00";

/** A clinic with one cage for one, a night's price and an animal's file. */
const openHotel = () => {
  const practice = openPractice();
  const { add, call, client, answer, employee } = practice;
  const night = add("services.service", {
    name: "Pansiyon",
    sale_price: 5_000_000,
    vat_rate: 1000,
    duration: 30,
  });
  const exam = add("services.service", {
    name: "Muayene",
    sale_price: 10_000_000,
    vat_rate: 1000,
    duration: 30,
  });
  const cage = add("calendar.resource", {
    name: "Kafes 1",
    resource_kind: "cage",
    all_day: true,
  });
  const pamuk = client("Pamuk");
  const doctor = employee("Dr. Elif Kaya");
  const stay = (more: Values = {}): Values => ({
    client: pamuk.id,
    service: night.id,
    resources: [cage.id],
    kind: "overnight",
    startsAt: IN,
    endsAt: OUT,
    ...more,
  });
  return {
    ...practice,
    doctor,
    exam,
    night,
    pamuk,
    stay,
    /** What the program says to a write it does not do. */
    refused: (channel: string, input: Values): string => {
      const given = answer<{ ok: boolean; message: string }>(channel, input);
      expect(given.ok).toBe(false);
      return given.message;
    },
    book: (more: Values = {}): string =>
      call<{ id: string }>("calendar.book", stay(more)).id,
    see: (appointment: string) =>
      call<{ status: string; endsAt: string }>("calendar.open", {
        appointment,
      }),
    debt: (appointment: string) =>
      call<{ open: number } | null>("billing.stay.debt", { appointment }),
  };
};

describe("an overnight stay", () => {
  it("ends when it leaves: its nights are owed and its cage is free", () => {
    const hotel = openHotel();
    const { book, call, client, debt, later, refused, see } = hotel;
    const id = book();
    expect(refused("calendar.leave", { appointment: id, nights: 3 })).toBe(
      "Çıkış yapmak için önce “Geldi” işaretlenmiş olmalı."
    );
    later(1);
    call("calendar.arrive", { appointment: id });
    expect(refused("calendar.finish", { appointment: id })).toBe(
      "Gece kalış “Çıkış yap” ile biter."
    );
    const next = {
      client: client("Boncuk").id,
      startsAt: "2026-12-25T16:00",
      endsAt: "2026-12-27T12:00",
    };
    expect(refused("calendar.book", hotel.stay(next))).not.toBe("");
    expect(debt(id)).toBeNull();
    // Two days later instead of three: the cage is somebody else's from that hour.
    later(2);
    call("calendar.leave", { appointment: id, nights: 2 });
    expect(see(id)).toMatchObject({ status: "done" });
    expect(see(id).endsAt < OUT).toBe(true);
    expect(debt(id)).toMatchObject({ open: tl(1_000) });
    expect(book(next)).toBeTruthy();
  });

  it("is taken back with what it owed, and is charged again by its real nights", () => {
    const { book, call, debt, later, see } = openHotel();
    const id = book();
    later(1);
    call("calendar.arrive", { appointment: id });
    // It left a day after the one it was booked for.
    later(4);
    call("calendar.leave", { appointment: id, nights: 4 });
    expect(see(id).endsAt).toBe(OUT);
    call("calendar.reopen", { appointment: id });
    expect(see(id).status).toBe("planned");
    expect(debt(id)).toBeNull();
    call("calendar.arrive", { appointment: id });
    call("calendar.leave", { appointment: id, nights: 3 });
    expect(debt(id)).toMatchObject({ open: tl(1_500) });
  });

  it("goes on after an examination during it, whose work alone that charges", () => {
    const { book, call, debt, doctor, exam, later, see } = openHotel();
    const id = book();
    later(1);
    call("calendar.arrive", { appointment: id });
    const [encounter] = call<{ ids: string[] }>("encounters.open", {
      appointment: id,
      staff: doctor.id,
      kind: "Muayene",
    }).ids;
    call("encounters.close", {
      encounter,
      services: [{ service: exam.id, quantity: 1 }],
    });
    expect(see(id).status).toBe("arrived");
    expect(debt(id)).toBeNull();
    call("calendar.leave", { appointment: id, nights: 1 });
    expect(debt(id)).toMatchObject({ open: tl(500) });
  });

  it("is only a stay's, and offers a night where nights are asked for", () => {
    const { book, call, exam, night, pamuk, refused } = openHotel();
    const visit = book({
      service: exam.id,
      kind: "normal",
      startsAt: "2026-12-28T10:00",
      endsAt: null,
    });
    expect(refused("calendar.leave", { appointment: visit, nights: 1 })).toBe(
      "Bu kayıt gece kalış değil."
    );
    book();
    const usual = (kind: string): unknown =>
      call<{ service: unknown }>("calendar.usualService", {
        client: pamuk.id,
        kind,
      }).service;
    expect(usual("overnight")).toMatchObject({ id: night.id });
    expect(usual("visit")).toMatchObject({ id: exam.id });
  });
});
