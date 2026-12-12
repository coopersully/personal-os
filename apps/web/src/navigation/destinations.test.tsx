// @vitest-environment jsdom
import {
  parseDestination,
  settingsDestinationHref,
  settingsSectionParents,
  settingsSections,
} from "@personal-os/client-features/navigation";
import { act, renderHook } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { authenticationDestination } from "../features/public-site/auth-navigation.js";
import {
  settingsParents,
  settingsPath,
  settingsRoute,
} from "../features/settings/settings-routes.js";
import {
  destinationLocation,
  returnDestination,
  signInRedirect,
  useNavigateToDestination,
  webNavigation,
} from "./destinations.js";

const id = "10000000-0000-4000-8000-000000000001";
const at = (path: string) => {
  const url = new URL(path, "https://nohmi.invalid");
  return { pathname: url.pathname, search: url.search, hash: url.hash };
};
const nextOf = (target: string) => `?${new URLSearchParams({ next: target })}`;

describe("destination locations", () => {
  it("splits the canonical href into a React Router location", () => {
    expect(destinationLocation({ family: "calendar", event: id, follow: false })).toEqual({
      pathname: "/calendar",
      search: `?event=${id}&follow=0`,
    });
    expect(destinationLocation({ family: "today", screen: "today" })).toEqual({
      pathname: "/today",
      search: "",
    });
  });

  it("navigates to a destination", () => {
    const wrapper = ({ children }: PropsWithChildren) => (
      <MemoryRouter initialEntries={["/today"]}>{children}</MemoryRouter>
    );
    const { result } = renderHook(
      () => ({ go: useNavigateToDestination(), location: useLocation() }),
      { wrapper },
    );
    act(() => result.current.go({ family: "finances", section: "plan", view: "Wealth" }));
    expect(result.current.location).toMatchObject({
      pathname: "/finances/plan",
      search: "?view=Wealth",
    });
  });
});

describe("webNavigation", () => {
  it("normalizes legacy links and redirects Expo screen addresses on this host", () => {
    expect(webNavigation(at(`/mail?view=all&thread=${id}#reply`))).toEqual({
      action: "redirect",
      href: `/mail?thread=${id}#reply`,
    });
    expect(webNavigation(at(`/task-editor?id=${id}&kind=task&readOnly=1`))).toEqual({
      action: "redirect",
      href: `/tasks?task=${id}`,
    });
    expect(webNavigation(at("/settings?page=security"))).toEqual({ action: "stay" });
    expect(webNavigation(at("/finances/automations"))).toEqual({ action: "stay" });
  });
});

describe("sign-in return", () => {
  it.each([
    "/settings?page=security#sessions",
    "/downloads",
    "/finances/automations?x=1",
    `/tasks?view=today&task=${id}`,
    "/today",
  ])("matches the existing return for %s", (target) => {
    expect(returnDestination(nextOf(target))).toBe(authenticationDestination(nextOf(target)));
  });

  it.each([
    "",
    "https://example.com",
    "//example.com",
    "/\\example.com",
    "/login",
    "/signup/",
    "/forgot-password?next=/mail",
    "/",
    "/foo/../login",
    "/foo/..//example.com",
    "/\nexample.com",
  ])("falls back to Today for %j like the existing return", (target) => {
    expect(returnDestination(nextOf(target))).toBe("/today");
    expect(authenticationDestination(nextOf(target))).toBe("/today");
  });

  it("returns typed destinations in canonical form", () => {
    expect(returnDestination(nextOf(`/task-editor?id=${id}&kind=reminder`))).toBe(
      `/tasks?reminder=${id}`,
    );
    expect(returnDestination(nextOf("/settings?section=security#sessions"))).toBe(
      "/settings?page=security#sessions",
    );
    expect(returnDestination(nextOf("/calendar?event=nope"))).toBe("/calendar");
    expect(returnDestination("")).toBe("/today");
  });

  it("builds the redirect the signed-out gate writes", () => {
    const location = at("/settings?page=security#sessions");
    expect(signInRedirect(location)).toBe(
      `/login?next=${encodeURIComponent("/settings?page=security#sessions")}`,
    );
    expect(returnDestination(new URL(signInRedirect(location), "https://x.invalid").search)).toBe(
      "/settings?page=security#sessions",
    );
  });
});

describe("Settings parity with the web Settings routes", () => {
  it("shares the child page hierarchy", () => {
    expect(settingsSectionParents).toEqual(settingsParents);
  });

  it.each(settingsSections)("writes and reads %s the way the web page does", (section) => {
    expect(settingsDestinationHref({ family: "settings", section })).toBe(settingsPath(section));
    const parsed = parseDestination(`/settings?section=${section}`);
    expect(parsed).toMatchObject({ status: "valid", destination: { section } });
    expect(settingsRoute(`?section=${section}`)).toBe(section);
  });
});
