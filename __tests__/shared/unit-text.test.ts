import { describe, expect, it } from "vitest";

import { unitText } from "@handijitcom/engine-practice-management";

describe("a number with its unit", () => {
  it.each([
    ["72,5", "kg", "72,5 kg"],
    ["31,6", "%", "%31,6"],
    ["45", "°", "45°"],
    ["36,5", "°C", "36,5 °C"],
    ["7", "/10", "7/10"],
    ["12", "", "12"],
    ["12", null, "12"],
  ])("%s, %s: %s", (figure, unit, text) => {
    expect(unitText(figure, unit)).toBe(text);
  });
});
