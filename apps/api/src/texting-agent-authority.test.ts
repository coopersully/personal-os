import type { Database } from "@personal-os/database";
import { lockTextingOwner, textingHostBindingFingerprint } from "./texting-agent-authority.js";
import { createTextingAgentNotices } from "./texting-agent-notices.js";

const credentials = { version: 1, ciphertext: "cipher", iv: "iv", tag: "tag" } as never;

describe("Texting agent host binding", () => {
  it("has no fingerprint without a complete provider trigger binding", () => {
    expect(textingHostBindingFingerprint(undefined)).toBeNull();
    expect(
      textingHostBindingFingerprint({
        encryptedFireCredentials: null,
        schedule: { hostAutomationId: "trig_0123456789" },
      }),
    ).toBeNull();
    expect(
      textingHostBindingFingerprint({
        encryptedFireCredentials: credentials,
        schedule: { hostAutomationId: null },
      }),
    ).toBeNull();
  });

  it("fingerprints the trigger and credential envelope without exposing them", () => {
    const binding = {
      encryptedFireCredentials: credentials,
      schedule: { hostAutomationId: "trig_0123456789" },
    };
    const fingerprint = textingHostBindingFingerprint(binding);
    expect(fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(fingerprint).not.toContain("cipher");
    expect(textingHostBindingFingerprint(binding)).toBe(fingerprint);
    expect(
      textingHostBindingFingerprint({
        ...binding,
        schedule: { hostAutomationId: "trig_9876543210" },
      }),
    ).not.toBe(fingerprint);
  });

  it("reports a missing account when the owner row is gone", async () => {
    const tx = {
      select: () => ({ from: () => ({ where: () => ({ for: async () => [] }) }) }),
    } as unknown as Parameters<typeof lockTextingOwner>[0];
    await expect(lockTextingOwner(tx, "missing-user")).rejects.toMatchObject({
      code: "not_found",
      message: "Account not found.",
    });
  });
});

describe("Texting agent notices while disabled", () => {
  it("sends nothing and reads nothing while texting is disabled or stopping", async () => {
    const sendNotification = vi.fn();
    const select = vi.fn();
    const db = { select } as unknown as Database;
    await createTextingAgentNotices({
      db,
      now: () => new Date("2026-11-05T16:00:00Z"),
      enabled: () => false,
      texting: { sendNotification },
    })();
    await createTextingAgentNotices({
      db,
      now: () => new Date("2026-11-05T16:00:00Z"),
      enabled: () => true,
      texting: { sendNotification },
    })(() => false);
    expect(select).not.toHaveBeenCalled();
    expect(sendNotification).not.toHaveBeenCalled();
  });
});
