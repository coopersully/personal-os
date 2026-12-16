import { describe, expect, it } from "vitest";
import { isRoutineRepeatMerchant } from "./possible-duplicates.js";

describe("possible duplicates", () => {
  it("treats routine repeat merchants as normal whatever their spelling", () => {
    expect(["MTA", "mta", "Venmo", " VENMO "].every(isRoutineRepeatMerchant)).toBe(true);
    expect(["Corner Cafe", "MTA Store", "Venmo Card"].some(isRoutineRepeatMerchant)).toBe(false);
  });
});
