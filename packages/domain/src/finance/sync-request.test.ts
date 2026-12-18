import { describe, expect, it } from "vitest";
import { financeSyncPending, financeSyncRequestResultSchema } from "./sync-request.js";

describe("Finance sync request result", () => {
  it("counts only Items with a sync coming as pending", () => {
    const result = financeSyncRequestResultSchema.parse({
      alreadyDue: 1,
      fresh: 4,
      inFlight: 2,
      requested: 3,
      unavailable: 5,
    });
    expect(financeSyncPending(result)).toBe(6);
  });

  it("rejects unknown fields and negative counts", () => {
    const base = { alreadyDue: 0, fresh: 0, inFlight: 0, requested: 0, unavailable: 0 };
    expect(financeSyncRequestResultSchema.safeParse({ ...base, extra: 1 }).success).toBe(false);
    expect(financeSyncRequestResultSchema.safeParse({ ...base, requested: -1 }).success).toBe(
      false,
    );
  });
});
