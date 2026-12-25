// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { discardInvitationLink, takeInvitationLink } from "./invitation-link";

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
