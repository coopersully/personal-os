// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { shellGate } from "./gate";
import { discardInvitationLink, endsInvitation, takeInvitationLink } from "./invitation-link";

const boot = window as Window & { nohmiSignupCode?: string };
afterEach(() => {
  delete boot.nohmiSignupCode;
  window.history.replaceState(null, "", "/");
});

it("hands over the code the boot script saved exactly once", () => {
  boot.nohmiSignupCode = "abcd2345";
  expect(takeInvitationLink()).toBe("ABCD2345");
  expect(takeInvitationLink()).toBeUndefined();
});

it("reads a link opened in the running app and takes its code out of the address", () => {
  window.history.replaceState(null, "", "/signup?next=%2Ftasks#inviteCode=ABCD2345");
  expect(takeInvitationLink()).toBe("ABCD2345");
  expect(`${window.location.pathname}${window.location.search}${window.location.hash}`).toBe(
    "/signup?next=%2Ftasks",
  );
});

it("ignores a code that is not an invitation, and one that was discarded", () => {
  window.history.replaceState(null, "", "/signup#inviteCode=%3Cscript%3E");
  expect(takeInvitationLink()).toBeUndefined();
  expect(window.location.hash).toBe("");
  boot.nohmiSignupCode = "ABCD2345";
  discardInvitationLink();
  expect(takeInvitationLink()).toBeUndefined();
});

it("keeps the code until the shell settles somewhere other than sign-up", () => {
  const over = (status: "checking" | "unavailable" | "signedOut", pathname: string, search = "") =>
    endsInvitation(status, shellGate({ status, user: null }, { pathname, search }));
  // The public landing page needs no account check, so it alone does not settle anything.
  expect(over("checking", "/")).toBe(false);
  expect(over("checking", "/signup")).toBe(false);
  expect(over("unavailable", "/signup")).toBe(false);
  expect(over("signedOut", "/signup")).toBe(false);
  expect(over("signedOut", "/login")).toBe(true);
  expect(over("signedOut", "/")).toBe(true);
  expect(over("signedOut", "/signup", "?resetPassword=token")).toBe(true);
  expect(endsInvitation("signedIn", { kind: "redirect", href: "/today" })).toBe(true);
});
