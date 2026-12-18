import type { Database } from "@personal-os/database";
import { createAuthService, truncateDisplayName } from "./auth-service.js";

describe("auth service failure propagation", () => {
  it("preserves non-conflict database failures during registration", async () => {
    const failure = new Error("database unavailable");
    const db = {
      transaction: vi.fn(async () => {
        throw failure;
      }),
    } as unknown as Database;
    const auth = createAuthService({ db, now: () => new Date(), sessionTtlDays: 30 });

    await expect(
      auth.register(
        {
          displayName: "Failure Test",
          email: "failure@example.com",
          password: "LocalTestOnly123!",
          planningTimezone: "UTC",
        },
        { ipAddress: null, userAgent: null },
      ),
    ).rejects.toBe(failure);
  });
});

describe("waitlist display names", () => {
  it("truncates at a code-point boundary within the registration limit", () => {
    const name = `${"a".repeat(79)}😀 Lee`;
    expect(name.slice(0, 80)).not.toBe(truncateDisplayName(name));
    expect(truncateDisplayName(name)).toBe("a".repeat(79));
    expect(truncateDisplayName(`${"a".repeat(78)}😀 Lee`)).toBe(`${"a".repeat(78)}😀`);
    expect(truncateDisplayName("Sam Lee")).toBe("Sam Lee");
  });
});
