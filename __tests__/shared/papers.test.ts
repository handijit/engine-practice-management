// A paper has no box with nothing in it: what is not written has no box, never a line in one.
import { describe, expect, it } from "vitest";

import * as papers from "../../lib/shared/print/templates";

const standIns = (source: string): string[] =>
  [...source.matchAll(/hd-field__value">(.*?)<\/div>/gu)]
    .map(([, value = ""]) => value)
    .filter((value) => /default:|\{\{else\}\}\s*[–-]/u.test(value));

describe("the papers", () => {
  it("have no box that prints a line for what is not written", () => {
    const all = Object.values(papers);
    expect(all.length).toBeGreaterThan(15);
    expect(
      all.flatMap(({ key, source }) =>
        standIns(source).map((value) => `${String(key)}: ${value}`)
      )
    ).toEqual([]);
  });

  it("have a box for the identity and the two doctors only once they are known", () => {
    const { source } = papers.PROCEDURE_CONSENT;
    for (const name of ["identity", "informedBy", "performedBy"])
      expect(source).toContain(`{{#if ${name}}}<div class="hd-field`);
  });
});
