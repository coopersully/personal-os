// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from "vitest";
import { openDocument } from "./documents.web";
import { listenForInvitation as listenInTheApp } from "./invitation";
import { listenForInvitation } from "./invitation.web";
import * as phone from "./open-provider";
import * as browser from "./open-provider.web";
import { appleAccountUrl } from "./provider-pages";

const h = vi.hoisted(() => ({
  mac: false,
  code: null as string | null,
  openDesktopUrl: vi.fn(async (_url: string) => {}),
  openURL: vi.fn(async (_url: string) => {}),
  error: vi.fn(),
}));
vi.mock("react-native", () => ({ Linking: { openURL: h.openURL } }));
vi.mock("../../components/action-toast", () => ({ actionToast: () => ({ error: h.error }) }));
vi.mock("../shell/desktop-host", () => ({
  isDesktopHost: () => h.mac,
  openDesktopUrl: h.openDesktopUrl,
}));
vi.mock("../shell/invitation-link", () => ({ takeInvitationLink: () => h.code }));
beforeEach(() => {
  vi.clearAllMocks();
  h.mac = false;
  h.code = null;
});
const google = "https://accounts.google.test/authorize";

it("reads the invitation from the link that opened the page, and from a later one", () => {
  const open = vi.fn();
  h.code = "ABCD1234";
  const stop = listenForInvitation(open);
  h.code = null;
  window.dispatchEvent(new Event("hashchange"));
  h.code = "WXYZ5678";
  window.dispatchEvent(new Event("hashchange"));
  stop();
  window.dispatchEvent(new Event("hashchange"));
  expect(open.mock.calls).toEqual([["ABCD1234"], ["WXYZ5678"]]);
  // An app has no address to read.
  listenInTheApp(open)();
  expect(open).toHaveBeenCalledTimes(2);
});

it("opens Google from the phone, to come back to the app's connections", async () => {
  const authorize = vi.fn(async () => google);
  await phone.openGoogle(authorize);
  expect(authorize).toHaveBeenCalledWith("/settings?section=connections");
  expect(h.openURL).toHaveBeenCalledWith(google);
  await expect(phone.openGoogle(async () => "javascript:alert(1)")).rejects.toThrow("invalid");
  expect(h.openURL).toHaveBeenCalledTimes(1);
});

it("opens Google in the Mac's own browser, to come back to setup", async () => {
  h.mac = true;
  const authorize = vi.fn(async () => google);
  await browser.openGoogle(authorize);
  expect(authorize).toHaveBeenCalledWith("/setup");
  expect(h.openDesktopUrl).toHaveBeenCalledWith(google);
  for (const url of ["http://accounts.google.test", "https://someone@accounts.google.test"])
    await expect(browser.openGoogle(async () => url)).rejects.toThrow("invalid");
  expect(h.openDesktopUrl).toHaveBeenCalledTimes(1);
});

it("opens Apple's page beside setup, and says so when it can't", async () => {
  const open = vi.spyOn(window, "open").mockReturnValue(null);
  browser.openAppleAccount();
  expect(open).toHaveBeenCalledWith(appleAccountUrl, "_blank", "noopener");
  h.mac = true;
  h.openDesktopUrl.mockRejectedValueOnce(new Error("no browser"));
  browser.openAppleAccount();
  h.openURL.mockRejectedValueOnce(new Error("no browser"));
  phone.openAppleAccount();
  await vi.waitFor(() => expect(h.error).toHaveBeenCalledTimes(2));
  expect(h.openURL).toHaveBeenCalledWith(appleAccountUrl);
});

it("sends this tab to Google in a browser, and opens the terms beside setup", async () => {
  // jsdom can't go to another address, so a place on this one stands in for Google's.
  const here = `${window.location.origin.replace("http:", "https:")}/#google`;
  await browser.openGoogle(async () => here).catch(() => {});
  expect(h.openDesktopUrl).not.toHaveBeenCalled();
  const open = vi.spyOn(window, "open").mockReturnValue(null);
  openDocument("terms");
  expect(open).toHaveBeenCalledWith(expect.stringContaining("terms"), "_blank", "noopener");
  h.mac = true;
  h.openDesktopUrl.mockRejectedValueOnce(new Error("no browser"));
  openDocument("terms");
  await vi.waitFor(() => expect(h.error).toHaveBeenCalledOnce());
});
