import type { FormSave } from "@handijitcom/app-kit/program-react";
import { useCallback, useEffect, useRef, useState } from "react";

/** How long after the last letter a draft writes itself. */
const AUTOSAVE_MS = 2000;

type Sent<Draft> = { readonly version: number; readonly value: Draft };
type Autosave<Draft> = {
  /** What stands in the boxes: what is typed, over what is kept. */
  readonly value: Draft | null;
  readonly isDirty: boolean;
  /** A part that stands on what is written now is given as a function of it. */
  readonly set: (
    part: Partial<Draft> | ((now: Draft) => Partial<Draft>)
  ) => void;
  /** Writes what is typed; false when it was refused, and the reason stands on the page. */
  readonly keep: () => Promise<boolean>;
  /** Leaving a box is the end of what was typed in it. */
  readonly onBlur: () => void;
};

/**
 * What is typed on a page writes itself: a moment after the last letter, and as a box is left. One
 * save waits for the one before it, and a refused one waits for the person.
 */
const useAutosave = <Draft extends object>({
  isOn,
  onSaved,
  read,
  save,
  send,
  toWrite,
}: {
  readonly isOn: boolean;
  /** Reads the record again. */
  readonly onSaved: () => void;
  /** The record as it was last read; null until it is. */
  readonly read: Sent<Draft> | null;
  readonly save: Pick<FormSave, "error" | "isSaving" | "run">;
  /** Writes it over a version, and says the new one. */
  readonly send: (value: Draft, over: number) => Promise<number>;
  /** The draft without what is only begun (an empty row). */
  readonly toWrite: (draft: Draft) => Draft;
}): Autosave<Draft> => {
  const [typed, setTyped] = useState<Draft | null>(null);
  const [sent, setSent] = useState<Sent<Draft> | null>(null);
  /** The same two as they are now, not as they were last drawn. */
  const now = useRef<{ typed: Draft | null; sent: Sent<Draft> | null }>({
    typed: null,
    sent: null,
  });
  const saving = useRef<Promise<boolean>>(Promise.resolve(true));
  /** What is kept: the last save until the record is read again. */
  const standing = (last: Sent<Draft> | null): Sent<Draft> | null =>
    read === null || (last !== null && last.version > read.version)
      ? last
      : read;
  const kept = standing(sent)?.value ?? null;
  const text = typed === null ? null : JSON.stringify(toWrite(typed));
  const isDirty = text !== null && text !== JSON.stringify(kept);

  const type = (next: Draft | null): void => {
    now.current.typed = next;
    setTyped(next);
  };
  const write = async (): Promise<boolean> => {
    const { sent: last, typed: draft } = now.current;
    const base = standing(last);
    if (base === null || draft === null) return true;
    const value = toWrite(draft);
    if (JSON.stringify(value) === JSON.stringify(base.value)) return true;
    const isDone = await save.run(async () => {
      const done = { version: await send(value, base.version), value };
      now.current.sent = done;
      setSent(done);
    });
    if (!isDone) return false;
    // What was typed meanwhile is not in it, nor is a row only begun: they stay to be saved.
    if (
      now.current.typed === draft &&
      JSON.stringify(draft) === JSON.stringify(value)
    )
      type(null);
    onSaved();
    return true;
  };
  const latest = useRef(write);
  useEffect(() => {
    latest.current = write;
  });
  const keep = useCallback((): Promise<boolean> => {
    saving.current = saving.current.then(() => latest.current());
    return saving.current;
  }, []);
  const isWaiting = isOn && isDirty && !save.isSaving && save.error === null;
  useEffect(() => {
    if (!isWaiting) return undefined;
    const timer = setTimeout(() => void keep(), AUTOSAVE_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [isWaiting, keep, text]);

  return {
    value: typed ?? kept,
    isDirty,
    set: (part) => {
      const all = now.current.typed ?? standing(now.current.sent)?.value;
      if (all !== undefined)
        type({ ...all, ...(typeof part === "function" ? part(all) : part) });
    },
    keep,
    onBlur: () => {
      if (isWaiting) void keep();
    },
  };
};

export { useAutosave };
