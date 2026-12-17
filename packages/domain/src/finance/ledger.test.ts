import { updateFinanceAccountInputSchema } from "./ledger.js";

describe("finance account notes", () => {
  it("trims notes and treats blank notes as a request to clear them", () => {
    expect(
      updateFinanceAccountInputSchema.parse({ idempotencyKey: "edit-1", notes: "  Joint account " })
        .notes,
    ).toBe("Joint account");
    expect(
      updateFinanceAccountInputSchema.parse({ idempotencyKey: "edit-2", notes: "   " }).notes,
    ).toBeNull();
  });
});
