import type { OperationWorld } from "@handijitcom/engine-kit/sqlite";

/**
 * A write "Geri al" takes back, unless it moves money: a ledger's row is never removed, so such
 * a write has a counter-operation of its own and offers no undo. For an operation whose own
 * specification says `write: true`.
 */
const undoable = <T>(
  { track }: Pick<OperationWorld, "track">,
  label: string,
  movesMoney: boolean,
  work: () => T
): T => (movesMoney ? work() : track(label, work));

export { undoable };
