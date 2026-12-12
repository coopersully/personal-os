import { describe, expect, it } from "vitest";
import { screenMailSenderInputSchema } from "./mail-screening.js";

describe("new-sender screening input", () => {
  it("lowercases the address and allows clearing the answer", () => {
    expect(
      screenMailSenderInputSchema.parse({ address: " Pat@New.Example ", decision: "blocked" }),
    ).toEqual({ address: "pat@new.example", decision: "blocked" });
    expect(screenMailSenderInputSchema.parse({ address: "a@b.test", decision: null })).toEqual({
      address: "a@b.test",
      decision: null,
    });
  });

  it("accepts any address the card can show, even one a strict email check would reject", () => {
    expect(
      screenMailSenderInputSchema.parse({ address: "Pat_O'Neil@Intranet", decision: "allowed" })
        .address,
    ).toBe("pat_o'neil@intranet");
    expect(() =>
      screenMailSenderInputSchema.parse({ address: "two@at@signs", decision: "allowed" }),
    ).toThrow();
  });

  it("rejects anything but an email, a known decision and no extra fields", () => {
    expect(() =>
      screenMailSenderInputSchema.parse({ address: "not-an-address", decision: "allowed" }),
    ).toThrow();
    expect(() =>
      screenMailSenderInputSchema.parse({ address: "a@b.test", decision: "maybe" }),
    ).toThrow();
    expect(() =>
      screenMailSenderInputSchema.parse({ address: "a@b.test", decision: null, note: "x" }),
    ).toThrow();
  });
});
