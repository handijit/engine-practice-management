/**
 * A file's name as a list says it: an animal's with its owner's ("Minnoş · Zeynep Demir"), since
 * the owner is the one who is met and called. `alias` is the row of `practice_client`.
 */
const clientNameSql = (alias: string): string =>
  `(${alias}.display_name || CASE ${alias}.kind WHEN 'animal' THEN
    ' · ' || (SELECT who.name FROM party_contact who WHERE who.id = ${alias}.contact_id) ELSE '' END)`;

/**
 * What a file is found by: its own words, and the name and phone of the card behind it. A phone is
 * found in every spelling and by its last digits (engine-kit's `searchClause`).
 */
const clientSearchSql = (alias: string): string =>
  `(${alias}.search || ' ' || (SELECT who.search FROM party_contact who WHERE who.id = ${alias}.contact_id))`;

export { clientNameSql, clientSearchSql };
