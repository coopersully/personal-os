import { describe, expect, it } from "vitest";
import { dispatch, expoPaths, owns } from "./dispatch";

const id = "10000000-0000-4000-8000-000000000001";
const list = "20000000-0000-4000-8000-000000000002";
const notice = "This link can’t be opened in nohmi.";

describe("owns", () => {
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
    ["/mail", `?thread=${id}&account=${list}`],
    ["/mail", `?view=all&thread=${id}`],
    ["/mail", `?layout=desktop&thread=${id}`],
    ["/mail", `?mailbox=${list}&view=snoozed&q=receipt`],
    ["/calendar", "?view=agenda&date=2026-12-05"],
    ["/calendar", `?event=${id}`],
    ["/calendar", `?follow=0&event=${id}`],
    ["/calendar", "?view=day&date=2026-11-17&follow=1&weekends=0"],
    ["/finances/accounts", "?accountSearch=Chase"],
    ["/finances/assistant", "?view=For+you"],
    ["/finances/transactions", `?transactionId=${id}`],
    ["/finances/chat", `?message=${id}`],
    ["/tasks", `?list=${list}&archive=list`],
    ["/tasks", `?archive=project&project=${list}`],
    ["/mail", `?thread=${id}&compose=reply`],
    ["/mail", `?thread=${id}&compose=new`],
  ])("Expo owns %s%s", (path, search) => {
    expect(owns(path, search)).toBe(true);
  });

  it.each([
    ["/settings", "?page=security"],
    ["/tasks", "?review=open"],
    ["/tasks", `?archive=list&list=${list}&view=all`],
    ["/tasks/lists", "?sort=name"],
    ["/calendar", ""],
    ["/calendar", "?view=week"],
    ["/calendar", "?view=week&date=2026-11-17&follow=1"],
    ["/calendar", "?view=day&layout=desktop"],
    ["/mail", "?compose=reply"],
    ["/mail", "?view=questions"],
    ["/finances/transactions", ""],
    ["/finances/accounts", "?unsupported=1"],
    ["/downloads", ""],
  ])("the compatibility renderer owns %s%s", (path, search) => {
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
    ["/settings?page=security", { owner: "web", href: "/settings?page=security", replace: false }],
    ["/downloads", { owner: "web", href: "/downloads", replace: false }],
    ["/", { owner: "web", href: "/", replace: false }],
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
    ["/settings?section=mail", { owner: "web", href: "/settings?page=mail", replace: true }],
    ["/calendar/", { owner: "web", href: "/calendar", replace: true }],
  ])("%s", (location, expected) => {
    expect(dispatch(location)).toEqual(expected);
  });

  it("sends invalid input to its recovery with a notice", () => {
    expect(dispatch("/calendar?event=nope")).toEqual({
      owner: "web",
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
