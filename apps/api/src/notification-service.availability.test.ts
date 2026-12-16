import type { Database } from "@personal-os/database";
import { defaultNotificationPreferences, type FinanceHumanWorkRef } from "@personal-os/domain";
import { createNotificationService } from "./notification-service.js";
import type { Principal } from "./types.js";

const principal: Principal = {
  actorId: "11111111-1111-4111-8111-111111111111",
  actorType: "user",
  scopes: new Set(["texting:read", "texting:write", "finances:read"]),
  userId: "11111111-1111-4111-8111-111111111111",
};
const ref: FinanceHumanWorkRef = {
  actionRevision: "a1",
  domain: "finances",
  id: "33333333-3333-4333-8333-333333333333",
  kind: "question",
  revision: "r1",
};
const claimRef = { claimId: "c1", id: "44444444-4444-4444-8444-444444444444" };

// Neither path may touch storage or the provider; any access would throw.
const db = new Proxy({} as Database, {
  get() {
    throw new Error("storage must not be read");
  },
});
const transport = {
  sendNotification: () => {
    throw new Error("the provider must not be called");
  },
};

describe("notification availability before storage", () => {
  it("keeps claims and deliveries unavailable without a registered producer", async () => {
    const service = createNotificationService({ db, origin: "https://nohmi.test", transport });
    await expect(service.claim(principal)).resolves.toEqual({
      reason: "producer_not_registered",
      state: "unavailable",
    });
    await expect(service.deliver(principal, claimRef)).resolves.toEqual({
      reason: "producer_not_registered",
      state: "unavailable",
    });
  });

  it("reports runtime-disabled delivery for publish, claim, and deliver", async () => {
    const service = createNotificationService({
      db,
      deliveryEnabled: () => false,
      origin: "https://nohmi.test",
      resolveWork: async () => [],
      transport,
    });
    const disabled = { reason: "delivery_not_enabled", state: "unavailable" };
    await expect(service.publish(principal, { work: [ref] })).resolves.toEqual(disabled);
    await expect(service.claim(principal)).resolves.toEqual(disabled);
    await expect(service.deliver(principal, claimRef)).resolves.toEqual(disabled);
  });
});

describe("notification preferences for a missing account", () => {
  it("reports the account as not found before writing anything", async () => {
    const insert = vi.fn();
    const tx = {
      insert,
      select: () => ({ from: () => ({ where: () => ({ for: async () => [] }) }) }),
    };
    const service = createNotificationService({
      db: { transaction: async (run: (value: typeof tx) => unknown) => run(tx) } as never,
      origin: "https://nohmi.test",
      transport,
    });
    await expect(
      service.savePreferences(principal, "global", {
        expectedRevision: null,
        preferences: defaultNotificationPreferences,
      }),
    ).rejects.toMatchObject({ code: "not_found", message: "Account not found." });
    expect(insert).not.toHaveBeenCalled();
  });
});
