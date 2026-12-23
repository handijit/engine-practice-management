/** The rows a list is read at a time. */
const PAGE = 500;

/**
 * Every row of a list its owner answers a page at a time: for a file, a paper or a sum, where a row
 * left out would be a wrong answer.
 */
const everyRow = <Row>(
  page: (ask: {
    readonly offset: number;
    readonly limit: number;
  }) => readonly Row[]
): Row[] => {
  const rows: Row[] = [];
  for (;;) {
    const next = page({ offset: rows.length, limit: PAGE });
    rows.push(...next);
    if (next.length < PAGE) return rows;
  }
};

export { everyRow };
