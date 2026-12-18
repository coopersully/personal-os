import type { TwilioConnector } from "@personal-os/connectors";
import { describe, expect, it, vi } from "vitest";
import { invitationPhoneVerification } from "./invitation-phone.js";

const key = Buffer.alloc(32, 7).toString("base64");
const now = () => new Date("2026-07-13T12:00:00.000Z");

function verifier(checkVerification: TwilioConnector["checkVerification"]) {
  return invitationPhoneVerification(
    {
      checkVerification,
      getMessageOccurredAt: vi.fn(),
      sendMessage: vi.fn(),
      startVerification: async () => ({ sid: "VEexample", status: "pending" }),
      validateWebhook: vi.fn(),
    },
    key,
    now,
  );
}

describe("invitation phone verification", () => {
  it("asks for a new code when Verify no longer has the challenge", async () => {
    const missing = Object.assign(new Error("The requested resource was not found"), {
      status: 404,
      code: 20404,
    });
    const phone = verifier(async () => {
      throw missing;
    });
    const challenge = await phone.start("ABCD2345", "+12025550133");
    await expect(phone.confirm("ABCD2345", challenge, "123456")).rejects.toMatchObject({
      code: "invalid_request",
      message: "Request a new phone verification code.",
    });
  });

  it("keeps transient provider failures distinct from an unusable challenge", async () => {
    const outage = Object.assign(new Error("Service unavailable"), { status: 503 });
    const phone = verifier(async () => {
      throw outage;
    });
    const challenge = await phone.start("ABCD2345", "+12025550133");
    await expect(phone.confirm("ABCD2345", challenge, "123456")).rejects.toBe(outage);
  });

  it("reports an unavailable service when no Verify connector is configured", async () => {
    const phone = invitationPhoneVerification(undefined, key, now);
    await expect(phone.start("ABCD2345", "+12025550133")).rejects.toMatchObject({
      code: "service_unavailable",
    });
  });
});
