type Printed = Readonly<Record<string, unknown>>;

/** The parts of a file's name: whose it is, what it is, and which one. */
type PaperName = {
  readonly of: string | null;
  readonly document: string;
  readonly detail: string;
};

const DAY = /^\d{4}-\d{2}(-\d{2})?$/u;

const partOf = (value: unknown, key: string): unknown =>
  typeof value === "object" && value !== null
    ? (value as Printed)[key]
    : undefined;
const firstText = (...values: readonly unknown[]): string | null =>
  (values.find((value) => typeof value === "string" && value !== "") as
    string | undefined) ?? null;

/**
 * What a paper's file is called: the person's name, the paper's, and its number, else its days,
 * else today. A file is seen in a folder and in a mail, so a name never says what was done or
 * found: no plan's or form's own title, no service, no diagnosis.
 */
const paperName = (
  document: string,
  {
    record,
    params,
    printed,
    today,
  }: {
    readonly record: string;
    readonly params: Printed;
    readonly printed: Printed;
    readonly today: string;
  }
): PaperName => ({
  of: firstText(
    printed["person"],
    partOf(printed["customer"], "name"),
    printed["party"],
    partOf(printed["party"], "name"),
    printed["institution"],
    printed["laboratory"],
    printed["staff"]
  ),
  document,
  detail:
    firstText(
      printed["number"],
      partOf(printed["facts"], "number"),
      partOf(printed["period"], "label"),
      DAY.test(record) ? record : null,
      ["from", "to"]
        .map((end) => params[end])
        .filter((end) => typeof end === "string" && end !== "")
        .join("-"),
      printed["closingDate"]
    ) ?? today,
});

export { paperName };
export type { PaperName };
