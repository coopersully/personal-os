import { AppError } from "../errors.js";
import { oauthTokenError, readOAuthTokenForm } from "./oauth-token-error.js";

describe("OAuth token endpoint refusals", () => {
  it("names an ended grant and a malformed request the way MCP clients expect", () => {
    for (const code of ["unauthorized", "forbidden"] as const)
      expect(oauthTokenError(new AppError(code, "Ended."))).toEqual({
        error: "invalid_grant",
        error_description: "Ended.",
      });
    expect(oauthTokenError(new AppError("invalid_request", "Malformed."))).toEqual({
      error: "invalid_request",
      error_description: "Malformed.",
    });
  });

  it("leaves faults alone so clients keep their connection", () => {
    expect(oauthTokenError(new AppError("internal_error", "Fault."))).toBeUndefined();
    expect(oauthTokenError(new AppError("rate_limited", "Busy."))).toBeUndefined();
    expect(oauthTokenError(new Error("Database is down."))).toBeUndefined();
  });

  it("reads required fields and refuses a missing one or a body that is not a form", async () => {
    const field = await readOAuthTokenForm({
      parseBody: async () => ({ code: "one", empty: "", repeated: ["a", "b"] }),
    });
    expect(field("code")).toBe("one");
    for (const name of ["empty", "repeated", "absent"])
      expect(() => field(name)).toThrow(`The ${name} field is required.`);
    await expect(
      readOAuthTokenForm({ parseBody: () => Promise.reject(new TypeError("Malformed")) }),
    ).rejects.toMatchObject({ code: "invalid_request" });
  });
});
