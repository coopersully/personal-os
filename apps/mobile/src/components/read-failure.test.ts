import { ApiClientError } from "@personal-os/api-client";
import { describe, expect, it } from "vitest";
import { readFailure } from "./read-failure";

const api = (status: number, code = "x", message = "") =>
  new ApiClientError({ status, code, message, requestId: "92bb569e-e576-4213" });

describe("readFailure", () => {
  it("says why a read failed and what to do", () => {
    expect(readFailure(api(401)).reason).toBe("You’re signed out");
    expect(readFailure(api(404, "route_not_found")).detail).toMatch(
      /newer nohmi release.*Reference 92bb569e/,
    );
    // A missing record is never explained as an outdated server.
    expect(readFailure(api(404, "not_found")).reason).toBe("This is no longer here");
    const parse = Object.assign(new Error("[{ issue }]"), { name: "ZodError" });
    expect(readFailure(parse)).toEqual({
      reason: "nohmi sent something this app can’t read",
      detail: "Update the app, or try again after the server finishes updating.",
    });
    expect(readFailure(api(502)).reason).toBe("nohmi’s server had a problem (error 502)");
    expect(readFailure(api(422, "invalid", "Choose a month.")).reason).toBe("Choose a month.");
    expect(readFailure(new TypeError("Network request failed")).reason).toBe(
      "Couldn’t reach nohmi",
    );
  });
});
