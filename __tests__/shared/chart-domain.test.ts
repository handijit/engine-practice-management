import { describe, expect, it } from "vitest";

import { chartDomain } from "@handijitcom/engine-practice-management";

describe("the axis of a measure's course", () => {
  it.each([
    ["kilos lost in three months", [82.4, 80, 78], [76, 84]],
    ["one that did not change", [100, 100], [99.5, 100.5]],
    ["a ratio", [0.84, 0.83, 0.82], [0.81, 0.85]],
    ["one from zero", [0, 9], [0, 10]],
    ["one that is below zero", [-3, 4], [-4, 6]],
    ["nothing but zeros", [0, 0], [0, 0.005]],
    ["a wide one", [16, 48], [10, 50]],
  ])("%s", (_name, values, domain) => {
    expect(chartDomain(values)).toEqual(domain);
  });
});
