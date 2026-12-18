import { describe, expect, it, vi } from "vitest";
import { AppError } from "../errors.js";
import type { Principal } from "../types.js";
import { type FinanceBatchEffectState, restoreFinanceBatchEffect } from "./batch-effect-state.js";

const id = (index: number) => `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
const state = (transactionId: string): FinanceBatchEffectState => ({
  fingerprint: `fingerprint-${transactionId}`,
  classificationIds: [],
  transactions: [
    {
      id: transactionId,
      categoryId: null,
      category: null,
      categoryConfidence: null,
      categorySource: null,
      categoryRationale: null,
      categoryDecidedAt: null,
      direction: "expense",
      needsReview: true,
      reconciliationStatus: "not_applicable",
      transferGroupId: null,
    },
  ],
  allocations: [],
  reviews: [],
});
const principal: Principal = {
  actorId: id(1),
  actorType: "user",
  scopes: new Set(["finances:write"]),
  userId: id(1),
};

describe("Finance batch effect restoration", () => {
  it("refuses a receipt whose before and after states cover different transactions", async () => {
    const tx = { execute: vi.fn(), insert: vi.fn(), select: vi.fn(), update: vi.fn() };
    const assertAllocationsMayBeReplaced = vi.fn(async () => undefined);
    const restore = restoreFinanceBatchEffect(
      tx as never,
      state(id(10)),
      state(id(11)),
      { principal, requestId: "restore-request" },
      new Date("2026-11-02T12:00:00.000Z"),
      assertAllocationsMayBeReplaced,
    );

    await expect(restore).rejects.toBeInstanceOf(AppError);
    await expect(restore).rejects.toMatchObject({
      code: "conflict",
      message: "The effect receipt is inconsistent.",
    });
    expect(assertAllocationsMayBeReplaced).not.toHaveBeenCalled();
    expect(tx.select).not.toHaveBeenCalled();
    expect(tx.update).not.toHaveBeenCalled();
  });
});
