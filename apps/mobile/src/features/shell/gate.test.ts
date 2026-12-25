import type { User } from "@personal-os/domain";
import { describe, expect, it } from "vitest";
import type { SessionState } from "../auth/session";
import { authToken, shellDraws, shellGate } from "./gate";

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
  it("opens public web pages without waiting for the session", () => {
    for (const state of [signedOut, { status: "checking", user: null } as const])
      for (const location of ["/downloads", "/dev/errors"])
        expect(shellGate(state, at(location)), location).toEqual({ kind: "web" });
  });
  it("opens sign-in at the app's own address, with nothing to return to", () => {
    expect(shellGate({ status: "checking", user: null }, at("/"))).toEqual({ kind: "checking" });
    expect(shellGate(signedOut, at("/"))).toEqual({ kind: "redirect", href: "/login" });
  });
  it("sends a signed-out visit to sign-in with its return target", () => {
    expect(shellGate(signedOut, at("/tasks?view=all#next"))).toEqual({
      kind: "redirect",
      href: `/login?next=${encodeURIComponent("/tasks?view=all#next")}`,
    });
    expect(shellGate(signedOut, at("/settings?page=security"))).toEqual({
      kind: "redirect",
      href: `/login?next=${encodeURIComponent("/settings?page=security")}`,
    });
    expect(shellGate(signedOut, at("/login?next=%2Ftasks"))).toEqual({
      kind: "sign-in",
      screen: "sign-in",
    });
    expect(shellGate(signedOut, at("/forgot-password"))).toEqual({
      kind: "sign-in",
      screen: "sign-in",
    });
    expect(shellGate(signedOut, at("/signup?next=%2Ftasks"))).toEqual({
      kind: "sign-in",
      screen: "register",
    });
    expect(shellGate(signedOut, at("/setup?connection_attempt=a"))).toEqual({
      kind: "redirect",
      href: `/login?next=${encodeURIComponent("/setup?connection_attempt=a")}`,
    });
  });
  it("returns a signed-in visit to a sign-in screen to its target, Expo or web", () => {
    expect(shellGate(signedIn(), at("/login?next=%2Ftasks%3Fview%3Dall"))).toEqual({
      kind: "redirect",
      href: "/tasks?view=all",
    });
    expect(shellGate(signedIn(), at("/login"))).toEqual({ kind: "redirect", href: "/today" });
    expect(shellGate(signedIn(), at("/login?next=%2F%2Fevil.example"))).toEqual({
      kind: "redirect",
      href: "/today",
    });
    expect(shellGate(signedIn(), at("/login?next=%2Fsettings%3Fpage%3Dsecurity"))).toEqual({
      kind: "redirect",
      href: "/settings?page=security",
    });
  });
  it("keeps a Finances-only account in Finances and its own settings", () => {
    const state: SessionState = {
      status: "signedIn",
      user: { ...user(), workspaces: ["finances"] },
    };
    for (const closed of ["/", "/login", "/today", "/tasks?view=all", "/messages", "/goals"])
      expect(shellGate(state, at(closed)), closed).toEqual({ kind: "redirect", href: "/finances" });
    for (const open of ["/finances", "/finance-account?id=1", "/settings?page=security"])
      expect(shellGate(state, at(open)), open).toMatchObject({ kind: "app" });
  });
  it("opens Today for the root, setup for an unfinished account and the web host for web pages", () => {
    expect(shellGate(signedIn(), at("/"))).toEqual({ kind: "redirect", href: "/today" });
    expect(shellGate(signedIn("in_progress"), at("/tasks"))).toEqual({
      kind: "redirect",
      href: "/setup",
    });
    expect(shellGate(signedIn("not_started"), at("/setup"))).toEqual({
      kind: "setup",
      user: user("not_started"),
    });
    // A connector callback returns to setup with its attempt; the shell draws it there.
    expect(shellGate(signedIn("in_progress"), at("/setup?connection_attempt=a"))).toEqual({
      kind: "setup",
      user: user("in_progress"),
    });
    // A finished account may replay setup from Settings.
    expect(shellGate(signedIn(), at("/setup/?replay=1"))).toEqual({ kind: "setup", user: user() });
    expect(shellGate(signedIn(), at("/goals?tab=active#top"))).toEqual({ kind: "web" });
    expect(shellGate(signedIn(), at("/settings?page=desktop"))).toEqual({ kind: "web" });
    // Settings pages with an iPhone screen open in Expo (NOH-158).
    expect(shellGate(signedIn(), at("/settings?page=security"))).toEqual({
      kind: "app",
      user: user(),
    });
    expect(shellGate(signedIn(), at("/signup"))).toEqual({ kind: "redirect", href: "/today" });
    // A new account leaves registration for its target, then setup takes over.
    expect(shellGate(signedIn("not_started"), at("/signup?next=%2Ftasks"))).toEqual({
      kind: "redirect",
      href: "/tasks",
    });
    expect(shellGate(signedIn("not_started"), at("/tasks"))).toEqual({
      kind: "redirect",
      href: "/setup",
    });
    expect(shellGate(signedIn(), at("/tasks"))).toEqual({ kind: "app", user: user() });
  });
});

describe("an app asking to sign in", () => {
  const request = "/connect?request=Y2xpZW50X2lkPWE";
  it("goes through sign-in and comes back with the whole request", () => {
    const gate = shellGate({ status: "signedOut" } as never, at(request));
    if (gate.kind !== "redirect") throw new Error(gate.kind);
    const back = shellGate(signedIn(), at(gate.href));
    if (back.kind !== "redirect") throw new Error(back.kind);
    expect(back.href).toBe(request);
  });
  it("comes before setup and opens for an account with one workspace", () => {
    expect(shellGate(signedIn("not_started"), at(request)).kind).toBe("connect");
    const limited = { ...user(), workspaces: ["finances" as const] };
    expect(shellGate({ status: "signedIn", user: limited } as never, at(request)).kind).toBe(
      "connect",
    );
  });
});

describe("shellDraws", () => {
  it("names the screens the shell draws itself, so their entries preload nothing", () => {
    for (const path of ["/login", "/forgot-password", "/signup/", "/setup", "/connect"])
      expect(shellDraws(path), path).toBe(true);
    for (const path of ["/", "/downloads", "/settings", "/today"])
      expect(shellDraws(path), path).toBe(false);
  });
});
