import { addMonths } from "@handijitcom/date";

import { needFile } from "./client";
import type { PracticeWorld } from "./world";

/** Whom a message about a file is written to. */
type Recipient = {
  readonly name: string;
  /** E.164; null when nobody's number is known. */
  readonly phone: string | null;
  /** The card's own person, a relative told of them, or an animal's owner. */
  readonly role: "owner" | "relative" | "self";
};

const ADULT_MONTHS = 18 * 12;

/**
 * Whom to write to about a file (engine document section 7.6). An animal's owner; of a child the
 * relative who may be told, the first to be called before the others; of a grown person themselves,
 * and that relative only where they left no number of their own.
 */
const recipientOf = (
  world: Pick<PracticeWorld, "clock" | "data" | "services">,
  clientId: string
): Recipient => {
  const { contacts, links } = world.services.party;
  const file = needFile(world, clientId);
  const cardOf = (contactId: string) => {
    const card = contacts.get(contactId as never) as {
      readonly name: string;
      readonly phoneE164: string | null;
    };
    return { name: card.name, phone: card.phoneE164 || null };
  };
  const own = cardOf(file.contact_id);
  if (file.kind === "animal") return { ...own, role: "owner" };
  const relatives = links
    .list(file.contact_id as never)
    .filter(({ canBeInformed }) => canBeInformed)
    .toSorted((one, other) => Number(other.isPrimary) - Number(one.isPrimary));
  const [told] = relatives
    .map(({ relatedId }) => cardOf(relatedId))
    .filter(({ phone }) => phone !== null);
  const isChild =
    (file.birth_date !== null &&
      addMonths(file.birth_date, ADULT_MONTHS) > world.clock.today()) ||
    relatives.some(({ kind }) => kind === "guardian");
  return told !== undefined && (isChild || own.phone === null)
    ? { ...told, role: "relative" }
    : { ...own, role: "self" };
};

export type { Recipient };
export { recipientOf };
