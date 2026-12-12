import { describe, expect, it } from "vitest";
import { mailRecapLine, undoMailRecapItemInputSchema } from "./mail-recap.js";

describe("the daily Mail recap", () => {
  it("counts only what was handled, leaving out zero parts", () => {
    expect(mailRecapLine({ filed: 41, archived: 2, snoozed: 0, drafted: 1 })).toBe(
      "41 filed, 2 archived, 1 drafted",
    );
    expect(mailRecapLine({ filed: 0, archived: 0, snoozed: 0, drafted: 0 })).toBe("");
  });

  it("undoes one item by its kind and id, nothing else", () => {
    const id = "00000000-0000-4000-8000-000000000001";
    expect(undoMailRecapItemInputSchema.parse({ id, kind: "snoozed" })).toEqual({
      id,
      kind: "snoozed",
    });
    expect(() => undoMailRecapItemInputSchema.parse({ id, kind: "sent" })).toThrow();
    expect(() => undoMailRecapItemInputSchema.parse({ id, kind: "filed", all: true })).toThrow();
  });
});
