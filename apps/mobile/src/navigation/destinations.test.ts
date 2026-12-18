import { parseDestination } from "@personal-os/client-features/navigation";
import { describe, expect, it } from "vitest";
import { nativeLink } from "../features/links/parse";
import {
  expoBrowserHref,
  expoLocation,
  nativeDestination,
  nativeDestinationForUrl,
} from "./destinations";

const id = "10000000-0000-4000-8000-000000000001";
const account = "20000000-0000-4000-8000-000000000002";
const origin = "https://nohmi.example";

describe("expoBrowserHref", () => {
  it("uses the canonical browser path and keeps repeated keys", () => {
    expect(
      expoBrowserHref({ family: "mail", scope: "unread", accounts: [account, id], thread: id }),
    ).toEqual({
      pathname: "/mail",
      params: { account: [account, id], thread: id, unread: "1" },
    });
    expect(expoBrowserHref({ family: "finances", section: "plan", view: "Cash flow" })).toEqual({
      pathname: "/finances/plan",
      params: { view: "Cash flow" },
    });
    expect(expoBrowserHref({ family: "today", screen: "today" })).toEqual({
      pathname: "/today",
      params: {},
    });
  });

  it.each([
    `/mail?account=${account}&account=${id}&thread=${id}`,
    "/finances/spending?period=week&mode=Summary",
    `/calendar?date=2026-11-17&event=${id}&follow=0`,
    "/settings?page=security&subpage=sessions",
  ])("round-trips %s through Expo Router parameters", (href) => {
    const parsed = parseDestination(href);
    if (parsed.status !== "valid") throw new Error("expected a valid destination");
    const route = expoBrowserHref(parsed.destination) as {
      pathname: string;
      params: Record<string, string | string[]>;
    };
    expect(expoLocation(route.pathname, route.params)).toBe(href);
  });

  it("rebuilds a location from router parameters, skipping absent ones", () => {
    expect(expoLocation("/today", {})).toBe("/today");
    expect(expoLocation("/mail", { thread: id, q: undefined })).toBe(`/mail?thread=${id}`);
  });
});

describe("nativeDestination", () => {
  // The association-file paths: the shared contract must agree with the existing link mapper.
  it.each([
    `/tasks?task=${id}`,
    `/reminders?reminder=${id}`,
    `/tasks?list=${account}&task=${id}`,
    `/finances/transactions?transactionId=${id}`,
    `/calendar?follow=0&date=2026-11-17&event=${id}`,
    `/mail?view=all&thread=${id}`,
  ])("opens %s where the iPhone link mapper does", (path) => {
    expect(nativeDestinationForUrl(`${origin}${path}`, origin)).toEqual(
      nativeLink(`${origin}${path}`, origin),
    );
  });

  it.each([
    [{ family: "today", screen: "today" } as const, "/today"],
    [{ family: "today", screen: "messages", workspace: "mail" } as const, "/messages"],
    [{ family: "today", screen: "decisions" } as const, "/reviews"],
    [{ family: "today", screen: "decisions", workspace: "tasks" } as const, "/tasks/decisions"],
  ])("opens %o on its native screen", (destination, pathname) => {
    expect(nativeDestination(destination)).toEqual({
      kind: "screen",
      href: { pathname, params: {} },
    });
  });

  it.each([
    { family: "tasks", kind: "workspace", path: "/tasks", query: "" } as const,
    { family: "calendar", view: "week" } as const,
    { family: "finances", section: "transactions" } as const,
    { family: "finances", section: "plan" } as const,
    { family: "mail", scope: "all", accounts: [] } as const,
    { family: "settings", section: "desktop" } as const,
    { family: "settings", section: "pet" } as const,
    { family: "settings", section: "wallpaper" } as const,
    { family: "shell", screen: "setup" } as const,
  ])("has no native screen for %o", (destination) => {
    expect(nativeDestination(destination)).toEqual({ kind: "unsupported" });
  });

  it.each([
    ["/settings?page=security", "/settings/security", {}],
    ["/settings?page=security&subpage=sessions", "/settings/security", {}],
    ["/settings?section=sessions", "/settings/security", {}],
    ["/settings?page=security&subpage=workspace-access", "/settings/agents/access", {}],
    ["/settings?section=agents", "/settings/agents/access", {}],
    ["/automations", "/settings/agents/access", {}],
    ["/settings?page=security&subpage=invitations", "/settings/security/invitations", {}],
    ["/settings?page=connections&subpage=agent-settings", "/settings/agents", {}],
    ["/settings?page=connections&subpage=agent-connections", "/settings/agents/connected", {}],
    ["/settings?section=connections", "/settings/connections", {}],
    ["/settings?page=profile&subpage=setup", "/settings/profile", {}],
    ["/settings", "/settings/profile", {}],
    ["/settings?page=appearance", "/settings", {}],
    ["/settings?section=appearance", "/settings", {}],
    ["/activity", "/settings/activity", {}],
    ["/motives", "/settings/goals", {}],
    ["/settings?page=rituals", "/settings/rituals", {}],
    ["/settings?section=ritual-data", "/settings/rituals", {}],
    ["/settings?page=rituals&subpage=ritual-history", "/settings/rituals/history", {}],
    [
      "/settings?page=rituals&subpage=ritual-morning",
      "/settings/rituals/edit",
      { kind: "morning" },
    ],
    [
      "/settings?page=rituals&subpage=ritual-evening",
      "/settings/rituals/edit",
      { kind: "evening" },
    ],
    ["/settings?page=notifications", "/settings/notifications", {}],
    ["/settings?page=texting", "/settings/texting", {}],
    ["/settings?page=calendar", "/settings/calendar", {}],
    ["/settings?page=mail", "/settings/mail", {}],
    [
      `/finances/review?approval=${id}`,
      "/finances/assistant",
      { view: "For you", review: `finance-approval:${id}` },
    ],
    [`/settings?section=mail&reviewRule=${id}`, "/settings/mail/rule", { id }],
    [`/settings?page=mail&review=mail-rule%3A${id}`, "/settings/mail/rule", { id }],
  ])("opens the Settings link %s on its native screen", (path, pathname, params) => {
    expect(nativeDestinationForUrl(`${origin}${path}`, origin)).toEqual({
      kind: "screen",
      href: { pathname, params },
    });
  });

  it("rejects links that name no destination", () => {
    expect(nativeDestinationForUrl(`https://evil.example/tasks?task=${id}`, origin)).toBeNull();
    expect(nativeDestinationForUrl(`${origin}/tasks?task=nope`, origin)).toBeNull();
    expect(nativeDestinationForUrl(`${origin}/downloads`, origin)).toBeNull();
  });
});
