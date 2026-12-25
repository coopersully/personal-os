import { AppError } from "./errors.js";
import { oauthTokenError } from "./oauth-token-error.js";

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
});
