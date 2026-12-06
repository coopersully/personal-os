import type { User } from "@personal-os/domain";
import { describe, expect, it } from "vitest";
import type { SessionState } from "../auth/session";
import { authToken, shellGate, shellOwns } from "./gate";

const user = (status: User["setup"]["status"] = "complete") =>
  ({ id: "owner", theme: "light", setup: { status } }) as User;
const signedIn = (status?: User["setup"]["status"]): SessionState => ({
  status: "signedIn",
  user: user(status),
});
const signedOut: SessionState = { status: "signedOut", user: null };
const at = (location: string) => {
  const url = new URL(location, "https://nohmi.invalid");
  return { pathname: url.pathname, search: url.search, hash: url.hash };
};

describe("shellOwns", () => {
  it("owns Expo routes, its sign-in screens and verification or reset links", () => {
    for (const location of [
      "/today",
      "/tasks?view=all",
      "/calendar",
      "/login",
      "/login/",
      "/forgot-password?next=%2Ftasks",
      "/?verifyEmail=token",
      "/anything?resetPassword=token",
    ])
      expect(shellOwns(at(location)), location).toBe(true);
  });
  it("leaves the landing page, registration, setup and web-only workspaces to the web host", () => {
    for (const location of ["/", "/signup", "/setup", "/settings", "/goals", "/mail/chat"])
      expect(shellOwns(at(location)), location).toBe(false);
  });
});

describe("authToken", () => {
  it("reads a verification link before a reset link and ignores empty values", () => {
    expect(authToken("?verifyEmail=a&resetPassword=b")).toEqual({
      screen: "verify-email",
      token: "a",
    });
    expect(authToken("?resetPassword=b")).toEqual({ screen: "reset-password", token: "b" });
    expect(authToken("?verifyEmail=")).toBeUndefined();
  });
});

describe("shellGate", () => {
  it("opens a verification or reset link whatever the session", () => {
    for (const state of [signedOut, signedIn(), { status: "checking", user: null } as const])
      expect(shellGate(state, at("/?resetPassword=secret"))).toEqual({
        kind: "token",
        screen: "reset-password",
        token: "secret",
      });
  });
  it("waits while checking and offers recovery while the account is unreachable", () => {
    expect(shellGate({ status: "checking", user: null }, at("/tasks"))).toEqual({
      kind: "checking",
    });
    expect(shellGate({ status: "unavailable", user: null }, at("/tasks"))).toEqual({
      kind: "unavailable",
    });
  });
  it("sends a signed-out visit to sign-in with its return target", () => {
    expect(shellGate(signedOut, at("/tasks?view=all#next"))).toEqual({
      kind: "redirect",
      href: `/login?next=${encodeURIComponent("/tasks?view=all#next")}`,
    });
    expect(shellGate(signedOut, at("/login?next=%2Ftasks"))).toEqual({ kind: "sign-in" });
    expect(shellGate(signedOut, at("/forgot-password"))).toEqual({ kind: "sign-in" });
    expect(shellGate(signedOut, at("/signup?next=%2Ftasks"))).toEqual({
      kind: "handoff",
      href: "/signup?next=%2Ftasks",
    });
  });
  it("returns a signed-in visit to a sign-in screen to its target, in the shell or the web host", () => {
    expect(shellGate(signedIn(), at("/login?next=%2Ftasks%3Fview%3Dall"))).toEqual({
      kind: "redirect",
      href: "/tasks?view=all",
    });
    expect(shellGate(signedIn(), at("/login"))).toEqual({ kind: "redirect", href: "/today" });
    expect(shellGate(signedIn(), at("/login?next=%2F%2Fevil.example"))).toEqual({
      kind: "redirect",
      href: "/today",
    });
    expect(shellGate(signedIn(), at("/signup?next=%2Fsettings"))).toEqual({
      kind: "handoff",
      href: "/settings?page=profile",
    });
  });
  it("opens Today for the root, setup for an unfinished account and the web host for the rest", () => {
    expect(shellGate(signedIn(), at("/"))).toEqual({ kind: "redirect", href: "/today" });
    expect(shellGate(signedIn("in_progress"), at("/tasks"))).toEqual({
      kind: "handoff",
      href: "/setup",
    });
    expect(shellGate(signedIn("not_started"), at("/today"))).toEqual({
      kind: "handoff",
      href: "/setup",
    });
    expect(shellGate(signedIn(), at("/goals?tab=active#top"))).toEqual({
      kind: "handoff",
      href: "/goals?tab=active#top",
    });
    expect(shellGate(signedIn(), at("/tasks"))).toEqual({ kind: "app", user: user() });
  });
});
