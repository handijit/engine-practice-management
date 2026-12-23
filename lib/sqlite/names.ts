import { clientNameSql } from "@handijitcom/engine-practice-management";
import { formatPhone } from "@handijitcom/tr";

import type { PracticeWorld } from "./world";

const NAMED = {
  client: "practice_client n WHERE n.id",
  staff: "employee_staff n WHERE n.id",
  service: "product_product n WHERE n.id",
  product: "product_product n WHERE n.id",
  institution: "party_account n WHERE n.id",
  laboratory: "party_account n WHERE n.id",
} as const;

/**
 * The names of the records a row keeps the ids of (`client` → `client_name`), after the columns
 * of a list's select: a screen draws a reference without asking for each.
 */
const namesOf = (
  columns: Partial<Readonly<Record<keyof typeof NAMED, string>>>
): string =>
  (Object.entries(columns) as [keyof typeof NAMED, string][])
    .map(
      ([of, column]) =>
        `, (SELECT ${of === "client" ? clientNameSql("n") : "n.name"} FROM ${NAMED[of]} = ${column}) AS ${of}_name`
    )
    .join("");

/** One file's name as the lists say it: an animal's with its owner's. */
const fileNameOf = (
  { data }: Pick<PracticeWorld, "data">,
  clientId: string
): string =>
  (
    data.db
      .prepare(
        `SELECT ${clientNameSql("c")} AS name FROM practice_client c WHERE c.id = ?`
      )
      .get(clientId) as { name: string }
  ).name;

/** A person of the staff by their name; null for nobody. The one whose card is gone has none. */
const staffNameOf = (
  { services }: Pick<PracticeWorld, "services">,
  staffId: string | null
): string | null =>
  staffId === null
    ? null
    : (services.employee.staff.get(staffId as never)?.name ?? null);

/** A phone as it is read; nothing where there is none. */
const phoneText = (phone: string | null | undefined): string =>
  formatPhone(phone ?? "") ?? phone ?? "";

export { fileNameOf, namesOf, phoneText, staffNameOf };
