/**
 * A file's name as a list says it: an animal's with its owner's ("Minnoş · Zeynep Demir"), since
 * the owner is the one who is met and called. `alias` is the row of `practice_client`.
 */
const clientNameSql = (alias: string): string =>
  `(${alias}.display_name || CASE ${alias}.kind WHEN 'animal' THEN
    ' · ' || (SELECT who.name FROM party_contact who WHERE who.id = ${alias}.contact_id) ELSE '' END)`;

/**
 * A Turkish phone as the words a caller may say it with: whole with and without its 0, in the
 * groups it is written in ("0532 555 12 34"), its last seven digits and its last four. A list's
 * search looks for the beginning of a word, and the card keeps the number as one ("90532…").
 */
const phoneWordsSql = (phone: string): string => {
  const part = (from: number, length = 10): string =>
    `substr(${phone}, ${String(from)}, ${String(length)})`;
  return `CASE WHEN ${phone} LIKE '+90__________' THEN ' ' || ${[
    `'0' || ${part(4, 3)}`,
    part(4, 3),
    part(7, 3),
    part(10, 2),
    part(12, 2),
    `'0' || ${part(4)}`,
    part(4),
    part(7),
    part(10),
  ].join(" || ' ' || ")} ELSE '' END`;
};

/** What a file is found by: its own words, and the name and phone of the card behind it. */
const clientSearchSql = (alias: string): string =>
  `(${alias}.search || ' ' || (SELECT who.search || ${phoneWordsSql("who.phone_e164")}
    FROM party_contact who WHERE who.id = ${alias}.contact_id))`;

export { clientNameSql, clientSearchSql };
