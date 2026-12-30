import type { ProductDetail, ProductId } from "@handijitcom/domain-product";
import {
  clientNameSql,
  practiceError,
} from "@handijitcom/engine-practice-management";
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

/** A person of the staff by their name, the one whose card was removed too; null for nobody. */
const staffNameOf = (
  { data }: Pick<PracticeWorld, "data">,
  staffId: string | null
): string | null =>
  (
    data.db
      .prepare("SELECT name FROM employee_staff WHERE id = ?")
      .get(staffId) as { name: string } | undefined
  )?.name ?? null;

/** A service or a product by its name, the one whose card was removed too. */
const productNameOf = (
  { data }: Pick<PracticeWorld, "data">,
  productId: string
): string | null =>
  (
    data.db
      .prepare("SELECT name FROM product_product WHERE id = ?")
      .get(productId) as { name: string } | undefined
  )?.name ?? null;

/** The card a charge, a quote or an invoice line is written from; a removed one is named. */
const cardOf = (
  { data, services }: Pick<PracticeWorld, "data" | "services">,
  productId: string
): ProductDetail => {
  const card = services.products.products.get(productId as ProductId);
  if (card !== null) return card;
  const gone = productNameOf({ data }, productId);
  throw practiceError(
    "NOT_FOUND",
    gone === null
      ? "Hizmet ya da ürün bulunamadı."
      : `“${gone}” silinmiş; önce Silinenler'den geri getirin.`
  );
};

/** A phone as it is read; nothing where there is none. */
const phoneText = (phone: string | null | undefined): string =>
  formatPhone(phone ?? "") ?? phone ?? "";

export { cardOf, fileNameOf, namesOf, phoneText, productNameOf, staffNameOf };
