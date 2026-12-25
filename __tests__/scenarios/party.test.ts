import { definePracticeProgram } from "@handijitcom/engine-practice-management";
import { describe, expect, it } from "vitest";

import { DAY, openPractice, tl, versionOf } from "../support/practice";
import type { Row } from "../support/practice";

const VET = definePracticeProgram({
  id: "vet",
  name: "Vet",
  glyph: "program-frame",
  clients: "animals",
});

type Page = { rows: Row[]; total: number };

describe("a person's file", () => {
  it("has a number, its own fields and its card's", () => {
    const clinic = openPractice();
    const zeynep = clinic.client("Zeynep Karadağ", {
      birth_date: "1990-05-01",
      sex: "female",
      source_channel: "Komşusu",
      alert_note: "Penisilin alerjisi",
      opening_balance: tl(400),
    });
    expect(zeynep).toMatchObject({
      name: "Zeynep Karadağ",
      file_no: "00001",
      sex: "female",
      client_status: "active",
      source_channel: "Komşusu",
      alert_note: "Penisilin alerjisi",
      balance: tl(400),
      last_visit: null,
    });
    const next = clinic.change("party.client", zeynep, {
      name: "Zeynep Demir",
      source_channel: null,
      file_no: "K-12",
    });
    expect(next).toMatchObject({
      name: "Zeynep Demir",
      file_no: "K-12",
      source_channel: null,
      birth_date: "1990-05-01",
    });
    expect(clinic.list("party.dossier").rows[0]).toMatchObject({
      name: "Zeynep Demir",
    });
    // Left empty while editing, the number stays.
    expect(
      clinic.change("party.client", next, { file_no: null })["file_no"]
    ).toBe("K-12");
  });

  it("takes a paper file's number once, and gives the next free one", () => {
    const clinic = openPractice();
    clinic.client("Ali Can", { file_no: "00001" });
    expect(clinic.client("Veli Can")["file_no"]).toBe("00002");
    expect(() => clinic.client("Ece Can", { file_no: "00001" })).toThrow(
      /Ali Can/
    );
  });

  it("is found by the phone of the parent who calls, which stands where a child has none", () => {
    const clinic = openPractice();
    const child = clinic.client("Ela Şahin", { birth_date: "2020-01-01" });
    clinic.client("Can Ak", { phone: "0532 555 44 33" });
    clinic.add("party.relation", {
      client: child.id,
      name: "Fatma Şahin",
      phone: "0537 444 55 66",
      relation_kind: "parent",
      can_be_informed: true,
    });
    const listed = (search: string) =>
      clinic.list("party.client", { search }).rows;
    const found = (text: string) =>
      clinic
        .call<{ title: string }[]>("shell.search", { text })
        .map(({ title }) => title);
    for (const text of [
      "0537 444 55 66",
      "05374445566",
      "5374445566",
      "5566",
    ]) {
      expect(listed(text), text).toMatchObject([
        { name: "Ela Şahin", relative_phone: "+905374445566" },
      ]);
      expect(found(text), text).toEqual(["Ela Şahin"]);
    }
    expect(listed("0537 444 55 67")).toEqual([]);
    expect(listed("4433")).toMatchObject([
      { name: "Can Ak", relative_phone: null },
    ]);
  });

  it("is listed by what it is and found by name, number and phone", () => {
    const clinic = openPractice();
    const doctor = clinic.employee("Dr. Ayşe Tan");
    const ali = clinic.client("Ali Can", {
      phone: "0532 555 44 33",
      primary_staff: doctor.id,
    });
    clinic.client("Veli Can", { client_status: "prospect" });
    const names = (query: object): unknown[] =>
      clinic.list("party.client", { ...query }).rows.map((row) => row["name"]);
    expect(names({ filters: { staff: [doctor.id] } })).toEqual(["Ali Can"]);
    expect(names({ filters: { status: ["prospect"] } })).toEqual(["Veli Can"]);
    expect(names({ filters: { status: [], staff: [] } })).toHaveLength(2);
    expect(names({ search: "0532 555 44 33" })).toEqual(["Ali Can"]);
    expect(names({ search: "00002" })).toEqual(["Veli Can"]);
    expect(names({ sort: { field: "file_no", direction: "desc" } })).toEqual([
      "Veli Can",
      "Ali Can",
    ]);
    expect(clinic.file(ali.id)).toMatchObject({
      primaryStaff: "Dr. Ayşe Tan",
      payer: null,
    });
    expect(
      clinic.call<{ title: string }[]>("shell.search", { text: "ali" })
    ).toMatchObject([{ title: "Ali Can" }]);
  });

  it("is removed while it is empty, and comes back", () => {
    const clinic = openPractice();
    const ali = clinic.client("Ali Can");
    const gone = clinic.call<Row>("party.client:remove", versionOf(ali));
    expect(clinic.list("party.client").total).toBe(0);
    clinic.call("party.client:restore", versionOf(gone));
    expect(clinic.list("party.client").rows[0]).toMatchObject({
      id: ali.id,
      file_no: "00001",
    });
    const axa = clinic.institution("Anadolu Sigorta");
    clinic.add("party.coverage", { client: ali.id, institution: axa.id });
    const again = clinic.get("party.client", ali.id);
    expect(clinic.refusal("party.client:remove", versionOf(again))).toBe(
      "BLOCKED"
    );
  });

  it("begins as a pre-registration and becomes active", () => {
    const clinic = openPractice();
    const ali = clinic.client("Ali Can", { client_status: "prospect" });
    expect(clinic.call("party.activate", { client: ali.id })).toMatchObject({
      client_status: "active",
    });
    expect(clinic.refusal("party.activate", { client: ali.id })).toBe(
      "WRONG_STATUS"
    );
    expect(clinic.refusal("party.open", { client: "yok" })).toBe("NOT_FOUND");
  });
});

describe("an animal's file", () => {
  it("is its owner's: the card, the account and the debt", () => {
    const clinic = openPractice();
    const ece = clinic.owner("Ece Kaya", { opening_balance: tl(150) });
    const boncuk = clinic.animal("Boncuk", ece, { sex: "female" });
    clinic.animal("Karabaş", ece);
    expect(boncuk).toMatchObject({
      name: "Boncuk",
      owner: ece.id,
      owner_phone: ece["phone"],
      file_no: "00001",
    });
    expect(clinic.get("party.owner", ece.id)["animals"]).toBe(2);
    expect(clinic.file(boncuk.id)).toMatchObject({
      account: { balance: tl(150) },
    });
    // Found by its owner's name and phone too.
    expect(clinic.list("party.animal", { search: "ece" }).total).toBe(2);
    expect(
      clinic.list("party.animal", { filters: { owner: [ece.id] } }).total
    ).toBe(2);
    expect(clinic.list("party.dossier", { search: "kaya" }).rows).toMatchObject(
      [{ owner_name: "Ece Kaya" }, { owner_name: "Ece Kaya" }]
    );
    // The owner is no patient, and stays while an animal has them.
    expect(clinic.list("party.client").total).toBe(0);
    expect(
      clinic.refusal(
        "party.owner:remove",
        versionOf(clinic.get("party.owner", ece.id))
      )
    ).toBe("BLOCKED");
  });

  it("is known by its chip, which no two animals have", () => {
    const clinic = openPractice({
      program: VET,
    });
    const ece = clinic.owner("Ece Kaya");
    const pamuk = clinic.animal("Pamuk", ece, {
      species: "dog",
      breed: "Golden",
      neutered: "yes",
      color: "Sarı",
      microchip: "900 012 000 111 222",
      passport_no: "TR-55",
      alert_note: "Tavuk alerjisi",
    });
    expect(pamuk).toMatchObject({
      species: "dog",
      breed: "Golden",
      neutered: "yes",
      color: "Sarı",
      microchip: "900012000111222",
      passport_no: "TR-55",
    });
    const twin = clinic.animal("Pamuk", clinic.owner("Can Demir"));
    expect(twin).toMatchObject({ neutered: "unknown", microchip: null });
    expect(
      clinic.refusal("party.animal:save", {
        ...versionOf(twin),
        microchip: "900012000111222",
      })
    ).toBe("CONFLICT");
    // Saved again with its own chip, it is no other's.
    clinic.change("party.animal", pamuk, { microchip: "900012000111222" });
    expect(
      clinic.list("party.animal", { search: "900012000111222" }).total
    ).toBe(1);
    expect(
      clinic.list("party.animal", { filters: { species: ["dog"] } }).total
    ).toBe(1);
    expect(
      clinic
        .call<{ subtitle: string }[]>("shell.search", { text: "pamuk" })
        .map(({ subtitle }) => subtitle.split(" · ")[0])
    ).toEqual(["Ece Kaya", "Can Demir"]);
  });

  it("finds an animal by its name, its owner, their phone or its microchip", () => {
    const clinic = openPractice({ program: VET });
    const minnos = clinic.animal(
      "Minnoş",
      clinic.owner("Zeynep Demir", { phone: "0532 555 12 34" }),
      { microchip: "900012000111222" }
    );
    clinic.animal("Paşa", clinic.owner("Mert Ak"));
    for (const text of [
      "minnoş",
      "zeynep",
      "0532 555 12 34",
      "05325551234",
      "1234",
      "900012000111222",
    ]) {
      expect(
        clinic
          .call<{ id: string; kind: string }[]>("shell.search", { text })
          .filter(({ kind }) => kind === "animal")
          .map(({ id }) => id),
        text
      ).toEqual([minnos.id]);
      expect(
        clinic.list("party.animal", { search: text }).rows.map(({ id }) => id),
        text
      ).toEqual([minnos.id]);
    }
  });

  it("names an animal with its owner where the day's work is listed, and shows its warning", () => {
    const clinic = openPractice();
    const doctor = clinic.employee("Dr. Elif Kaya");
    const exam = clinic.add("services.service", {
      name: "Muayene",
      sale_price: 1_000_000,
      vat_rate: 1000,
      duration: 30,
    });
    const minnos = clinic.animal("Minnoş", clinic.owner("Zeynep Demir"), {
      alert_note: "Penisilin alerjisi",
    });
    const who = "Minnoş · Zeynep Demir";
    const { id } = clinic.call<{ id: string }>("calendar.book", {
      client: minnos.id,
      service: exam.id,
      staff: doctor.id,
      startsAt: `${DAY}T14:00`,
    });
    expect(clinic.call("calendar.open", { appointment: id })).toMatchObject({
      who,
    });
    expect(
      clinic.list("calendar.appointment", { search: "zeynep" }).rows[0]
    ).toMatchObject({ who });
    const [encounter = ""] = clinic.call<{ ids: string[] }>("encounters.open", {
      client: minnos.id,
      staff: doctor.id,
      kind: "Muayene",
    }).ids;
    expect(clinic.call("encounters.get", { encounter })).toMatchObject({
      alert: "Penisilin alerjisi",
    });
    expect(
      clinic.list("encounters.encounter", { search: "zeynep" }).rows[0]
    ).toMatchObject({ client_name: who });
    // A person is only themselves.
    const can = clinic.client("Can Demir");
    clinic.call("encounters.open", {
      client: can.id,
      staff: doctor.id,
      kind: "Muayene",
    });
    expect(
      clinic.list("encounters.encounter", { search: "can" }).rows[0]
    ).toMatchObject({ client_name: "Can Demir" });
  });

  it("keeps what only the file that goes knew of it", () => {
    const clinic = openPractice();
    const ece = clinic.owner("Ece Kaya");
    const kept = clinic.animal("Pamuk", ece, { breed: "Golden" });
    const going = clinic.animal("Pamuk", ece, {
      species: "dog",
      breed: "Kırma",
      neutered: "no",
      microchip: "900001",
    });
    clinic.call("party.duplicates.merge", {
      keep: kept.id,
      merge: going.id,
      version: going.version,
    });
    expect(clinic.get("party.animal", kept.id)).toMatchObject({
      species: "dog",
      breed: "Golden",
      neutered: "no",
      microchip: "900001",
    });
    // What the kept one says itself is not written over.
    const third = clinic.animal("Pamuk", ece, { neutered: "yes" });
    clinic.call("party.duplicates.merge", {
      keep: kept.id,
      merge: third.id,
      version: third.version,
    });
    expect(clinic.get("party.animal", kept.id)).toMatchObject({
      neutered: "no",
    });
  });

  it("follows its new owner's account", () => {
    const clinic = openPractice();
    const ece = clinic.owner("Ece Kaya");
    const can = clinic.owner("Can Demir", { opening_balance: tl(90) });
    const boncuk = clinic.animal("Boncuk", ece);
    clinic.change("party.animal", boncuk, { owner: can.id });
    expect(clinic.file(boncuk.id)).toMatchObject({
      account: { balance: tl(90) },
    });
    clinic.change("party.owner", can, { name: "Can Demirci" });
    expect(clinic.list("party.animal", { search: "demirci" }).total).toBe(1);
    const gone = clinic.call<Row>(
      "party.animal:remove",
      versionOf(clinic.get("party.animal", boncuk.id))
    );
    clinic.call("party.animal:restore", versionOf(gone));
  });

  it("is read by the pickers and changed on its own page", () => {
    const clinic = openPractice();
    const ali = clinic.client("Ali Can");
    const file = clinic.get("party.dossier", ali.id);
    for (const step of ["save", "remove", "restore"])
      expect(clinic.refusal(`party.dossier:${step}`, versionOf(file))).toBe(
        "WRONG_STATUS"
      );
  });
});

describe("a relative", () => {
  it("has a card, their marks, and pays when they are the payer", () => {
    const clinic = openPractice();
    const child = clinic.client("Deniz Kaya");
    const mother = clinic.add("party.relation", {
      client: child.id,
      name: "Ayla Kaya",
      phone: "0533 111 22 33",
      relation_kind: "parent",
      can_consent: true,
      is_payer: true,
      is_primary: true,
    });
    expect(clinic.file(child.id)).toMatchObject({
      payer: { name: "Ayla Kaya" },
      relations: [{ name: "Ayla Kaya", can_consent: true, is_payer: true }],
    });
    // The same person is one card for two children, by name and phone.
    const brother = clinic.client("Ege Kaya");
    clinic.add("party.relation", {
      client: brother.id,
      name: "Ayla Kaya",
      phone: "0533 111 22 33",
    });
    expect(
      clinic.read("SELECT id FROM party_contact WHERE name = 'Ayla Kaya'")
    ).toHaveLength(1);

    // One pays and one is called first: the mark moves.
    const father = clinic.add("party.relation", {
      client: child.id,
      name: "Can Kaya",
      is_payer: true,
      is_primary: true,
      note: "Akşam arayın",
    });
    expect(clinic.file(child.id)).toMatchObject({
      payer: { name: "Can Kaya" },
    });
    expect(clinic.get("party.relation", mother.id)).toMatchObject({
      is_payer: false,
      is_primary: false,
      can_consent: true,
    });
    const renamed = clinic.change("party.relation", father, {
      name: "Can Kayaoğlu",
    });
    expect(renamed["name"]).toBe("Can Kayaoğlu");
    expect(
      clinic.refusal("party.relation:save", {
        ...versionOf(father),
        note: "eski",
      })
    ).toBe("VERSION_CONFLICT");

    const gone = clinic.call<Row>("party.relation:remove", versionOf(renamed));
    expect(clinic.file(child.id).payer).toBeNull();
    clinic.call("party.relation:restore", versionOf(gone));
    expect(clinic.file(child.id)).toMatchObject({
      payer: { name: "Can Kayaoğlu" },
    });
    const back = clinic.list("party.relation", {
      filters: { client: [child.id] },
      search: "kayaoğlu",
    }).rows[0] as Row;
    clinic.change("party.relation", back, { is_payer: false });
    expect(clinic.file(child.id).payer).toBeNull();
    expect(
      clinic
        .list("party.relation", {
          filters: { client: [child.id] },
          sort: { field: "relation_kind", direction: "desc" },
        })
        .rows.map((row) => row["name"])
    ).toEqual(["Ayla Kaya", "Can Kayaoğlu"]);
  });

  it("who does not pay leaves and returns without touching the account", () => {
    const clinic = openPractice();
    const ali = clinic.client("Ali Can");
    const friend = clinic.add("party.relation", {
      client: ali.id,
      name: "Efe Tan",
    });
    const gone = clinic.call<Row>("party.relation:remove", versionOf(friend));
    clinic.call("party.relation:restore", versionOf(gone));
    expect(clinic.file(ali.id).payer).toBeNull();
  });

  it("stays on the file it was added to, and an animal's is its owner", () => {
    const clinic = openPractice();
    const ali = clinic.client("Ali Can");
    const veli = clinic.client("Veli Can");
    const link = clinic.add("party.relation", { client: ali.id, name: "Efe" });
    expect(
      clinic.refusal("party.relation:save", {
        ...versionOf(link),
        client: veli.id,
      })
    ).toBe("INVALID");
    const boncuk = clinic.animal("Boncuk", clinic.owner("Ece Kaya"));
    expect(
      clinic.refusal("party.relation:save", { client: boncuk.id, name: "Efe" })
    ).toBe("INVALID");
  });

  it("who is a patient too carries a new name to their own file", () => {
    const clinic = openPractice();
    const ali = clinic.client("Ali Can");
    const efe = clinic.client("Efe Tan", { phone: "0533 222 33 44" });
    const link = clinic.add("party.relation", {
      client: ali.id,
      name: "Efe Tan",
      phone: "0533 222 33 44",
    });
    clinic.change("party.relation", link, { name: "Efe Tanrıkulu" });
    expect(clinic.get("party.dossier", efe.id)["name"]).toBe("Efe Tanrıkulu");
    // Someone's relative is not removed with their own empty file.
    expect(
      clinic.refusal(
        "party.client:remove",
        versionOf(clinic.get("party.client", efe.id))
      )
    ).toBe("BLOCKED");
  });
});

describe("institutions, policies and groups", () => {
  it("an institution has a kind, a balance and its clients", () => {
    const clinic = openPractice();
    const axa = clinic.institution("Anadolu Sigorta", {
      opening_balance: tl(1_000),
    });
    const firm = clinic.institution("Demir A.Ş.", { kind: "company" });
    expect(axa).toMatchObject({ kind: "insurance", balance: tl(1_000) });
    expect(
      clinic.list("party.institution", { filters: { kind: ["company"] } }).rows
    ).toMatchObject([{ id: firm.id }]);
    const ali = clinic.client("Ali Can");
    const policy = clinic.add("party.coverage", {
      client: ali.id,
      institution: axa.id,
      policy_no: "P-1",
      valid_from: "2026-01-01",
      valid_to: "2026-12-31",
    });
    clinic.add("party.coverage", { client: ali.id, institution: firm.id });
    clinic.add("party.coverage", {
      client: ali.id,
      institution: firm.id,
      valid_from: "2027-01-01",
    });
    clinic.add("party.coverage", {
      client: ali.id,
      institution: firm.id,
      valid_to: "2026-01-31",
    });
    expect(clinic.get("party.institution", axa.id)["clients"]).toBe(1);
    expect(clinic.refusal("party.institution:remove", versionOf(axa))).toBe(
      "BLOCKED"
    );
    expect(
      clinic.file(ali.id).coverages.filter((each) => each.is_valid)
    ).toHaveLength(2);
    expect(
      clinic.refusal("party.coverage:save", {
        ...versionOf(policy),
        valid_to: "2025-01-01",
      })
    ).toBe("INVALID");
    const ending = (from: string | null, to: string | null): number =>
      clinic.list("party.coverage", { filters: { ends: { from, to } } }).total;
    expect(ending("2026-12-01", "2026-12-31")).toBe(1);
    expect(ending(null, "2026-06-30")).toBe(1);
    expect(ending("2026-12-01", null)).toBe(1);
    const empty = clinic.institution("Boş Dernek", { kind: "association" });
    clinic.call("party.institution:remove", versionOf(empty));
  });

  it("a group has at least two members and keeps who joined when", () => {
    const clinic = openPractice();
    const [ali, ece, can] = ["Ali Can", "Ece Can", "Can Can"].map((name) =>
      clinic.client(name)
    ) as [Row, Row, Row];
    expect(
      clinic.refusal("party.group:save", { name: "Çift", members: [ali.id] })
    ).toBe("INVALID");
    const group = clinic.add("party.group", {
      name: "Can ailesi",
      group_kind: "family",
      members: [ali.id, ece.id],
    });
    expect(group["member_count"]).toBe(2);
    clinic.later(3);
    const changed = clinic.change("party.group", group, {
      members: [ali.id, can.id],
    });
    expect(changed["members"]).toEqual([ali.id, can.id]);
    expect(
      clinic.read(
        "SELECT joined_on FROM practice_client_group_member WHERE deleted_at IS NULL ORDER BY joined_on"
      )
    ).toEqual([{ joined_on: "2026-12-22" }, { joined_on: "2026-12-25" }]);
    const of = (id: string): number =>
      clinic.list("party.group", { filters: { client: [id] } }).total;
    expect([of(can.id), of(ece.id)]).toEqual([1, 0]);
    expect(
      clinic.list("party.group", { filters: { client: [], kind: ["family"] } })
        .total
    ).toBe(1);
    expect(clinic.file(can.id).groups).toEqual([
      { id: group.id, name: "Can ailesi" },
    ]);
  });
});

describe("the account", () => {
  it("answers the balance, the statement and the debtors", () => {
    const clinic = openPractice();
    const ali = clinic.client("Ali Can", { opening_balance: tl(400) });
    const axa = clinic.institution("Anadolu Sigorta", {
      opening_balance: tl(900),
    });
    const ece = clinic.owner("Ece Kaya", {
      phone: null,
      opening_balance: tl(5),
    });
    const { accountId } = clinic.file(ali.id);
    expect(
      clinic.call("party.account.state", { account: accountId })
    ).toMatchObject({ balance: tl(400), overdueAmount: 0 });
    expect(
      clinic.call("party.account.statement", { account: accountId })
    ).toMatchObject({ closing: tl(400) });
    expect(
      clinic.call<{ rows: unknown[] }>("party.account.statement", {
        account: accountId,
        from: "2027-01-01",
        to: "2027-01-31",
      }).rows
    ).toEqual([]);
    const debtors = clinic.call<Page>("party.account.debtors", {});
    expect(debtors.total).toBe(3);
    const of = (name: string) =>
      debtors.rows.find((row) => row["name"] === name);
    expect(of("Ali Can")).toMatchObject({
      client: ali.id,
      isInstitution: false,
    });
    expect(of(axa["name"] as string)).toMatchObject({
      client: null,
      isInstitution: true,
    });
    expect(of(ece["name"] as string)).toMatchObject({ phone: null });
    expect(
      clinic.call<Page>("party.account.debtors", { overdue: true }).total
    ).toBe(0);
  });
});

describe("two files of one person", () => {
  it("become one, and nothing either knew is lost", () => {
    const clinic = openPractice();
    const doctor = clinic.employee("Dr. Ayşe Tan");
    const kept = clinic.client("Zeynep Karadağ", {
      phone: "0532 100 90 90",
      alert_note: "Penisilin alerjisi",
      opening_balance: tl(100),
    });
    const going = clinic.client("Zeynep Karadag", {
      phone: "0532 100 90 90",
      alert_note: "Kalp pili",
      sex: "female",
      source_channel: "Afiş",
      primary_staff: doctor.id,
      opening_balance: tl(50),
    });
    const other = clinic.client("Ali Can");
    const axa = clinic.institution("Anadolu Sigorta");
    clinic.add("party.coverage", { client: going.id, institution: axa.id });
    // Both files are in the couple; the one that goes is in another group too.
    clinic.add("party.group", {
      name: "Çift",
      group_kind: "couple",
      members: [kept.id, going.id, other.id],
    });
    clinic.add("party.group", { name: "Grup", members: [going.id, other.id] });

    const found = clinic.call<Row[]>("party.duplicates.find", {
      name: "Zeynep Karadağ",
      phone: "0532 100 90 90",
      exclude: kept.id,
    });
    expect(found).toMatchObject([{ id: going.id, file_no: "00002" }]);
    // A person of the staff or a relative is no file.
    expect(clinic.call("party.duplicates.find", { name: "Ayşe Tan" })).toEqual(
      []
    );

    const version = clinic.get("party.client", going.id).version;
    expect(
      clinic.refusal("party.duplicates.merge", {
        keep: kept.id,
        merge: going.id,
        version: version + 9,
      })
    ).toBe("CONFLICT");
    expect(
      clinic.refusal("party.duplicates.merge", {
        keep: kept.id,
        merge: kept.id,
        version,
      })
    ).toBe("INVALID");
    const one = clinic.call<Row>("party.duplicates.merge", {
      keep: kept.id,
      merge: going.id,
      version,
    });
    expect(one).toMatchObject({
      id: kept.id,
      alert_note: "Penisilin alerjisi\nKalp pili",
      sex: "female",
      source_channel: "Afiş",
      primary_staff: doctor.id,
      balance: tl(150),
    });
    const file = clinic.file(kept.id);
    expect(file.coverages).toHaveLength(1);
    expect(file.groups).toHaveLength(2);
    expect(clinic.list("party.client").total).toBe(2);
  });

  it("of one owner's animal become one; a person's and an animal's do not", () => {
    const clinic = openPractice();
    const ece = clinic.owner("Ece Kaya");
    const [first, second] = [
      clinic.animal("Boncuk", ece),
      clinic.animal("Boncuk", ece, { alert_note: "Isırır" }),
    ];
    const stray = clinic.animal("Boncuk", clinic.owner("Can Demir"));
    const ali = clinic.client("Ali Can");
    const merge = (keep: Row, going: Row) => ({
      keep: keep.id,
      merge: going.id,
      version: going.version,
    });
    expect(clinic.refusal("party.duplicates.merge", merge(first, stray))).toBe(
      "INVALID"
    );
    expect(clinic.refusal("party.duplicates.merge", merge(ali, stray))).toBe(
      "INVALID"
    );
    expect(
      clinic.call("party.duplicates.merge", merge(first, second))
    ).toMatchObject({ alert_note: "Isırır", client_status: "active" });
    expect(clinic.list("party.animal").total).toBe(2);
  });

  it("move with an owner's card and an institution's account", () => {
    const clinic = openPractice();
    const [ece, twin] = [clinic.owner("Ece Kaya"), clinic.owner("Ece Kaya")];
    const boncuk = clinic.animal("Boncuk", twin);
    const { party } = clinic.engine().services;
    party.contacts.merge({
      keepId: ece.id as never,
      mergeId: twin.id as never,
      mergeVersion: party.contacts.get(twin.id as never)?.version as number,
    });
    expect(clinic.get("party.animal", boncuk.id)["owner"]).toBe(ece.id);
    expect(clinic.get("party.owner", ece.id)["animals"]).toBe(1);
  });
});

describe("a new file on one screen", () => {
  const openDesk = (kind: "person" | "animal") => {
    const clinic = openPractice(kind === "animal" ? { program: VET } : {});
    const notice = clinic.add("consent.notice", {
      code: "kvkk",
      title: "Aydınlatma",
      notice_kind: "notice",
      text: "Metin",
    });
    return {
      ...clinic,
      told: { notice: notice.id, channel: "verbal" },
      total: (channel: string) => clinic.list(channel).total,
    };
  };

  it("writes the person, the relative, who pays and the notice together", () => {
    const desk = openDesk("person");
    const axa = desk.institution("AXA Sigorta");
    const { id } = desk.call<{ id: string }>("party.enroll", {
      client: { name: "Ela Demir", phone: "0532 100 90 90" },
      relation: {
        name: "Ayşe Demir",
        phone: "0532 100 90 91",
        relation_kind: "parent",
        can_consent: true,
      },
      coverage: { institution: axa.id, policy_no: "P-1" },
      told: desk.told,
    });
    const file = desk.file(id);
    expect(file).toMatchObject({
      client: { name: "Ela Demir" },
      relations: [{ name: "Ayşe Demir" }],
      coverages: [{ policy_no: "P-1" }],
      consentMissing: [],
    });
    expect(desk.list("consent.record").rows).toMatchObject([
      { client: id, given_by_name: "Ayşe Demir" },
    ]);
  });

  it("leaves nothing behind when one of them is refused", () => {
    const desk = openDesk("person");
    const client = { name: "Ela Demir", phone: "0532 100 90 90" };
    for (const wrong of [
      { client: { ...client, name: "" } },
      { client, coverage: { institution: "yok" } },
      { client, told: { ...desk.told, notice: "yok" } },
    ])
      desk.refusal("party.enroll", wrong);
    expect(desk.total("party.client")).toBe(0);
    desk.call("party.enroll", { client });
    expect(desk.total("party.client")).toBe(1);
  });

  it("opens an animal's file under a new owner or a known one", () => {
    const desk = openDesk("animal");
    const owner = { name: "Can Er", phone: "0532 100 90 92" };
    desk.refusal("party.enroll", { client: { name: "" }, owner });
    expect(desk.total("party.owner")).toBe(0);
    desk.call("party.enroll", {
      client: { name: "Duman", species: "cat" },
      owner,
      told: desk.told,
    });
    const [known] = desk.list("party.owner").rows;
    desk.call("party.enroll", {
      client: { name: "Boncuk", species: "cat" },
      owner: known?.id,
    });
    expect([desk.total("party.owner"), desk.total("party.animal")]).toEqual([
      1, 2,
    ]);
  });
});
