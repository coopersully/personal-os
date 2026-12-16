import { describe, expect, it } from "vitest";
import { financeAccountDuplicateEvidence } from "./account-duplicate-service.js";

const card = {
  currencyCode: "USD",
  institution: "Plaid",
  name: "Discover it chrome Card",
  providerAccountMask: "5136",
  providerAccountName: "Discover it chrome Card",
  providerInstitutionId: "ins_33",
  providerPersistentAccountId: null,
};

describe("financeAccountDuplicateEvidence", () => {
  it("reports provider identity when institution, mask and name agree", () => {
    expect(financeAccountDuplicateEvidence(card, { ...card })).toBe("provider_identity");
  });

  it("reports a possible duplicate when only display identity agrees and nothing conflicts", () => {
    expect(
      financeAccountDuplicateEvidence(
        { ...card, providerAccountMask: null, providerInstitutionId: null },
        card,
      ),
    ).toBe("possible");
  });

  it("rejects conflicting provider details or currencies", () => {
    expect(
      financeAccountDuplicateEvidence({ ...card, providerAccountMask: "9999" }, card),
    ).toBeNull();
    expect(
      financeAccountDuplicateEvidence(
        { ...card, providerPersistentAccountId: "a" },
        { ...card, providerPersistentAccountId: "b" },
      ),
    ).toBeNull();
    expect(financeAccountDuplicateEvidence({ ...card, currencyCode: "CAD" }, card)).toBeNull();
    // An equal persistent ID does not outweigh a populated mask or institution that differs.
    const persistent = { ...card, providerPersistentAccountId: "p" };
    expect(
      financeAccountDuplicateEvidence({ ...persistent, providerAccountMask: "9999" }, persistent),
    ).toBeNull();
    expect(
      financeAccountDuplicateEvidence(
        { ...persistent, providerInstitutionId: "ins_1" },
        persistent,
      ),
    ).toBeNull();
  });

  it("rejects accounts with different display identity and no provider match", () => {
    expect(
      financeAccountDuplicateEvidence(
        { ...card, name: "Savings", providerAccountMask: null, providerAccountName: null },
        card,
      ),
    ).toBeNull();
  });
});
