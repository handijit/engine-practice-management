import { formatDay } from "@handijitcom/app-kit";
import { searchText } from "@handijitcom/data";
import type { JournalEntry } from "@handijitcom/data/sqlite";
import type { ContactId } from "@handijitcom/domain-party";
import type { PartyStore } from "@handijitcom/domain-party/sqlite";
import { practiceError } from "@handijitcom/engine-practice-management";
import type { EngineContext } from "@handijitcom/engine-kit/sqlite";

import { dayOf } from "./files";
import { PRACTICE_TABLE } from "./schema";

/** The events domain-party writes for two cards, and the engine for two files of one animal. */
const CARD = {
  table: "party_contact",
  merged: "party.contact.merged",
  unmerged: "party.contact.unmerged",
} as const;
const FILE = {
  table: PRACTICE_TABLE.client.name,
  merged: "practice.client.merged",
  unmerged: "practice.client.unmerged",
} as const;
/** What `contacts.derived` closes a look with. */
const DERIVED = "party.contact.derived";
const CALLS = "reminder_followup";
const UNMERGED: readonly unknown[] = [CARD.unmerged, FILE.unmerged];

const PAGE = 1000;

/** What an entry wrote, per column `[before, after]`. */
type Changes = Readonly<Record<string, readonly [unknown, unknown]>>;
const changesOf = (entry: JournalEntry): Changes =>
  entry.changes as unknown as Changes;

/** The seqs a merge, or its taking back, wrote; its event is the last of them. */
type Span = { readonly first: number; readonly last: number };
const spanOf = (event: JournalEntry): Span => ({
  first: event.changes["first"] as number,
  last: event.seq,
});

const isIn =
  (spans: readonly Span[]) =>
  ({ seq }: JournalEntry): boolean =>
    spans.some(({ first, last }) => seq >= first && seq <= last);

/** The file that went into another, and what its merge wrote. */
type MergedFile = {
  readonly id: string;
  readonly name: string;
  readonly contactId: string | null;
  readonly span: Span;
};

/** One file made two again. */
type FileUnmerge = {
  /** Joins two files of one animal, so that it can be taken back. */
  readonly note: (fromId: string, toId: string, merge: () => void) => void;
  /** The last file merged into this one; null when none is, or an earlier version did it. */
  readonly last: (keepId: string) => MergedFile | null;
  /** Every row the merge moved goes back; refused once the user wrote anything for the one file. */
  readonly take: (keepId: string, merged: MergedFile) => void;
};

/**
 * Takes a merge of two files back from what the journal says it wrote. A person's is their card's
 * and domain-party's to undo; an animal's has no card, and is undone here the same way.
 */
const createFileUnmerge = (
  { data }: Pick<EngineContext, "data">,
  {
    lookAgain,
    party,
  }: {
    /** The night's look: a card that comes back asks for it by itself, an animal's file here. */
    readonly lookAgain: () => void;
    readonly party: PartyStore;
  }
): FileUnmerge => {
  const { db, journal } = data;

  const read = function* (after: number, upTo = Infinity) {
    for (let from = after; ;) {
      const page = journal.read({ after: from, limit: PAGE });
      for (const entry of page) {
        if (entry.seq > upTo) return;
        yield entry;
      }
      if (page.length < PAGE) return;
      from = (page.at(-1) as JournalEntry).seq;
    }
  };

  const last: FileUnmerge["last"] = (keepId) => {
    const gone = db
      .prepare(
        `SELECT c.id, c.display_name AS name, c.kind, c.contact_id AS contactId
         FROM data_merge_map m JOIN practice_client c ON c.id = m.old_id
         WHERE m.table_name = ? AND m.new_id = ? AND m.deleted_at IS NULL
         ORDER BY m.rowid DESC LIMIT 1`
      )
      .get(FILE.table, keepId) as
      | {
          id: string;
          name: string;
          kind: "animal" | "person";
          contactId: string | null;
        }
      | undefined;
    if (gone === undefined) return null;
    const isAnimal = gone.kind === "animal";
    const { merged, table } = isAnimal ? FILE : CARD;
    const event = journal
      .read({
        table,
        rowId: isAnimal ? gone.id : (gone.contactId as string),
        limit: Number.MAX_SAFE_INTEGER,
      })
      .findLast(({ changes }) => changes["event"] === merged);
    return event === undefined
      ? null
      : {
          id: gone.id,
          name: gone.name,
          contactId: isAnimal ? null : gone.contactId,
          span: spanOf(event),
        };
  };

  /** The calls among them that are of one of the files now, a removed one too. */
  const callsOf = (
    entries: readonly JournalEntry[],
    files: ReadonlySet<unknown>
  ): ReadonlySet<string> => {
    const subject = db.prepare(
      "SELECT subject_id AS id FROM reminder_followup WHERE id = ?"
    );
    return new Set(
      [...new Set(entries.map(({ rowId }) => rowId))].filter((id) =>
        files.has((subject.get(id) as { id: string } | undefined)?.id)
      )
    );
  };

  /**
   * Refuses once the user wrote anything for the one file: whose it is nobody can tell. Answers
   * what the night's look wrote on the calls of the two files since: nobody's work.
   */
  const lookedSince = (
    span: Span,
    files: ReadonlySet<unknown>
  ): readonly JournalEntry[] => {
    // Another merge into the same file that was taken back since left nothing behind.
    const undone: Span[] = [];
    const looks: Span[] = [];
    const takenBack = new Set<number>();
    const named: JournalEntry[] = [];
    const written: JournalEntry[] = [];
    for (const entry of read(span.last)) {
      const { changes, op, table } = entry;
      if (op === "event") {
        if (changes["event"] === DERIVED) looks.push(spanOf(entry));
        if (!UNMERGED.includes(changes["event"])) continue;
        undone.push(spanOf(entry), changes["merge"] as unknown as Span);
        for (const seq of (changes["derived"] ?? []) as number[])
          takenBack.add(seq);
      } else if (table === CALLS) written.push(entry);
      else if (
        Object.values(changesOf(entry)).some(
          (pair) => Array.isArray(pair) && pair.some((each) => files.has(each))
        )
      )
        named.push(entry);
    }
    const isLook = isIn(looks);
    const isUndone = isIn(undone);
    const ours = callsOf(written, files);
    const calls = written.filter(({ rowId }) => ours.has(rowId));
    const looked = calls.filter(isLook);
    const opened = new Set(
      looked.filter(({ op }) => op === "insert").map(({ rowId }) => rowId)
    );
    const byUser = calls.filter((entry) => !isLook(entry) && !isUndone(entry));
    const later =
      named.find((entry) => !isUndone(entry)) ??
      byUser.find(({ op, rowId }) => op === "insert" || opened.has(rowId));
    if (later !== undefined)
      throw practiceError(
        "BLOCKED",
        `Birleştirmeden sonra yeni kayıt yazıldı (${formatDay(dayOf(later.at) as string)}); hangi dosyaya ait olduğu bilinemez, birleştirme geri alınamaz.`
      );
    const touched = new Set(byUser.map(({ rowId }) => rowId));
    return looked.filter(
      ({ rowId, seq }) => !touched.has(rowId) && !takenBack.has(seq)
    );
  };

  /** Writes back what an entry found, if what it left still stands. */
  const putBack = ({ changes, op, rowId, table, version }: JournalEntry) => {
    const now = data.now();
    const columns: Changes =
      op === "insert"
        ? { deleted_at: [now, null] }
        : (changes as unknown as Changes);
    const names = Object.keys(columns);
    const row = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(rowId) as
      Record<string, unknown> | undefined;
    if (
      row === undefined ||
      names.some(
        (name) =>
          !Object.hasOwn(row, name) ||
          (row[name] ?? null) !== (columns[name]?.[1] ?? null)
      )
    )
      throw practiceError(
        "BLOCKED",
        "Birleştirmede taşınan bir kayıt sonradan değişti; birleştirme geri alınamaz."
      );
    const next = version === null ? null : (row["version"] as number) + 1;
    try {
      db.prepare(
        `UPDATE ${table} SET ${[
          ...names.map((name) => `${name} = ?`),
          ...(next === null ? [] : ["version = ?", "updated_at = ?"]),
        ].join(", ")} WHERE id = ?`
      ).run(
        ...(names.map((name) => columns[name]?.[0] ?? null) as (
          number | string | null
        )[]),
        ...(next === null ? [] : [next, now]),
        rowId
      );
    } catch {
      // Another live row has taken its place meanwhile (a chip, a number).
      throw practiceError(
        "BLOCKED",
        "Geri gelecek dosyanın bir numarası artık başka bir dosyada; önce onu değiştirin."
      );
    }
    journal.append({
      table,
      rowId,
      op: op === "insert" ? "delete" : op === "delete" ? "restore" : "update",
      version: next,
      changes: Object.fromEntries(
        names.map((name) => [name, [columns[name]?.[1], columns[name]?.[0]]])
      ),
    });
  };

  /** The words a file is found by follow its columns; the journal does not keep them. */
  const foldSearch = (id: string): void => {
    const { search } = PRACTICE_TABLE.client;
    const row = db
      .prepare("SELECT * FROM practice_client WHERE id = ?")
      .get(id) as Record<string, string>;
    db.prepare("UPDATE practice_client SET search = ? WHERE id = ?").run(
      searchText(...search.map((column) => row[column] as string)),
      id
    );
  };

  const takeAnimal = (keepId: string, { id, span }: MergedFile): void => {
    const first = journal.lastSeq() + 1;
    for (const entry of [...read(span.first - 1, span.last)].toReversed())
      if (entry.op !== "event") putBack(entry);
    foldSearch(keepId);
    journal.event({
      type: FILE.unmerged,
      table: FILE.table,
      rowId: id,
      data: { keepId, first, merge: span },
    });
  };

  return {
    note: (fromId, toId, merge) => {
      const first = journal.lastSeq() + 1;
      merge();
      journal.event({
        type: FILE.merged,
        table: FILE.table,
        rowId: fromId,
        data: { keepId: toId, first },
      });
    },
    last,
    take: (keepId, merged) => {
      const { contactId, id, span } = merged;
      const looked = lookedSince(span, new Set([keepId, id]));
      const isAnimal = contactId === null;
      // domain-party takes back what was written on the rows of its own merge.
      const moved = new Set(
        isAnimal
          ? []
          : [...read(span.first - 1, span.last)].map(({ rowId }) => rowId)
      );
      party.contacts.derived(() => {
        for (const entry of looked.toReversed())
          if (!moved.has(entry.rowId)) putBack(entry);
      });
      if (isAnimal) {
        takeAnimal(keepId, merged);
        lookAgain();
      } else party.contacts.unmerge({ mergeId: contactId as ContactId });
    },
  };
};

export type { FileUnmerge, MergedFile };
export { createFileUnmerge };
