import { searchWords } from "@handijitcom/data";
import type { FilterValues, ReportFilter } from "@handijitcom/report";

type Term = (key: string) => string;

/** One person of the staff; the data process gives the names. */
const staffFilter = (term: Term, column: string): ReportFilter => ({
  key: "staff",
  label: term("staff"),
  type: "choice",
  column,
});

/** The days a report is asked for, compared with its `date`. */
const MONTH_FILTER: ReportFilter = Object.freeze({
  key: "period",
  label: "Tarih",
  type: "dateRange",
  column: "date",
  default: "month",
});
/** The same for a report whose source reads the days itself: it asks a big table by its index. */
const SOURCE_DAYS: ReportFilter = Object.freeze({
  key: "period",
  label: "Tarih",
  type: "dateRange",
  default: "month",
});

/** The day a report is as of. */
const TODAY_FILTER: ReportFilter = Object.freeze({
  key: "today",
  label: "Hangi güne göre",
  type: "date",
  default: "today",
  required: true,
});

/** The days a report that counts by the period reads; both ends are open when it says all. */
const daysOf = (
  values: FilterValues
): readonly [from: string | null, to: string | null] => {
  const { from, to } = (values["period"] ?? { from: null, to: null }) as {
    readonly from: string | null;
    readonly to: string | null;
  };
  return [from, to];
};

/** Most words of a search a report looks for, as its own filter does. */
const MAX_WORDS = 8;

/**
 * The condition of a report's search on a text, for a source that begins from what is searched
 * for: the report's own filter asks the same of the rows, but only after every one is read. `null`
 * when nothing is searched for.
 */
const searchedSql = (
  text: string,
  search: unknown
): { readonly sql: string; readonly params: readonly string[] } | null => {
  const words =
    typeof search === "string" ? searchWords(search, MAX_WORDS) : [];
  return words.length === 0
    ? null
    : {
        sql: words.map(() => `(' ' || ${text}) LIKE ?`).join(" AND "),
        params: words.map((word) => `% ${word}%`),
      };
};

/** A code said in words, as SQL. */
const wordOf = (
  column: string,
  words: readonly { readonly value: string; readonly label: string }[]
): string =>
  `CASE ${column} ${words
    .map(({ value, label }) => `WHEN '${value}' THEN '${label}'`)
    .join(" ")} ELSE '' END`;

export type { Term };
export {
  daysOf,
  MONTH_FILTER,
  searchedSql,
  SOURCE_DAYS,
  staffFilter,
  TODAY_FILTER,
  wordOf,
};
