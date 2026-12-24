import { describe, expect, it } from "vitest";

import { attach, note } from "../support/documents";
import { DAY, openPractice, versionOf } from "../support/practice";
import type { Practice, Row } from "../support/practice";

type Topic = {
  notice: string;
  code: string;
  isRequired: boolean;
  isValid: boolean;
  isCurrent: boolean;
};
type State = {
  mustBeRepresented: boolean;
  representatives: { relation: string; name: string }[];
  topics: Topic[];
};

const publish = (
  clinic: Practice,
  code: string,
  kind: "notice" | "consent",
  text = "Metin"
): Row =>
  clinic.add("consent.notice", { code, title: code, notice_kind: kind, text });
const stateOf = (clinic: Practice, client: Row): State =>
  clinic.call<State>("consent.state", { client: client.id });
const topicOf = (clinic: Practice, client: Row, code: string): Topic =>
  stateOf(clinic, client).topics.find((topic) => topic.code === code) as Topic;
const missingOf = (clinic: Practice, client: Row): string[] =>
  (clinic.file(client.id) as unknown as { consentMissing: string[] })
    .consentMissing;

describe("the texts", () => {
  it("start from the ready drafts, and a changed one is the next version", () => {
    const clinic = openPractice();
    const drafts = () =>
      clinic.call<{ drafts: { code: string }[] }>("consent.draft.list", {})
        .drafts;
    expect(drafts().map(({ code }) => code)).toContain("kvkk");
    const notice = publish(clinic, "kvkk", "notice");
    expect(drafts().map(({ code }) => code)).not.toContain("kvkk");
    expect(notice["revision"]).toBe(1);
    const next = clinic.change("consent.notice", notice, { text: "Yeni" });
    expect(next).toMatchObject({ id: notice.id, revision: 2, text: "Yeni" });
    // Saved without a change there is no new version.
    expect(
      clinic.change("consent.notice", next, { text: "Yeni" })["revision"]
    ).toBe(2);
    expect(clinic.list("consent.notice", { search: "KVKK" }).total).toBe(1);
    expect(
      clinic.list("consent.notice", {
        filters: { kind: ["consent"] },
        sort: { field: "title", direction: "desc" },
      }).total
    ).toBe(0);
    expect(
      clinic.refusal("consent.notice:save", {
        ...versionOf(next),
        notice_kind: "consent",
      })
    ).toBe("INVALID");
    expect(
      clinic.refusal("consent.notice:save", {
        code: "kvkk",
        title: "İkinci",
        notice_kind: "notice",
        text: "Metin",
      })
    ).toBe("CONFLICT");
    expect(clinic.refusal("consent.notice:remove", versionOf(next))).toBe(
      "WRONG_STATUS"
    );
  });

  it("one of the practice's own needs no code", () => {
    const clinic = openPractice();
    const own = clinic.add("consent.notice", {
      title: "Fotoğraf yayımı",
      notice_kind: "consent",
      text: "Metin",
    });
    expect(own["code"]).toMatch(/^metin-/);
  });
});

describe("S08: a consent on paper, and taken back", () => {
  it("keeps its version, its way and the day it was withdrawn", () => {
    const clinic = openPractice();
    const client = clinic.client("Zeynep Karadağ");
    const other = clinic.client("Ali Veli");
    expect(clinic.file(client.id)).toMatchObject({ hasNoticeText: false });
    publish(clinic, "kvkk", "notice");
    const photo = publish(clinic, "photo", "consent");
    expect(missingOf(clinic, client)).toEqual(["kvkk"]);

    const given = {
      client: client.id,
      notice: photo.id,
      given_channel: "paper",
      decision: "given",
    };
    expect(clinic.refusal("consent.record:save", given)).toBe("INVALID");
    expect(
      clinic.refusal("consent.record:save", {
        ...given,
        document: attach(clinic, other.id, "Başkasının"),
      })
    ).toBe("INVALID");
    // Written down without its scan, a signed paper shows nothing.
    expect(
      clinic.refusal("consent.record:save", {
        ...given,
        document: note(clinic, client.id, "Rıza"),
      })
    ).toBe("INVALID");
    const scan = attach(clinic, client.id, "Rıza", {}, "b");
    const record = clinic.add("consent.record", {
      ...given,
      document: scan,
      given_on: "2026-12-20",
      note: "Dergi",
    });
    expect(record).toMatchObject({
      client: client.id,
      topic: "photo",
      revision: 1,
      state: "given",
      decision: "given",
      is_standing: true,
      given_channel: "paper",
      given_on: "2026-12-20",
      note: "Dergi",
    });
    expect(topicOf(clinic, client, "photo")).toMatchObject({
      isValid: true,
      isCurrent: true,
      isRequired: false,
    });
    // The text changes: the answer stands, on an older wording.
    clinic.change("consent.notice", photo, { text: "Yeni metin" });
    expect(
      clinic.call("consent.check", { client: client.id, topic: "photo" })
    ).toMatchObject({ isValid: true, isCurrent: false });

    clinic.later(1);
    const heard: string[] = [];
    clinic
      .engine()
      .hooks.events.on("practice.consent.withdrawn", ({ topic }) =>
        heard.push(topic)
      );
    expect(
      clinic.call("consent.withdraw", {
        client: client.id,
        notice: photo.id,
        channel: "verbal",
        note: "Telefonda söyledi",
      })
    ).toMatchObject({ on: "2026-12-23" });
    expect(heard).toEqual(["photo"]);
    expect(topicOf(clinic, client, "photo").isValid).toBe(false);
    const rows = clinic.list("consent.record", {
      filters: { client: [client.id], notice: [photo.id] },
    }).rows;
    expect(rows.map((row) => row["state"])).toEqual(["withdrawn", "given"]);
    expect(rows[1]).toMatchObject({ is_standing: false, revision: 1 });
    expect(
      clinic.list("consent.record", {
        search: "karadağ",
        filters: { state: ["given"] },
        sort: { field: "given_on", direction: "asc" },
      }).total
    ).toBe(1);
    expect(
      clinic.call<{ rows: { kind: string; detail: string }[] }>(
        "party.timeline",
        { client: client.id, kinds: ["consent"] }
      ).rows
    ).toMatchObject([{ detail: "withdrawn" }, { detail: "given" }]);

    // What was decided is never changed or removed, and holds the file.
    for (const action of ["save", "remove"])
      expect(
        clinic.refusal(`consent.record:${action}`, versionOf(record))
      ).toBe("WRONG_STATUS");
    expect(clinic.get("consent.record", record.id)["note"]).toBe("Dergi");
    expect(
      clinic.refusal(
        "party.client:remove",
        versionOf(clinic.get("party.client", client.id))
      )
    ).toBe("BLOCKED");
  });

  it("a refusal is a decision too, and a day to come is none", () => {
    const clinic = openPractice();
    const client = clinic.client("Zeynep");
    const photo = publish(clinic, "photo", "consent");
    const said = {
      client: client.id,
      notice: photo.id,
      given_channel: "signature",
    };
    // Not saying which it was is no consent.
    for (const unsaid of [{}, { decision: null }, { state: "refused" }])
      expect(
        clinic.answer("consent.record:save", { ...said, ...unsaid })
      ).toMatchObject({ ok: false, fields: [{ field: "decision" }] });
    expect(
      clinic.refusal("consent.record:save", {
        ...said,
        decision: "given",
        given_on: "2027-01-01",
      })
    ).toBe("INVALID");
    expect(
      clinic.add("consent.record", { ...said, decision: "refused" })
    ).toMatchObject({ state: "refused", decision: "refused", given_on: DAY });
    expect(
      clinic.refusal("consent.withdraw", {
        client: client.id,
        notice: photo.id,
        channel: "verbal",
      })
    ).toBe("WRONG_STATUS");
    expect(
      clinic.refusal("consent.record:save", { ...said, notice: client.id })
    ).toBe("INVALID");
    expect(
      clinic.call("consent.check", { client: client.id, topic: "yok" })
    ).toEqual({ isValid: false, isCurrent: false, latest: null });
  });
});

describe("who answers", () => {
  it("a child's parent does, with the bond on the record", () => {
    const clinic = openPractice();
    const notice = publish(clinic, "kvkk", "notice");
    const child = clinic.client("Can Er", { birth_date: "2018-03-01" });
    const said = {
      client: child.id,
      notice: notice.id,
      given_channel: "signature",
    };
    expect(stateOf(clinic, child)).toMatchObject({
      mustBeRepresented: true,
      representatives: [],
    });
    expect(clinic.refusal("consent.record:save", said)).toBe("INVALID");
    const parent = clinic.add("party.relation", {
      client: child.id,
      name: "Ayşe Er",
      relation_kind: "parent",
      can_consent: true,
    });
    expect(stateOf(clinic, child).representatives).toEqual([
      { relation: parent.id, name: "Ayşe Er", kind: "parent" },
    ]);
    const record = clinic.add("consent.record", {
      ...said,
      given_by: parent.id,
    });
    expect(record["given_by_name"]).toBe("Ayşe Er");
    expect(missingOf(clinic, child)).toEqual([]);
    expect(
      clinic.refusal("consent.record:save", { ...said, given_by: child.id })
    ).toBe("NOT_FOUND");
  });

  it("an animal's owner does, by themselves, for every animal", () => {
    const clinic = openPractice();
    const notice = publish(clinic, "kvkk", "notice");
    const owner = clinic.owner("Deniz Ak");
    const [first, second] = [
      clinic.animal("Boncuk", owner),
      clinic.animal("Duman", owner),
    ];
    clinic.add("consent.record", {
      client: first.id,
      notice: notice.id,
      given_channel: "signature",
    });
    expect(stateOf(clinic, second)).toMatchObject({ mustBeRepresented: false });
    expect(topicOf(clinic, second, "kvkk").isValid).toBe(true);
    expect(clinic.list("consent.record").total).toBe(1);
  });

  it("health data asks for consent only where no duty of secrecy stands", () => {
    const clinic = openPractice();
    const client = clinic.client("Zeynep");
    publish(clinic, "saglik-verisi", "consent");
    expect(topicOf(clinic, client, "saglik-verisi").isRequired).toBe(false);
    clinic.call("core.settings.save", {
      key: "consent.healthProfession",
      value: false,
    });
    expect(topicOf(clinic, client, "saglik-verisi").isRequired).toBe(true);
    expect(missingOf(clinic, client)).toEqual(["saglik-verisi"]);
  });
});

describe("two files of one person", () => {
  it("made one never bring a withdrawn consent back", () => {
    const clinic = openPractice();
    const photo = publish(clinic, "photo", "consent");
    const [kept, going] = [clinic.client("Zeynep"), clinic.client("Zeynep K")];
    const say = (client: Row) =>
      clinic.add("consent.record", {
        client: client.id,
        notice: photo.id,
        given_channel: "signature",
        decision: "given",
      });
    say(kept);
    clinic.later(1);
    clinic.call("consent.withdraw", {
      client: kept.id,
      notice: photo.id,
      channel: "verbal",
    });
    clinic.later(1);
    // Given later on the other file, by a card nobody knew to be the same person.
    say(going);
    clinic.call("party.duplicates.merge", {
      keep: kept.id,
      merge: going.id,
      version: clinic.get("party.client", going.id).version,
    });
    expect(topicOf(clinic, kept, "photo").isValid).toBe(false);
    const rows = clinic.list("consent.record", {
      filters: { client: [kept.id] },
    }).rows;
    expect(rows[0]?.["state"]).toBe("lapsed");
    expect(rows).toHaveLength(4);
  });
});
