import { lowerText } from "@handijitcom/engine-practice-management";
import { expect, it } from "vitest";

it("a name inside a sentence keeps its abbreviations", () => {
  expect(lowerText("Beslenme Planı")).toBe("beslenme planı");
  expect(lowerText("İlaç")).toBe("ilaç");
  expect(lowerText("BEP")).toBe("BEP");
  expect(lowerText("BEP’i")).toBe("BEP’i");
  expect(lowerText("A")).toBe("a");
});
