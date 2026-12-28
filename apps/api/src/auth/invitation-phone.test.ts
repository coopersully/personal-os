import type { TwilioConnector } from "@personal-os/connectors";
import { describe, expect, it, vi } from "vitest";
import { invitationPhoneInput, invitationPhoneVerification } from "./invitation-phone.js";

const key = Buffer.alloc(32, 7).toString("base64");
const now = () => new Date("2026-07-13T12:00:00.000Z");

function verifier(
  checkVerification: TwilioConnector["checkVerification"],
  clock = now,
  startVerification: TwilioConnector["startVerification"] = async () => ({
    sid: "VEexample",
    status: "pending",
  }),
) {
  return invitationPhoneVerification(
    {
      checkVerification,
      getMessageOccurredAt: vi.fn(),
      sendMessage: vi.fn(),
      startVerification,
      validateWebhook: vi.fn(),
    },
    key,
    clock,
  );
}

describe("invitation phone verification", () => {
  it.each(["invite", "phone"])(
    "limits sends by %s independently until the 15-minute reset",
    async (bucket) => {
      let time = now().getTime();
      const startVerification = vi.fn(async () => ({ sid: "VEexample", status: "pending" }));
      const phone = verifier(vi.fn(), () => new Date(time), startVerification);
      const send = (attempt: number) => {
        const sameInvite = attempt === 4 ? "abcd2345" : "ABCD2345";
        const samePhone = attempt === 4 ? "(202) 555-0133" : "+12025550133";
        const input = invitationPhoneInput.parse({
          inviteCode: bucket === "invite" ? sameInvite : `ABCD234${attempt}`,
          phone: bucket === "phone" ? samePhone : `+1202555014${attempt}`,
        });
        return phone.start(input.inviteCode, input.phone);
      };
      for (const attempt of [1, 2, 3]) await send(attempt);
      time += 15 * 60_000 - 1;
      await expect(send(4)).rejects.toMatchObject({ code: "rate_limited" });
      expect(startVerification).toHaveBeenCalledTimes(3);
      await phone.start("WXYZ5678", "+12025550199");
      expect(startVerification).toHaveBeenCalledTimes(4);
      time += 1;
      await send(4);
      expect(startVerification).toHaveBeenCalledTimes(5);
    },
  );

  it("rejects a mismatched invite and an expired challenge locally, then accepts a fresh code", async () => {
    let time = now().getTime();
    const check = vi.fn<TwilioConnector["checkVerification"]>().mockResolvedValue("approved");
    const phone = verifier(check, () => new Date(time));
    const invite = "ABCD2345";
    const number = "+12025550133";
    const challenge = await phone.start(invite, number);
    await expect(phone.confirm("ABCD2346", challenge, "123456")).rejects.toMatchObject({
      code: "invalid_request",
    });
    time += 10 * 60_000;
    await expect(phone.confirm(invite, challenge, "123456")).rejects.toMatchObject({
      code: "invalid_request",
    });
    expect(check).not.toHaveBeenCalled();
    const fresh = await phone.start(invite, number);
    time += 10 * 60_000 - 1;
    await expect(phone.confirm(invite, fresh, "654321")).resolves.toBe(number);
    expect(check).toHaveBeenCalledExactlyOnceWith("VEexample", "654321");
  });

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
