import { describe, expect, it } from "vitest";
import { isLandingRequest } from "./public-entry.js";

describe("public landing entry", () => {
  it("serves only the site root in a browser, and never an account link", () => {
    expect(isLandingRequest({ pathname: "/", search: "" }, false)).toBe(true);
    expect(isLandingRequest({ pathname: "/", search: "?utm=x" }, false)).toBe(true);
    expect(isLandingRequest({ pathname: "/", search: "" }, true)).toBe(false);
    expect(isLandingRequest({ pathname: "/today", search: "" }, false)).toBe(false);
    expect(isLandingRequest({ pathname: "/", search: "?verifyEmail=token" }, false)).toBe(false);
    expect(isLandingRequest({ pathname: "/", search: "?resetPassword=token" }, false)).toBe(false);
  });
});
