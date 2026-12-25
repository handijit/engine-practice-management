import { addDays } from "@handijitcom/date";
import {
  definePracticeProgram,
  PRACTICE_RECORD_TYPES,
  practiceReports,
} from "@handijitcom/engine-practice-management";
import { SETTINGS_CHANNELS } from "@handijitcom/engine-kit";
import { initialValues } from "@handijitcom/report";
import type { PracticeWorld } from "@handijitcom/engine-practice-management/sqlite";
import type { TestWorldOptions } from "@handijitcom/engine-practice-management/testing";
import { describe, expect, it } from "vitest";

import { DAY, openPractice, versionOf } from "../support/practice";
import type { Row, Values } from "../support/practice";

type Call = Row & {
  readonly kind: string;
  readonly status: string;
  readonly client: string;
  readonly nextOn: string;
  readonly dueOn: string;
  readonly detail: string;
  readonly staff: string | null;
  readonly recipient: { name: string; phone: string | null; role: string };
};
type View = "done" | "due" | "later";

const openClinic = (options: TestWorldOptions = {}) => {
  const practice = openPractice(options);
  const { add, call, employee, list } = practice;
  const doctor = employee("Dr. Elif Kaya");
  const service = (name: string, more: Values = {}): Row =>
    add("services.service", {
      name,
      sale_price: 1_000_000,
      vat_rate: 1000,
      duration: 30,
      ...more,
    });
  const exam = service("Muayene");
  const ayse = practice.client("Ayşe Demir");
  const calls = (view: View = "due", more: Values = {}): Call[] =>
    call<{ rows: Call[] }>("followups.list", { view, ...more }).rows;
  const visit = (values: Values = {}, close: Values = {}): string => {
    const [encounter = ""] = call<{ ids: string[] }>("encounters.open", {
      client: ayse.id,
      staff: doctor.id,
      kind: "Muayene",
    }).ids;
    if (Object.keys(values).length > 0)
      call("encounters.save", {
        encounter,
        version: call<Row>("encounters.get", { encounter }).version,
        ...values,
      });
    call("encounters.close", { encounter, ...close });
    return encounter;
  };
  const book = (day: string, more: Values = {}): string =>
    call<{ id: string }>("calendar.book", {
      client: ayse.id,
      service: exam.id,
      staff: doctor.id,
      startsAt: `${day}T12:00`,
      ...more,
    }).id;
  const rules = () => list("followups.rule").rows;
  return {
    ...practice,
    ayse,
    book,
    calls,
    doctor,
    exam,
    rule: (trigger: string): Row =>
      rules().find((rule) => rule["trigger"] === trigger) as Row,
    rules,
    scan: () => call<Values>("followups.scan"),
    service,
    today: (): string =>
      new Date(practice.clock.now).toISOString().slice(0, 10),
    visit,
  };
};

describe("the rules of Takip", () => {
  it("has the program's own, which change and are switched off but never go", () => {
    const clinic = openClinic();
    expect(clinic.rules().map(({ name, when }) => [name, when])).toEqual([
      ["Kontrol zamanı", "Kontrol gününden 3 gün önce"],
      ["Yarım plan", "Hatırlatma gününde"],
      ["Uzun süredir gelmeyen", "Son gelişinden 180 gün sonra"],
      ["Belge bitişi", "Belgenin bitişinden 30 gün önce"],
      ["Hakkı azalan", "2 seans kalınca"],
      ["Devamsızlık", "Üst üste 2 kez gelmeyince"],
    ]);
    const control = clinic.rule("control");
    expect(
      clinic.change("followups.rule", control, { control_value: 7 })
    ).toMatchObject({ control_value: 7, when: "Kontrol gününden 7 gün önce" });
    expect(
      clinic.refusal("followups.rule:remove", versionOf(clinic.rule("control")))
    ).toBe("BLOCKED");
    expect(
      clinic.refusal("followups.rule:save", {
        name: "İkinci kontrol",
        trigger: "control",
        control_value: 1,
      })
    ).toBe("CONFLICT");
    expect(
      clinic.refusal("followups.rule:save", {
        ...versionOf(clinic.rule("control")),
        trigger: "service_done",
        steps: "7",
      })
    ).toBe("INVALID");
  });

  it("takes the practice's own steps and refuses what is no list of days", () => {
    const clinic = openClinic();
    const add = (values: Values): Row =>
      clinic.add("followups.rule", {
        name: "Aşı tekrarı",
        trigger: "service_done",
        ...values,
      });
    expect(add({ steps: "21, 42", every: 365 })).toMatchObject({
      steps: "21, 42",
      when: "21, 42 gün sonra, sonra 365 günde bir",
    });
    expect(add({ every: 30 })).toMatchObject({ when: "30 günde bir" });
    for (const steps of ["42, 21", "bir hafta", "1.5", "4000", undefined])
      expect(
        clinic.refusal("followups.rule:save", {
          name: "Yanlış",
          trigger: "service_done",
          steps,
        })
      ).toBe("INVALID");
    const own = add({ steps: "10" });
    const filling = clinic.service("Dolgu", { followup_rule: own.id });
    expect(clinic.get("services.service", filling.id)).toMatchObject({
      followup_rule: own.id,
    });
    expect(clinic.refusal("followups.rule:remove", versionOf(own))).toBe(
      "BLOCKED"
    );
    clinic.change("services.service", filling, { followup_rule: null });
    clinic.call("followups.rule:remove", versionOf(own));
    expect(clinic.rules().some(({ id }) => id === own.id)).toBe(false);
    expect(
      clinic.refusal("services.service:save", {
        name: "Kanal",
        sale_price: 1,
        vat_rate: 1000,
        duration: 30,
        followup_rule: clinic.rule("control").id,
      })
    ).toBe("INVALID");
  });
});

describe("a control", () => {
  it("is written when the encounter closes, for three days before its day (S01)", () => {
    const clinic = openClinic();
    clinic.visit({}, { nextControlOn: "2027-03-22" });
    expect(clinic.calls()).toEqual([]);
    expect(clinic.calls("later")).toMatchObject([
      {
        kind: "control",
        kindLabel: "Kontrol zamanı",
        nextOn: "2027-03-19",
        detail: "Kontrol günü 22.03.2027",
        staff: clinic.doctor.id,
        client: clinic.ayse.id,
      },
    ]);
    // Looking again writes nothing twice.
    expect(clinic.scan()).toEqual({ added: 0, reopened: 0, closed: 0 });
    expect(
      clinic.call<{ followups: Values[] }>("party.open", {
        client: clinic.ayse.id,
      })
    ).toMatchObject({
      followups: [{ kindLabel: "Kontrol zamanı" }],
      nextControlOn: "2027-03-22",
    });
  });

  it("is called in the profession's own words", () => {
    const clinic = openClinic({
      program: definePracticeProgram({
        id: "deneme",
        name: "Deneme",
        glyph: "program-frame",
        terms: {
          "control.time": "Görüşme zamanı",
          "control.day": "Görüşme günü",
          "control.rule": "Görüşme gününden kaç gün önce",
          "control.yours": "görüşmenizin",
        },
      }),
    });
    expect(clinic.rule("control")).toMatchObject({
      name: "Görüşme zamanı",
      when: "Görüşme gününden 3 gün önce",
    });
    clinic.visit({}, { nextControlOn: "2027-03-22" });
    expect(clinic.calls("later")).toMatchObject([
      { kindLabel: "Görüşme zamanı", detail: "Görüşme günü 22.03.2027" },
    ]);
    const key = "messaging.text.followup";
    expect(
      clinic.call<Record<string, { value: string }>>(SETTINGS_CHANNELS.get, {
        keys: [key],
      })[key]?.value
    ).toContain("planlanan görüşmenizin zamanı geldi");
  });

  it("stays through a visit for something else and is over once they came for it", () => {
    const clinic = openClinic();
    clinic.visit({}, { nextControlOn: "2027-03-22" });
    clinic.later(7);
    clinic.visit();
    clinic.scan();
    expect(clinic.calls("later")).toHaveLength(1);
    clinic.later(82);
    expect(clinic.calls()).toHaveLength(1);
    clinic.visit();
    clinic.scan();
    expect(clinic.calls()).toEqual([]);
    expect(clinic.calls("done")).toMatchObject([
      { status: "closed", note: "Geldi." },
    ]);
  });

  it("gives way to a newer control day", () => {
    const clinic = openClinic();
    clinic.visit({}, { nextControlOn: "2027-03-22" });
    clinic.later(7);
    clinic.visit({}, { nextControlOn: "2027-06-22" });
    clinic.scan();
    expect(clinic.calls("later")).toMatchObject([{ nextOn: "2027-06-19" }]);
    expect(clinic.calls("done")).toHaveLength(1);
  });

  it("follows the encounter that is corrected within the day", () => {
    const clinic = openClinic();
    const encounter = clinic.visit({}, { nextControlOn: "2027-03-22" });
    const again = (nextControlOn: string | null): void => {
      clinic.call("encounters.reopen", { encounter, reason: "Gün yanlış" });
      clinic.call("encounters.close", { encounter, nextControlOn });
    };
    again("2027-04-22");
    expect(clinic.calls("later")).toMatchObject([{ nextOn: "2027-04-19" }]);
    again(null);
    expect(clinic.calls("later")).toEqual([]);
  });

  it("is answered by an appointment near its day and asked again when that falls through", () => {
    const clinic = openClinic();
    clinic.visit({}, { nextControlOn: "2027-03-22" });
    // A dressing next week is not the control.
    clinic.book("2026-12-29");
    expect(clinic.calls("later")).toHaveLength(1);
    const appointment = clinic.book("2027-03-22");
    expect(clinic.calls("later")).toEqual([]);
    expect(clinic.calls("done")).toMatchObject([{ status: "booked" }]);
    clinic.scan();
    expect(clinic.calls("done")).toMatchObject([{ status: "booked" }]);
    clinic.call("calendar.cancel", {
      appointment,
      reason: "İşi çıktı",
      by: "client",
    });
    expect(clinic.calls("later")).toMatchObject([
      { status: "open", nextOn: "2027-03-19" },
    ]);
    const late = clinic.book("2027-03-22");
    clinic.later(91);
    clinic.call("calendar.noShow", { appointment: late });
    expect(clinic.calls()).toMatchObject([{ kind: "control" }]);
  });
});

describe("what the night's look finds", () => {
  it("calls whoever has not come for long, unless they have an hour", () => {
    const clinic = openClinic();
    clinic.visit();
    clinic.later(179);
    clinic.scan();
    expect(clinic.calls()).toEqual([]);
    clinic.later(1);
    expect(clinic.scan()).toMatchObject({ added: 1 });
    expect(clinic.calls()).toMatchObject([
      { kind: "no_visit", detail: "Son gelişi 22.12.2026" },
    ]);
    clinic.book(addDays(clinic.today(), 1));
    expect(clinic.calls()).toEqual([]);
  });

  it("does not call a file that is not followed any more", () => {
    const clinic = openClinic();
    clinic.visit({}, { nextControlOn: "2026-12-24" });
    expect(clinic.calls()).toHaveLength(1);
    clinic.change("party.client", clinic.get("party.client", clinic.ayse.id), {
      client_status: "passive",
    });
    expect(clinic.scan()).toMatchObject({ closed: 1 });
    expect(clinic.calls()).toEqual([]);
  });

  it("counts who did not come (S07)", () => {
    const clinic = openClinic();
    const first = clinic.book(DAY, { startsAt: `${DAY}T11:00` });
    clinic.later(1);
    clinic.call("calendar.noShow", { appointment: first });
    expect(clinic.calls()).toEqual([]);
    const second = clinic.book(clinic.today(), {
      startsAt: `${clinic.today()}T11:30`,
    });
    clinic.call("calendar.noShow", { appointment: second });
    expect(clinic.calls()).toMatchObject([
      { kind: "absence", detail: "2 kez gelmedi" },
    ]);
  });

  it("asks for a policy and a paper that run out", () => {
    const clinic = openClinic();
    const institution = clinic.institution("Güven Sigorta");
    clinic.add("party.coverage", {
      client: clinic.ayse.id,
      institution: institution["id"],
      policy_no: "P-1",
      valid_to: "2027-01-10",
    });
    clinic.scan();
    expect(clinic.calls()).toMatchObject([
      { kind: "document_expiry", detail: "Güven Sigorta P-1 · 10.01.2027" },
    ]);
  });

  it("calls by steps after a service, then again every so often", () => {
    const clinic = openClinic();
    const rule = clinic.add("followups.rule", {
      name: "Aşı tekrarı",
      trigger: "service_done",
      steps: "21",
      every: 365,
    });
    const vaccine = clinic.service("Karma aşı", { followup_rule: rule.id });
    clinic.visit({}, { services: [{ service: vaccine.id }] });
    expect(clinic.calls("later")).toMatchObject([
      {
        nextOn: "2027-01-12",
        service: { id: vaccine.id },
        detail: "Karma aşı",
      },
    ]);
    clinic.later(30);
    clinic.scan();
    expect(clinic.calls()).toMatchObject([{ nextOn: "2027-01-12" }]);
    expect(clinic.calls("later")).toMatchObject([{ nextOn: "2028-01-12" }]);
    // The next dose is another count.
    clinic.visit({}, { services: [{ service: vaccine.id }] });
    clinic.scan();
    expect(clinic.calls()).toEqual([]);
    expect(clinic.calls("later")).toMatchObject([{ nextOn: "2027-02-11" }]);
  });

  it("calls by the group a diagnosis is in", () => {
    const clinic = openClinic();
    clinic.add("followups.rule", {
      name: "Diyabet kontrolü",
      trigger: "diagnosis_group",
      chronic_group: "Diyabet",
      every: 90,
    });
    clinic.visit({
      diagnoses: [{ text: "Tip 2 diyabet", chronicGroup: "diyabet" }],
    });
    expect(clinic.calls("later")).toMatchObject([
      { kind: "diagnosis_group", nextOn: "2027-03-22" },
    ]);
  });

  it("opens again by itself what had passed and came back", () => {
    const clinic = openClinic();
    const encounter = clinic.visit({}, { nextControlOn: "2027-03-22" });
    clinic.call("encounters.reopen", { encounter, reason: "Gün yanlış" });
    expect(clinic.scan()).toMatchObject({ closed: 1 });
    clinic.call("encounters.close", { encounter });
    expect(clinic.calls("later")).toMatchObject([
      { status: "open", nextOn: "2027-03-19" },
    ]);
  });
});

describe("a call", () => {
  it("is written by hand, given to somebody, tried, put off and closed", () => {
    const clinic = openClinic();
    const { ayse, call, calls, doctor } = clinic;
    call("followups.add", {
      client: ayse.id,
      dueOn: DAY,
      detail: "Tahlil sonucunu sor",
      staff: doctor.id,
    });
    const now = (): Call => calls()[0] as Call;
    expect(now()).toMatchObject({
      kind: "manual",
      staffName: "Dr. Elif Kaya",
      recipient: { name: "Ayşe Demir", role: "self" },
    });
    expect(calls("due", { staff: doctor.id, search: "ayşe" })).toHaveLength(1);
    expect(calls("due", { client: ayse.id, kinds: ["control"] })).toEqual([]);
    call("followups.assign", { ...versionOf(now()), staff: null });
    expect(now().staff).toBeNull();
    call("followups.result", {
      ...versionOf(now()),
      outcome: "unreachable",
      nextOn: addDays(DAY, 2),
    });
    const [later] = calls("later");
    expect(later).toMatchObject({ status: "retry", nextOn: "2026-12-24" });
    call("followups.postpone", {
      ...versionOf(later as Call),
      until: "2026-12-30",
    });
    call("followups.close", {
      ...versionOf(calls("later")[0] as Call),
      note: "Gerek kalmadı",
    });
    const [done] = calls("done");
    expect(done).toMatchObject({ status: "closed", statusLabel: "Kapandı" });
    call("followups.reopen", versionOf(done as Call));
    call("followups.result", { ...versionOf(now()), outcome: "declined" });
    expect(calls("done")).toMatchObject([{ status: "dismissed" }]);
  });

  it("is answered by the appointment given from its row", () => {
    const clinic = openClinic();
    clinic.call("followups.add", {
      client: clinic.ayse.id,
      dueOn: DAY,
      detail: "Yarım kalan iş",
    });
    clinic.book("2026-12-28", { followup: clinic.calls()[0]?.id });
    expect(clinic.calls("done")).toMatchObject([{ status: "booked" }]);
  });

  it("goes to the new person when somebody leaves, and with its file when it is destroyed", () => {
    const clinic = openClinic();
    const { call, calls, client, doctor, employee } = clinic;
    const other = employee("Dr. Can Er");
    const veli = client("Veli Can");
    for (const file of [clinic.ayse, veli])
      call("followups.add", {
        client: file.id,
        dueOn: DAY,
        detail: "Ara",
        staff: doctor.id,
      });
    expect(
      call<{ work: Values[] }>("staff.handover.preview", {
        staff: doctor.id,
        leftOn: DAY,
      }).work
    ).toContainEqual({ key: "followups", label: "Açık takip", count: 2 });
    call("staff.handover.run", {
      staff: doctor.id,
      leftOn: DAY,
      targets: [other.id],
    });
    expect(calls().map(({ staff }) => staff)).toEqual([other.id, other.id]);
  });
});

describe("a message", () => {
  const recipient = (clinic: ReturnType<typeof openClinic>, file: Row) =>
    clinic.call<Call["recipient"]>("messaging.recipient", { client: file.id });

  it("goes to the person, a child's relative or an animal's owner", () => {
    const clinic = openClinic();
    const { add, animal, client, owner } = clinic;
    expect(recipient(clinic, clinic.ayse)).toMatchObject({
      name: "Ayşe Demir",
      role: "self",
    });
    const child = client("Can Demir", { birth_date: "2018-05-01" });
    expect(recipient(clinic, child).role).toBe("self");
    add("party.relation", {
      client: child.id,
      name: "Fatma Demir",
      phone: "0532 555 11 22",
      relation_kind: "parent",
      can_be_informed: true,
    });
    expect(recipient(clinic, child)).toEqual({
      name: "Fatma Demir",
      phone: "+905325551122",
      role: "relative",
    });
    // A grown person answers for themselves, unless they left no number.
    const old = client("Hasan Demir", {
      birth_date: "1940-05-01",
      phone: null,
    });
    expect(recipient(clinic, old)).toMatchObject({ phone: null, role: "self" });
    add("party.relation", {
      client: old.id,
      name: "Zeki Demir",
      phone: "0532 555 11 33",
      relation_kind: "relative",
      can_be_informed: true,
    });
    expect(recipient(clinic, old).name).toBe("Zeki Demir");
    const pet = animal("Boncuk", owner("Mert Ak"));
    expect(recipient(clinic, pet)).toMatchObject({
      name: "Mert Ak",
      role: "owner",
    });
  });

  it("calls an owner once for all their animals, by name and phone", () => {
    const clinic = openClinic();
    const { animal, call, calls, owner } = clinic;
    const zeynep = owner("Zeynep Demir", { phone: "0532 555 12 34" });
    const mert = owner("Mert Ak");
    const minnos = animal("Minnoş", zeynep);
    const pasa = animal("Paşa", zeynep);
    const zeytin = animal("Zeytin", mert);
    for (const [pet, dueOn] of [
      [zeytin, addDays(DAY, 1)],
      [pasa, addDays(DAY, 2)],
      [minnos, DAY],
    ] as const)
      call("followups.add", { client: pet.id, dueOn, detail: "Aransın" });
    clinic.later(3);
    // Zeynep's two stand together, though Mert's day is between them.
    expect(calls().map(({ client }) => client)).toEqual([
      minnos.id,
      pasa.id,
      zeytin.id,
    ]);
    expect(calls()[0]?.recipient).toEqual({
      name: "Zeynep Demir",
      phone: "+905325551234",
      role: "owner",
    });
    const found = (search: string): string[] =>
      calls("due", { search }).map(({ client }) => client);
    expect(found("zeynep")).toEqual([minnos.id, pasa.id]);
    expect(found("5551234")).toEqual([minnos.id, pasa.id]);
    expect(found("zeytin")).toEqual([zeytin.id]);
  });

  it("reminds of tomorrow's appointments once, and again when the hour changes", () => {
    const clinic = openClinic();
    const { ayse, book, call } = clinic;
    const appointment = book("2026-12-23");
    const rows = () =>
      call<{ rows: Values[] }>("calendar.reminders.list", {}).rows;
    expect(rows()).toMatchObject([
      {
        appointment,
        client: ayse.id,
        who: "Ayşe Demir",
        staffName: "Dr. Elif Kaya",
        startsAt: "2026-12-23T12:00",
        remindedAt: null,
      },
    ]);
    call("calendar.reminded", { appointment, client: ayse.id });
    expect(rows()[0]?.["remindedAt"]).toEqual(expect.any(String));
    call("calendar.move", { appointment, startsAt: "2026-12-23T15:00" });
    expect(rows()).toMatchObject([{ remindedAt: null }]);
    call("calendar.reminded", { appointment, client: ayse.id });
    call("calendar.reminded", {
      appointment,
      client: ayse.id,
      isReminded: false,
    });
    expect(rows()).toMatchObject([{ remindedAt: null }]);
    expect(
      clinic.refusal("calendar.reminded", {
        appointment: ayse.id,
        client: ayse.id,
      })
    ).toBe("NOT_FOUND");
  });
});

describe("whom to remind", () => {
  type Listed = { from: string; to: string; rows: { startsAt: string }[] };
  const listed = ({ call }: ReturnType<typeof openClinic>) => {
    const { from, to, rows } = call<Listed>("calendar.reminders.list", {});
    return [from, to, ...rows.map(({ startsAt }) => startsAt.slice(0, 10))];
  };

  // Tuesday 22 December is the clinic's first day; it is open Monday to Friday.
  it.each([
    ["Tuesday", 0, ["2026-12-23", "2026-12-23", "2026-12-23"]],
    ["Wednesday", 1, ["2026-12-24", "2026-12-24", "2026-12-24"]],
    ["Thursday", 2, ["2026-12-25", "2026-12-25", "2026-12-25"]],
    [
      "Friday",
      3,
      ["2026-12-26", "2026-12-28", "2026-12-26", "2026-12-27", "2026-12-28"],
    ],
    ["Saturday", 4, ["2026-12-27", "2026-12-28", "2026-12-27", "2026-12-28"]],
    ["Sunday", 5, ["2026-12-28", "2026-12-28", "2026-12-28"]],
    ["Monday", 6, ["2026-12-29", "2026-12-29", "2026-12-29"]],
  ] as const)(
    "is, on a %s, everyone up to the next open day",
    (_name, days, expected) => {
      const clinic = openClinic();
      for (let on = 23; on <= 30; on += 1)
        clinic.book(`2026-12-${String(on)}`, { override: "Acil" });
      clinic.later(days);
      expect(listed(clinic)).toEqual(expected);
    }
  );

  it("passes over a holiday and a long weekend, and stays at tomorrow when no open day is near", () => {
    const clinic = openClinic();
    const close = (date: string) =>
      clinic.call("calendar.closedDays.save", { date, name: "Tatil" });
    close("2026-12-23");
    expect(listed(clinic)).toEqual(["2026-12-23", "2026-12-24"]);
    for (const date of ["2026-12-25", "2026-12-28", "2026-12-29"]) close(date);
    clinic.later(2);
    expect(listed(clinic)).toEqual(["2026-12-25", "2026-12-30"]);
    for (let ahead = 1; ahead <= 14; ahead += 1)
      close(addDays("2026-12-24", ahead));
    expect(listed(clinic)).toEqual(["2026-12-25", "2026-12-25"]);
  });
});

describe("a call and its file", () => {
  it("is in the person's own request and goes when the file is destroyed", () => {
    const clinic = openClinic();
    clinic.visit({}, { nextControlOn: "2027-03-22" });
    const { hooks } = clinic.engine();
    expect(
      hooks.dossier
        .flatMap((sheets) => sheets(clinic.ayse.id))
        .find(({ name }) => name === "Takip")?.rows
    ).toHaveLength(1);
    expect(
      hooks.disposalGroups
        .flatMap((groups) =>
          groups({
            contacts: [],
            files: [clinic.ayse.id],
            ids: [],
            method: "delete",
          })
        )
        .find(({ table }) => table.name === "reminder_followup")?.ids
    ).toHaveLength(1);
  });
});

describe("a sector's own reason to call", () => {
  it("has its word, its list and its line in the report, and an appointment answers it when it may", () => {
    let world: PracticeWorld | undefined;
    const clinic = openClinic({
      program: definePracticeProgram({
        id: "deneme",
        name: "Deneme",
        glyph: "program-frame",
        followups: [
          { id: "vaccine", label: "Aşı zamanı", isAnsweredByBooking: true },
          { id: "result", label: "Bekleyen sonuç" },
        ],
      }),
      sector: {
        operations: (opened) => {
          world = opened;
          return {};
        },
      },
    });
    for (const [trigger, detail] of [
      ["vaccine", "Karma aşı"],
      ["result", "İstem 12"],
    ] as const)
      world?.services.followups.add({
        trigger,
        subject: {
          type: PRACTICE_RECORD_TYPES.client,
          id: clinic.ayse.id,
        },
        dueOn: DAY,
        detail,
      });
    expect(clinic.calls("due", { kinds: ["vaccine"] })).toMatchObject([
      { kindLabel: "Aşı zamanı", detail: "Karma aşı", service: null },
    ]);
    // Nothing looks for them: neither the night nor a closed encounter takes them away.
    clinic.scan();
    clinic.visit();
    expect(clinic.calls()).toHaveLength(2);
    clinic.book("2026-12-28");
    expect(clinic.calls().map(({ kind }) => kind)).toEqual(["result"]);
    expect(clinic.calls("done")).toMatchObject([
      { kind: "vaccine", status: "booked" },
    ]);
    expect(
      clinic
        .call<{ rows: { values: { kind: string } }[] }>(
          "dashboard.report.page",
          {
            id: "followups",
            request: {
              filters: initialValues(
                practiceReports(String).find(
                  ({ id }) => id === "followups"
                ) as never,
                DAY
              ),
            },
          }
        )
        .rows.map(({ values }) => values.kind)
        .toSorted((one, other) => one.localeCompare(other, "tr"))
    ).toEqual(["Aşı zamanı", "Bekleyen sonuç"]);
  });
});
