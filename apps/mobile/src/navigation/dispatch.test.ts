import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { navigationReturnTarget, signInHref } from "@personal-os/client-features/navigation";
import { describe, expect, it } from "vitest";
import { dispatch, expoAlias, expoHref, expoPaths, owns } from "./dispatch";

const id = "10000000-0000-4000-8000-000000000001";
const list = "20000000-0000-4000-8000-000000000002";
const notice = "This link can’t be opened in nohmi.";

describe("owns", () => {
  // A screen missing here opens on iPhone but falls back to Today in the browser and Mac app.
  it("owns every workspace screen in the Expo app", () => {
    const app = join(import.meta.dirname, "../app");
    const screens = ["", "(workspaces)"].flatMap((group) =>
      ["calendar", "finances", "mail", "tasks"].flatMap((workspace) => {
        const folder = join(app, group, workspace);
        if (!existsSync(folder)) return [];
        return readdirSync(folder)
          .filter((file) => file.endsWith(".tsx") && !file.startsWith("_") && !file.includes("["))
          .map((file) => `/${workspace}/${file.replace(/(\.web)?\.tsx$/, "")}`)
          .map((path) => path.replace(/\/index$/, ""));
      }),
    );
    expect(screens).toEqual(
      expect.arrayContaining(["/tasks/plan", "/mail/overview", "/mail/chat", "/finances"]),
    );
    // `/mail/review` is the legacy review address: it opens Mail's decisions, as on iPhone.
    expect(screens.filter((path) => !owns(path) && dispatch(path).owner !== "expo")).toEqual([]);
  });

  it("opens a shared Project and its invite link instead of falling back to Today", () => {
    for (const path of [
      `/project-share?id=${id}`,
      "/project-invite?token=tok_en-1",
      "/join?invite=tok_en-1",
    ])
      expect(dispatch(path)).toEqual({ owner: "expo", href: path, replace: false });
    // Someone who follows the link signed out returns to it after sign-in.
    expect(signInHref("/join?invite=tok_en-1")).toBe("/login?next=%2Fjoin%3Finvite%3Dtok_en-1");
  });

  // Inventory sections A and B at 663f3da6: the decision this module takes over from the layout.
  it.each([
    ["/today", ""],
    ["/messages", "?workspace=mail"],
    ["/agent-chat", ""],
    ["/reviews", ""],
    // Legacy conversation bookmarks redirect inside Expo (NOH-157, inventory W-15).
    ["/calendar/messages", ""],
    ["/finances/messages", "?preview=agent"],
    ["/task-editor", `?id=${id}&kind=task`],
    ["/finance-transaction", `?id=${id}`],
    ["/mail/decisions", ""],
    ["/tasks", `?task=${id}`],
    ["/tasks/lists", ""],
    ["/reminders", "?view=completed"],
    // Aliased to the workspace decisions and Finance screens (NOH-163).
    ["/tasks", "?review=open"],
    ["/finances", "?review=open"],
    // Workspace review items and managed Mail pages open Expo decisions and Mail screens
    // (package 19).
    ["/tasks", "?review=open&view=all"],
    ["/tasks", `?review=attention:${id}`],
    ["/tasks", `?view=today&review=attention:${id}`],
    ["/calendar", `?review=attention:${id}`],
    ["/calendar", `?review=calendar-question:${id}`],
    ["/calendar", `?view=month&review=reconnect:calendar:${id}`],
    ["/mail", `?review=mail-question:${id}`],
    ["/mail", `?review=mail-rule:${id}`],
    ["/mail", `?review=mail-run:${id}&thread=${id}`],
    ["/mail", "?view=questions"],
    ["/mail", "?view=lists"],
    ["/mail", "?view=setup"],
    ["/mail", "?view=decisions"],
    ["/mail", "?managed=lists"],
    ["/mail", `?managed=lists&list=${list}`],
    ["/mail", "?managed=setup"],
    ["/mail", "?managed=decisions"],
    ["/tasks/decisions", `?review=attention:${id}&return=%2Ftasks%3Fview%3Dtoday`],
    ["/mail/decisions", "?view=questions"],
    ["/tasks/plan", ""],
    ["/finances/payday", ""],
    ["/finances/months", ""],
    ["/finances/months", "?month=2026-11"],
    ["/finances/activity", ""],
    ["/mail", `?thread=${id}&account=${list}`],
    ["/mail", `?view=all&thread=${id}`],
    ["/mail", `?layout=desktop&thread=${id}`],
    ["/mail", `?mailbox=${list}&view=snoozed&q=receipt`],
    ["/calendar", "?view=agenda&date=2026-12-05"],
    ["/calendar", `?event=${id}`],
    ["/calendar", `?follow=0&event=${id}`],
    ["/calendar", "?view=day&date=2026-11-17&follow=1&weekends=0"],
    // Week and month grids and the default layout (inventory I-4).
    ["/calendar", ""],
    ["/calendar", "?follow=1"],
    ["/calendar", "?date=2026-11-17&weekends=0"],
    ["/calendar", "?view=week"],
    ["/calendar", "?view=week&date=2026-11-17&follow=1"],
    ["/calendar", "?view=month&date=2026-11-01"],
    ["/finances/accounts", "?accountSearch=Chase"],
    ["/finances/assistant", "?view=For+you"],
    ["/finances/transactions", `?transactionId=${id}`],
    // The ledger and every filter shape it honors (A-F8, NOH-155).
    ["/finances/transactions", ""],
    ["/finances/transactions", "?search=coffee"],
    ["/finances/transactions", `?accountId=${id}&accountId=${list}`],
    ["/finances/transactions", `?accountIds=${id},${list}&categoryId=${id}`],
    ["/finances/transactions", "?uncategorized=true&flow=out&minAmount=5&maxAmount=20.50"],
    ["/finances/transactions", "?hasNotes=false&from=2026-11-01&to=2026-11-30&pending=posted"],
    ["/finances/transactions", "?reviewState=needs_review&sortBy=amount&sortDirection=asc"],
    ["/finances/transactions", "?review=resolved&view=table"],
    ["/finances/transactions", `?search=rent&transactionId=${id}`],
    ["/finances/chat", `?message=${id}`],
    ["/tasks", `?list=${list}&archive=list`],
    ["/tasks", `?archive=project&project=${list}`],
    ["/mail", `?thread=${id}&compose=reply`],
    ["/mail", `?thread=${id}&compose=new`],
    // Settings (NOH-158, inventory W-18 to W-23): canonical pages and Expo screen addresses.
    ["/settings", ""],
    ["/settings", "?page=security"],
    ["/settings", `?page=mail&review=mail-rule%3A${id}`],
    // The Mac app's own pages, the setup replay and unknown keys (I-5).
    ["/settings", "?page=profile&subpage=setup"],
    ["/settings", "?page=desktop"],
    ["/settings", "?page=pet"],
    ["/settings", "?page=wallpaper"],
    ["/settings", "?page=notifications"],
    ["/settings", "?page=security&review=open"],
    ["/settings", "?page=profile&extra=1"],
    ["/settings/friends", ""],
    ["/settings/security/device", `?id=${id}`],
    ["/settings/profile", ""],
    ["/memory", ""],
  ])("Expo owns %s%s", (path, search) => {
    expect(owns(path, search)).toBe(true);
  });

  it.each([
    ["/settings/notifications/global", ""],
    ["/settings/widgets", ""],
    ["/tasks", `?archive=list&list=${list}&view=all`],
    ["/tasks/lists", "?sort=name"],
    ["/calendar", "?view=day&layout=desktop"],
    ["/calendar", "?view=week&layout=desktop"],
    ["/mail", "?compose=reply"],
    // Managed Mail pages beside other keys, and shapes with no managed reading.
    ["/mail", `?view=lists&account=${id}`],
    ["/mail", "?view=questions&view=lists"],
    ["/mail", "?managed=questions"],
    ["/mail", "?managed=decisions&decision=abc"],
    ["/mail", "?managed=lists&list=a%2Fb"],
    ["/mail", "?view=lists&managed=lists"],
    // Ledger tools and presentations the Expo ledger has no screen for (inventory I-3).
    ["/finances/transactions", "?import=1"],
    ["/finances/transactions", "?checks=1"],
    ["/finances/transactions", "?checks=1&financeTask=correct"],
    ["/finances/transactions", "?financeTask=import"],
    ["/finances/transactions", "?layout=expanded"],
    ["/finances/transactions", `?merchantIds=${id}`],
    ["/finances/transactions", "?view=cards"],
    ["/finances/transactions", "?group=category"],
    ["/finances/transactions", `?spending=${encodeURIComponent("{}")}`],
    ["/finances/transactions", "?pending=true"],
    ["/finances/transactions", "?flow=sideways"],
    ["/finances/transactions", "?minAmount=20&maxAmount=5"],
    ["/finances/transactions", "?from=2026-12-01&to=2026-11-01"],
    ["/finances/transactions", "?search=a&search=b"],
    ["/finances/transactions", "?review=resolved&reviewState=resolved"],
    ["/finances/accounts", "?unsupported=1"],
    ["/downloads", ""],
    // Review links Expo has no screen for stay with the web review overlay (inventory A-*).
    ["/finances", "?review=finance-budget:plan"],
    // A repeated or malformed review token has no single item to focus.
    ["/tasks", `?review=attention:${id}&review=open`],
    ["/tasks", "?review=a%2Fb"],
    ["/finances/activity", "?cursor=1"],
    ["/finances/reviews/nope", ""],
  ])("Expo has no screen for %s%s", (path, search) => {
    expect(owns(path, search)).toBe(false);
  });

  it("accepts parsed search parameters and lists only rooted paths", () => {
    expect(owns("/mail", new URLSearchParams({ unread: "1" }))).toBe(true);
    expect(owns("/today")).toBe(true);
    expect([...expoPaths].every((path) => path.startsWith("/") && !path.endsWith("/"))).toBe(true);
  });
});

describe("dispatch", () => {
  it.each([
    // Canonical locations keep their written form, fragment included.
    [`/tasks?task=${id}#notes`, { owner: "expo", href: `/tasks?task=${id}#notes`, replace: false }],
    ["/settings?page=security", { owner: "expo", href: "/settings?page=security", replace: false }],
    ["/settings?page=desktop", { owner: "expo", href: "/settings?page=desktop", replace: false }],
    ["/downloads", { owner: "web", href: "/downloads", replace: false }],
    ["/", { owner: "none", href: "/", replace: false }],
    // Screen addresses stay on this host.
    [
      `/task-editor?id=${id}&kind=task&readOnly=1`,
      { owner: "expo", href: `/task-editor?id=${id}&kind=task&readOnly=1`, replace: false },
    ],
    // Server-emitted links (inventory D-2 to D-5).
    [`/mail?view=all&thread=${id}`, { owner: "expo", href: `/mail?thread=${id}`, replace: true }],
    [
      `/calendar?follow=0&date=2026-11-17&event=${id}`,
      { owner: "expo", href: `/calendar?date=2026-11-17&event=${id}&follow=0`, replace: true },
    ],
    [
      `/finances/transactions?transactionId=${id}`,
      { owner: "expo", href: `/finances/transactions?transactionId=${id}`, replace: false },
    ],
    [
      `/finances/transactions?categoryId=${id}&sortBy=amount#x`,
      {
        owner: "expo",
        href: `/finances/transactions?categoryId=${id}&sortBy=amount#x`,
        replace: false,
      },
    ],
    // The shell's "Add transaction" fragment; the Expo ledger opens the editor from it.
    [
      "/finances/transactions#finance-add-transaction",
      { owner: "expo", href: "/finances/transactions#finance-add-transaction", replace: false },
    ],
    [
      "/finances/transactions?import=1",
      { owner: "web", href: "/finances/transactions?import=1", replace: false },
    ],
    [
      `/tasks?list=${list}&archive=list`,
      { owner: "expo", href: `/tasks?archive=list&list=${list}`, replace: true },
    ],
    // Legacy aliases.
    [`/reminders?reminder=${id}`, { owner: "expo", href: `/tasks?reminder=${id}`, replace: true }],
    ["/agent-chat", { owner: "expo", href: "/messages", replace: true }],
    [
      "/tasks/messages?workspace=mail",
      { owner: "expo", href: "/messages?workspace=tasks", replace: true },
    ],
    ["/finances/budgets", { owner: "expo", href: "/finances/plan", replace: true }],
    ["/settings?section=mail", { owner: "expo", href: "/settings?page=mail", replace: true }],
    ["/calendar/", { owner: "expo", href: "/calendar", replace: true }],
    // Expo aliases (NOH-163): push, SMS and review-projection links open their iPhone screens.
    [
      `/finances/review?contextualQuestion=${id}`,
      {
        owner: "expo",
        href: `/finance-chat-reference?id=${id}&kind=contextual_question`,
        replace: true,
      },
    ],
    [
      `/finances/review?case=${id}`,
      { owner: "expo", href: `/finance-chat-reference?id=${id}&kind=review_case`, replace: true },
    ],
    [
      `/finances/review?approval=${id}`,
      {
        owner: "expo",
        href: `/finances/assistant?view=For+you&review=finance-approval%3A${id}`,
        replace: true,
      },
    ],
    [
      `/finances/review?question=${id}`,
      {
        owner: "expo",
        href: `/finances/assistant?view=For+you&review=finance-question%3A${id}`,
        replace: true,
      },
    ],
    [
      "/finances/review",
      { owner: "expo", href: "/finances/assistant?view=For+you", replace: true },
    ],
    [
      "/finances?review=open#queue",
      { owner: "expo", href: "/finances/assistant?view=For+you#queue", replace: true },
    ],
    [
      "/finances/activity",
      { owner: "expo", href: "/finances/assistant?view=Activity", replace: true },
    ],
    [
      `/finances/reviews/${id}`,
      { owner: "expo", href: `/finance-reviews?view=period&id=${id}`, replace: true },
    ],
    ["/finances/reviews", { owner: "expo", href: "/finances", replace: true }],
    ["/tasks?review=open", { owner: "expo", href: "/tasks/decisions", replace: true }],
    ["/mail/review", { owner: "expo", href: "/mail/decisions", replace: true }],
    ["/calendar/review", { owner: "expo", href: "/calendar/decisions", replace: true }],
    // A review item opens its workspace decisions focused on it (package 19); the page it was
    // opened over is kept as the address the review closes to.
    [
      `/mail/review?question=${id}`,
      { owner: "expo", href: `/mail/decisions?review=mail-question%3A${id}`, replace: true },
    ],
    [
      `/tasks?review=attention:${id}`,
      { owner: "expo", href: `/tasks/decisions?review=attention%3A${id}`, replace: true },
    ],
    [
      `/calendar?view=month&date=2026-12-01&review=attention:${id}#card`,
      {
        owner: "expo",
        href: `/calendar/decisions?review=attention%3A${id}&return=%2Fcalendar%3Fview%3Dmonth%26date%3D2026-12-01#card`,
        replace: true,
      },
    ],
    ["/tasks?view=all&review=open", { owner: "expo", href: "/tasks/decisions", replace: true }],
    ["/mail?view=lists", { owner: "expo", href: "/mail/managed", replace: true }],
    ["/mail?view=setup", { owner: "expo", href: "/mail/managed?view=setup", replace: true }],
    ["/mail?view=decisions", { owner: "expo", href: "/mail/decisions", replace: true }],
    [
      "/mail?view=questions",
      { owner: "expo", href: "/mail/decisions?view=questions", replace: true },
    ],
    [
      `/mail?managed=lists&list=${list}`,
      { owner: "expo", href: `/mail/managed?list=${list}`, replace: true },
    ],
    ["/mail?managed=setup", { owner: "expo", href: "/mail/managed?view=setup", replace: true }],
    // Reload of a focused review keeps it as written.
    [
      `/tasks/decisions?review=attention%3A${id}`,
      { owner: "expo", href: `/tasks/decisions?review=attention%3A${id}`, replace: false },
    ],
  ])("%s", (location, expected) => {
    expect(dispatch(location)).toEqual(expected);
  });

  it("sends invalid input to its recovery with a notice", () => {
    // Recovery lands on the default layout, which Expo now renders (inventory A-C6).
    expect(dispatch("/calendar?event=nope")).toEqual({
      owner: "expo",
      href: "/calendar",
      replace: true,
      notice,
    });
    expect(dispatch("/tasks?task=nope")).toEqual({
      owner: "expo",
      href: "/tasks",
      replace: true,
      notice,
    });
  });
});

describe("Settings (NOH-158)", () => {
  const rule = `/settings?page=mail&review=mail-rule%3A${id}`;
  it.each([
    // Canonical pages and subpages Expo renders keep their written form.
    ["/settings?page=profile", "expo", "/settings?page=profile", false],
    [
      "/settings?page=connections&subpage=agent-settings",
      "expo",
      "/settings?page=connections&subpage=agent-settings",
      false,
    ],
    [
      "/settings?page=connections&subpage=agent-connections",
      "expo",
      "/settings?page=connections&subpage=agent-connections",
      false,
    ],
    [
      "/settings?page=security&subpage=sessions",
      "expo",
      "/settings?page=security&subpage=sessions",
      false,
    ],
    [
      "/settings?page=security&subpage=workspace-access",
      "expo",
      "/settings?page=security&subpage=workspace-access",
      false,
    ],
    [
      "/settings?page=security&subpage=invitations",
      "expo",
      "/settings?page=security&subpage=invitations",
      false,
    ],
    [
      "/settings?page=goals&subpage=completed-outcomes",
      "expo",
      "/settings?page=goals&subpage=completed-outcomes",
      false,
    ],
    [
      "/settings?page=rituals&subpage=ritual-morning",
      "expo",
      "/settings?page=rituals&subpage=ritual-morning",
      false,
    ],
    [
      "/settings?page=rituals&subpage=ritual-evening",
      "expo",
      "/settings?page=rituals&subpage=ritual-evening",
      false,
    ],
    [
      "/settings?page=rituals&subpage=ritual-history",
      "expo",
      "/settings?page=rituals&subpage=ritual-history",
      false,
    ],
    ...[
      "activity",
      "goals",
      "memory",
      "rituals",
      "calendar",
      "tasks",
      "mail",
      "finances",
      "texting",
      "connections",
      "security",
    ].map((page) => [`/settings?page=${page}`, "expo", `/settings?page=${page}`, false] as const),
    [rule, "expo", rule, false],
    // The Settings list, which a refresh on a phone must not turn into Profile.
    ["/settings", "expo", "/settings", false],
    // Legacy shapes canonicalize first (W-18 to W-21), fragment kept.
    ["/settings?section=security#sessions", "expo", "/settings?page=security#sessions", true],
    ["/settings?section=account", "expo", "/settings?page=profile", true],
    ["/settings?section=calendars", "expo", "/settings?page=calendar", true],
    ["/settings?section=agents", "expo", "/settings?page=security&subpage=workspace-access", true],
    ["/settings?section=ritual-data", "expo", "/settings?page=rituals", true],
    ["/automations", "expo", "/settings?page=security&subpage=workspace-access", true],
    ["/activity", "expo", "/settings?page=activity", true],
    ["/goals", "expo", "/settings?page=goals", true],
    ["/motives", "expo", "/settings?page=goals", true],
    [`/settings?section=mail&reviewRule=${id}`, "expo", rule, true],
    // W-22: the decision queue.
    ["/settings?section=reviews", "expo", "/reviews", true],
    // W-23: the Mac app's own pages open inside Settings.
    ["/settings?section=wallpaper", "expo", "/settings?page=wallpaper", true],
    // Appearance has no web page either; Expo opens Profile in its place.
    ["/settings?page=appearance", "expo", "/settings?page=appearance", false],
    ["/settings?section=pet", "expo", "/settings?page=pet", true],
    ["/settings?section=notifications", "expo", "/settings?page=notifications", true],
    ["/settings?page=profile&subpage=setup", "expo", "/settings?page=profile&subpage=setup", false],
    // A connector return keeps its address until the shell has shown the outcome (D-12).
    [
      "/settings?section=connections&connection_result=connected",
      "expo",
      "/settings?section=connections&connection_result=connected",
      false,
    ],
    // Invalid pages recover to Profile, which Expo renders.
    ["/settings?page=nope", "expo", "/settings?page=profile", true],
    // Expo screen addresses with a canonical form become it (history replace).
    ["/settings/profile", "expo", "/settings?page=profile", true],
    ["/settings/agents", "expo", "/settings?page=connections&subpage=agent-settings", true],
    ["/settings/agents/access", "expo", "/settings?page=security&subpage=workspace-access", true],
    [
      "/settings/agents/connected",
      "expo",
      "/settings?page=connections&subpage=agent-connections",
      true,
    ],
    ["/settings/security/invitations", "expo", "/settings?page=security&subpage=invitations", true],
    ["/settings/rituals/history", "expo", "/settings?page=rituals&subpage=ritual-history", true],
    ["/settings/rituals/edit", "expo", "/settings?page=rituals&subpage=ritual-morning", true],
    [
      "/settings/rituals/edit?kind=evening",
      "expo",
      "/settings?page=rituals&subpage=ritual-evening",
      true,
    ],
    [`/settings/mail/rule?id=${id}`, "expo", rule, true],
    ["/memory", "expo", "/settings?page=memory", true],
    ["/settings/notifications", "expo", "/settings?page=notifications", true],
    // Screen addresses without a canonical form stay.
    ["/settings/friends", "expo", "/settings/friends", false],
    [`/settings/friends/person?id=${id}`, "expo", `/settings/friends/person?id=${id}`, false],
    ["/settings/agents/policy", "expo", "/settings/agents/policy", false],
    ["/settings/devices", "expo", "/settings/devices", false],
    ["/settings/devices/computer?id=1", "expo", "/settings/devices/computer?id=1", false],
    ["/settings/workspace-tour", "expo", "/settings/workspace-tour", false],
    ["/settings/rituals/edit?kind=noon", "expo", "/settings/rituals/edit?kind=noon", false],
    ["/settings/mail/rule?id=nope", "expo", "/settings/mail/rule?id=nope", false],
  ] as const)("%s", (location, owner, href, replace) => {
    expect(dispatch(location)).toMatchObject({ owner, href, replace });
    // The shown address is stable: reloading it renders the same owner without a change.
    expect(dispatch(href)).toMatchObject({ owner, href, replace: false });
  });
});

describe("Expo aliases", () => {
  it("returns undefined for every location without one and keeps fragments", () => {
    expect(expoAlias("/tasks", "")).toBeUndefined();
    expect(expoAlias("/finances", "?review=open&review=open")).toBeUndefined();
    expect(expoAlias("/finances", `?review=finance-review:${id}:extra`)).toBeUndefined();
    expect(expoAlias("/finances", "?review=finance-contextual:nope")).toBeUndefined();
    expect(expoHref("/today#top")).toBe("/today#top");
    expect(expoHref("/finances/activity/#x")).toBe("/finances/assistant?view=Activity#x");
  });

  // Dispatch has no account input: a signed-out or demo browser gets the same Expo screen, and
  // the sign-in return target of every alias stays on that screen.
  it.each([
    `/finances/review?contextualQuestion=${id}`,
    `/finances/review?case=${id}`,
    "/finances/activity",
    `/finances/reviews/${id}`,
    "/tasks?review=open",
    "/mail/review",
    `/mail/review?question=${id}`,
    `/tasks?view=today&review=attention:${id}`,
    "/mail?view=questions",
    "/mail?managed=lists",
  ])("signs in back to the Expo screen for %s", (location) => {
    const { href } = dispatch(location);
    const next = navigationReturnTarget(href);
    expect(next).toBe(href);
    expect(signInHref(location)).toMatch(/^\/login\?next=/);
    expect(dispatch(next ?? "").owner).toBe("expo");
    // Reload of the shown screen is a no-op dispatch.
    expect(dispatch(href)).toEqual({ owner: "expo", href, replace: false });
  });
});
