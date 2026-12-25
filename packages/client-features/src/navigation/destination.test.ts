import { describe, expect, it } from "vitest";
import {
  type Destination,
  destinationHref,
  invalidDestinationRecovery,
  navigationReturnTarget,
  parseDestination,
  resolveNavigation,
  signInHref,
  staleDestinationRecovery,
} from "./index.js";

const id = "10000000-0000-4000-8000-000000000001";
const other = "20000000-0000-4000-8000-000000000002";
const origin = "https://nohmi.example";
const notice = "This link can’t be opened in nohmi.";

/** Canonical href → the typed destination it names. Every row must round-trip exactly. */
const canonical: Array<[string, Destination]> = [
  // Tasks
  [
    `/tasks?task=${id}`,
    { family: "tasks", kind: "record", record: { kind: "task", id, origin: { view: "tasks" } } },
  ],
  [
    `/tasks?from=today&reminder=${id}`,
    {
      family: "tasks",
      kind: "record",
      record: { kind: "reminder", id, origin: { view: "today" } },
    },
  ],
  [
    `/tasks?list=${other}&task=${id}`,
    {
      family: "tasks",
      kind: "record",
      record: { kind: "task", id, origin: { view: "list", listId: other } },
    },
  ],
  [
    `/tasks?list=${id}`,
    { family: "tasks", kind: "container", container: "list", id, archived: false },
  ],
  [
    `/tasks?archive=list&list=${id}`,
    { family: "tasks", kind: "container", container: "list", id, archived: true },
  ],
  [
    `/tasks?archive=project&project=${id}`,
    { family: "tasks", kind: "container", container: "project", id, archived: true },
  ],
  ["/tasks", { family: "tasks", kind: "workspace", path: "/tasks", query: "" }],
  [
    "/tasks?view=history&status=completed",
    { family: "tasks", kind: "workspace", path: "/tasks", query: "view=history&status=completed" },
  ],
  [
    "/tasks?archive=all",
    { family: "tasks", kind: "workspace", path: "/tasks", query: "archive=all" },
  ],
  ["/reminders", { family: "tasks", kind: "workspace", path: "/reminders", query: "" }],
  ["/tasks/lists", { family: "tasks", kind: "workspace", path: "/tasks/lists", query: "" }],
  // Calendar
  ["/calendar", { family: "calendar" }],
  ["/calendar?view=day", { family: "calendar", view: "day" }],
  [
    `/calendar?view=agenda&date=2026-12-05&event=${id}`,
    { family: "calendar", view: "agenda", date: "2026-12-05", event: id },
  ],
  [
    `/calendar?date=2026-11-17&event=${id}&follow=0`,
    { family: "calendar", date: "2026-11-17", event: id, follow: false },
  ],
  ["/calendar?view=week&weekends=1", { family: "calendar", view: "week", weekends: true }],
  ["/calendar?follow=1&weekends=0", { family: "calendar", follow: true, weekends: false }],
  ["/calendar?review=open", { family: "calendar", review: "open" }],
  // Mail
  ["/mail", { family: "mail", scope: "all", accounts: [] }],
  [`/mail?thread=${id}`, { family: "mail", scope: "all", accounts: [], thread: id }],
  [
    `/mail?account=${id}&account=${other}&thread=${id}`,
    { family: "mail", scope: "all", accounts: [id, other], thread: id },
  ],
  [`/mail?mailbox=${id}`, { family: "mail", scope: "all", accounts: [], mailbox: id }],
  ["/mail?unread=1", { family: "mail", scope: "unread", accounts: [] }],
  ["/mail?view=drafts", { family: "mail", scope: "drafts", accounts: [] }],
  ["/mail?view=questions", { family: "mail", scope: "all", managed: "questions", accounts: [] }],
  [
    "/mail?view=starred&q=invoice&compose=new&layout=desktop&review=mail-question%3Aabc",
    {
      family: "mail",
      scope: "starred",
      accounts: [],
      q: "invoice",
      compose: "new",
      layout: "desktop",
      review: "mail-question:abc",
    },
  ],
  // Finances
  ["/finances", { family: "finances", section: "overview" }],
  ["/finances?review=open", { family: "finances", section: "overview", review: "open" }],
  ["/finances/chat", { family: "finances", section: "chat" }],
  [`/finances/chat?message=${id}`, { family: "finances", section: "chat", message: id }],
  [
    "/finances/accounts?accountSearch=Chase",
    { family: "finances", section: "accounts", accountSearch: "Chase" },
  ],
  ["/finances/accounts", { family: "finances", section: "accounts" }],
  [
    "/finances/spending?period=month&mode=Transactions",
    { family: "finances", section: "spending", period: "month", mode: "Transactions" },
  ],
  ["/finances/spending", { family: "finances", section: "spending" }],
  ["/finances/plan?view=Cash+flow", { family: "finances", section: "plan", view: "Cash flow" }],
  ["/finances/plan", { family: "finances", section: "plan" }],
  [
    "/finances/assistant?view=For+you",
    { family: "finances", section: "assistant", view: "For you" },
  ],
  ["/finances/assistant", { family: "finances", section: "assistant" }],
  [
    `/finances/transactions?transactionId=${id}`,
    { family: "finances", section: "transactions", transactionId: id },
  ],
  ["/finances/transactions", { family: "finances", section: "transactions" }],
  // Today, messages and decisions
  ["/today", { family: "today", screen: "today" }],
  ["/messages", { family: "today", screen: "messages" }],
  ["/messages?workspace=mail", { family: "today", screen: "messages", workspace: "mail" }],
  ["/reviews", { family: "today", screen: "decisions" }],
  ["/finances/decisions", { family: "today", screen: "decisions", workspace: "finances" }],
  // Settings
  ["/settings?page=profile", { family: "settings", section: "profile" }],
  [
    "/settings?page=security&subpage=workspace-access",
    { family: "settings", section: "workspace-access" },
  ],
  [
    "/settings?page=mail&review=mail-rule%3Aabc",
    { family: "settings", section: "mail", review: "mail-rule:abc" },
  ],
  // Shell
  ["/login", { family: "shell", screen: "login" }],
  [
    `/login?next=${encodeURIComponent(`/tasks?task=${id}`)}`,
    { family: "shell", screen: "login", next: `/tasks?task=${id}` },
  ],
  ["/signup", { family: "shell", screen: "signup" }],
  ["/forgot-password", { family: "shell", screen: "forgot-password" }],
  ["/setup", { family: "shell", screen: "setup" }],
];

describe("canonical destinations", () => {
  it.each(canonical)("%s → parse → serialize is identical", (href, destination) => {
    expect(parseDestination(href)).toEqual({
      status: "valid",
      destination,
      shape: "canonical",
      href,
      hash: "",
    });
    expect(destinationHref(destination)).toBe(href);
    expect(resolveNavigation(href, { keepScreens: false })).toEqual({ action: "stay" });
  });

  it("keeps the fragment apart from the canonical href and accepts a same-origin URL", () => {
    expect(parseDestination(`${origin}/calendar/?view=day#now`, { origin })).toMatchObject({
      status: "valid",
      href: "/calendar?view=day",
      hash: "#now",
    });
    expect(parseDestination(new URL(`${origin}/today`), { origin })).toMatchObject({
      status: "valid",
      shape: "canonical",
    });
  });
});

/** Legacy shape → canonical href. Both adapters redirect these, keeping the fragment. */
const legacy: Array<[string, string, string]> = [
  // Server-emitted links named by the inventory (D-2 to D-5)
  [
    "search: calendar event",
    `/calendar?follow=0&date=2026-11-17&event=${id}`,
    `/calendar?date=2026-11-17&event=${id}&follow=0`,
  ],
  ["search: mail conversation", `/mail?view=all&thread=${id}`, `/mail?thread=${id}`],
  ["search: archived list", `/tasks?list=${id}&archive=list`, `/tasks?archive=list&list=${id}`],
  [
    "search: archived project",
    `/tasks?project=${id}&archive=project`,
    `/tasks?archive=project&project=${id}`,
  ],
  // Tasks
  ["reminders alias", `/reminders?reminder=${id}`, `/tasks?reminder=${id}`],
  ["task with a trailing slash", `/tasks/?task=${id}`, `/tasks?task=${id}`],
  // Calendar and Mail review redirects
  ["calendar review", "/calendar/review", "/calendar?review=open"],
  ["mail question", `/mail/review?question=${id}`, `/mail?review=mail-question%3A${id}`],
  ["mail unread=0", "/mail?unread=0", "/mail"],
  ["mail view beats unread", "/mail?view=sent&unread=1", "/mail?view=sent"],
  ["mail empty search", "/mail?q=", "/mail"],
  ["mail key order", `/mail?thread=${id}&account=${other}`, `/mail?account=${other}&thread=${id}`],
  // Finances
  ["finance overview alias", "/finances/overview", "/finances"],
  ["finance budgets", "/finances/budgets", "/finances/plan"],
  ["finance review item", `/finances/review?item=${id}`, `/finances?review=finance-review%3A${id}`],
  [
    "finance review case",
    `/finances/review/legacy?case=${id}`,
    `/finances?review=finance-review%3A${id}`,
  ],
  [
    "finance contextual question (push)",
    `/finances/review?contextualQuestion=${id}`,
    `/finances?review=finance-contextual%3A${id}`,
  ],
  [
    "finance approval (push)",
    `/finances/review?approval=${id}`,
    `/finances?review=finance-approval%3A${id}`,
  ],
  [
    "finance question",
    `/finances/review?question=${id}`,
    `/finances?review=finance-question%3A${id}`,
  ],
  [
    "finance spending order",
    "/finances/spending?mode=Summary&period=week",
    "/finances/spending?period=week&mode=Summary",
  ],
  // Today
  ["agent chat", "/agent-chat", "/messages"],
  ["workspace messages", "/tasks/messages", "/messages?workspace=tasks"],
  [
    "workspace messages overrides workspace",
    "/calendar/messages?workspace=mail",
    "/messages?workspace=calendar",
  ],
  ["settings reviews", "/settings?section=reviews", "/reviews"],
  // Settings
  ["settings section", "/settings?section=calendar", "/settings?page=calendar"],
  [
    "settings child section",
    "/settings?section=sessions",
    "/settings?page=security&subpage=sessions",
  ],
  [
    "settings alias",
    "/settings?section=agents",
    "/settings?page=security&subpage=workspace-access",
  ],
  ["settings account", "/settings?page=account", "/settings?page=profile"],
  ["settings ritual data", "/settings?subpage=ritual-data", "/settings?page=rituals"],
  ["settings motives", "/settings?section=motives", "/settings?page=goals"],
  ["settings page motives", "/settings?page=motives", "/settings?page=goals"],
  [
    "settings subpage of another page",
    "/settings?page=profile&subpage=sessions",
    "/settings?page=profile",
  ],
  [
    "settings mail rule (search)",
    `/settings?section=mail&reviewRule=${id}`,
    `/settings?page=mail&review=mail-rule%3A${id}`,
  ],
  ["activity", "/activity", "/settings?page=activity"],
  ["goals", "/goals", "/settings?page=goals"],
  ["motives", "/motives", "/settings?page=goals"],
  ["settings memory", "/settings?section=memory", "/settings?page=memory"],
  ["automations", "/automations", "/settings?page=security&subpage=workspace-access"],
  // Shell
  [
    "login next with legacy target",
    `/login?next=${encodeURIComponent(`/mail?view=all&thread=${id}`)}`,
    `/login?next=${encodeURIComponent(`/mail?thread=${id}`)}`,
  ],
  ["login with an unsafe next", "/login?next=%2F%2Fevil.example", "/login"],
  ["signup with an auth next", "/signup?next=%2Flogin", "/signup"],
];

describe("legacy shapes", () => {
  it.each(legacy)("%s: %s → %s", (_case, input, href) => {
    expect(parseDestination(input)).toMatchObject({ status: "valid", shape: "legacy", href });
    expect(parseDestination(href)).toMatchObject({ status: "valid", shape: "canonical", href });
    expect(resolveNavigation(`${input}#keep`, { keepScreens: true })).toEqual({
      action: "redirect",
      href: `${href}#keep`,
    });
  });
});

/** Invalid input → the defined recovery for its family. */
const invalidInput: Array<[string, string, string]> = [
  ["malformed task id", "/tasks?task=series.1", "/tasks"],
  ["task and reminder", `/tasks?task=${id}&reminder=${id}`, "/tasks"],
  ["malformed list", "/tasks?list=nope", "/tasks"],
  ["repeated list", `/tasks?list=${id}&list=${id}`, "/tasks"],
  ["malformed editor id", "/task-editor?id=nope", "/tasks"],
  ["impossible date", "/calendar?view=day&date=2026-02-30", "/calendar"],
  ["out-of-range date", "/calendar?date=2026-13-45", "/calendar"],
  ["unknown calendar view", "/calendar?view=year", "/calendar"],
  ["malformed event", "/calendar?event=series.2026-11-17", "/calendar"],
  ["malformed follow", "/calendar?follow=yes", "/calendar"],
  ["malformed calendar review", "/calendar?review=..", "/calendar"],
  ["repeated calendar view", "/calendar?view=day&view=week", "/calendar"],
  ["repeated calendar review key", "/calendar/review?question=a&question=b", "/calendar"],
  ["malformed calendar review item", "/calendar/review?question=..", "/calendar"],
  ["malformed thread", "/mail?thread=..", "/mail"],
  ["malformed account", `/mail?account=${id}&account=nope`, "/mail"],
  ["unknown mail view", "/mail?view=archive", "/mail"],
  ["malformed unread", "/mail?unread=yes", "/mail"],
  ["reply compose value", "/mail?compose=forward", "/mail"],
  ["unknown layout", "/mail?layout=wide", "/mail"],
  ["malformed mail review", "/mail?review=..", "/mail"],
  ["repeated thread", `/mail?thread=${id}&thread=${other}`, "/mail"],
  ["repeated mail review key", "/mail/review?question=a&question=b", "/mail"],
  ["malformed mail review item", "/mail/review?question=..", "/mail"],
  ["malformed transaction", "/finances/transactions?transactionId=nope", "/finances"],
  ["malformed chat message", "/finances/chat?message=nope", "/finances"],
  ["unknown period", "/finances/spending?period=decade", "/finances"],
  ["unknown mode", "/finances/spending?mode=Chart", "/finances"],
  ["unknown plan view", "/finances/plan?view=Goals", "/finances"],
  ["unknown assistant view", "/finances/assistant?view=Inbox", "/finances"],
  ["malformed finance review", "/finances?review=..", "/finances"],
  ["repeated period", "/finances/spending?period=week&period=month", "/finances"],
  ["repeated finance review key", "/finances/review?item=a&item=b", "/finances"],
  ["malformed finance review item", "/finances/review?item=..", "/finances"],
  ["unknown messages workspace", "/messages?workspace=notes", "/today"],
  ["repeated messages workspace", "/messages?workspace=mail&workspace=tasks", "/today"],
  ["unknown settings page", "/settings?page=billing", "/settings?page=profile"],
  ["malformed settings review", "/settings?page=mail&review=..", "/settings?page=profile"],
  ["malformed mail rule", "/settings?section=mail&reviewRule=nope", "/settings?page=profile"],
  ["repeated settings page", "/settings?page=mail&page=tasks", "/settings?page=profile"],
];

describe("invalid input", () => {
  it.each(invalidInput)("%s: %s recovers to %s", (_case, input, href) => {
    const parsed = parseDestination(input);
    expect(parsed).toMatchObject({ status: "invalid", recovery: { href, notice } });
    expect(resolveNavigation(input, { keepScreens: true })).toEqual({
      action: "redirect",
      href,
      notice,
    });
    // A recovery href is itself a canonical, valid destination.
    expect(parseDestination(href)).toMatchObject({ status: "valid", shape: "canonical" });
  });

  it.each([
    ["another origin", "https://evil.example/tasks"],
    ["a protocol-relative URL", "//evil.example/tasks"],
    ["credentials", "https://user:secret@nohmi.example/tasks"],
    ["a backslash", "/\\evil.example"],
    ["a control character", "/tasks\n"],
    ["text that is not a URL", "http://["],
  ])("rejects %s as a foreign origin", (_case, input) => {
    expect(parseDestination(input, { origin })).toEqual({
      status: "invalid",
      family: null,
      reason: "foreign-origin",
      recovery: { href: "/today", notice },
    });
  });

  it("uses the pilot recovery for Tasks", () => {
    expect(invalidDestinationRecovery("tasks")).toEqual({ href: "/tasks", notice });
    expect(invalidDestinationRecovery("shell")).toEqual({ href: "/today", notice });
  });
});

/** Addresses outside the typed contract stay exactly as written. */
const unmodeledInput: Array<[string, string | null]> = [
  ["/", null],
  ["/downloads", null],
  ["/task-browser", null],
  ["/calendar-event?id=x", null],
  ["/finance-transaction?id=x", null],
  ["/mail/managed", null],
  ["/tasks/decisions?x=1", "today"],
  ["/today?card=1", "today"],
  ["/messages?draft=1", "today"],
  ["/calendar?layout=desktop", "calendar"],
  ["/calendar?series=1", "calendar"],
  ["/calendar/review?foo=1", "calendar"],
  ["/mail?view=lists&unread=1", "mail"],
  ["/mail/review?foo=1", "mail"],
  ["/mail?foo=1", "mail"],
  ["/finances?layout=expanded", "finances"],
  ["/finances/chat?message=1&x=2", "finances"],
  ["/finances/automations", "finances"],
  ["/finances/profile", "finances"],
  ["/finances/review?foo=1", "finances"],
  ["/settings?section=mail&reviewRule=1&review=2", "settings"],
  ["/settings?section=calendar&reviewRule=1", "settings"],
  ["/settings?section=reviews&review=open", "settings"],
  ["/settings?page=security&focus=1", "settings"],
  ["/goals?x=1", "settings"],
  ["/setup?step=2", "shell"],
  ["/login?next=a&next=b", "shell"],
  ["/login?verifyEmail=token", "shell"],
];

describe("unmodeled addresses", () => {
  it.each(unmodeledInput)("%s stays where it is", (input, family) => {
    expect(parseDestination(input)).toEqual({ status: "unmodeled", family });
    expect(resolveNavigation(input, { keepScreens: false })).toEqual({ action: "stay" });
  });
});

describe("held written forms", () => {
  const editor = `/task-editor?id=${id}&kind=reminder&from=today&readOnly=1`;

  it("keeps the Expo editor on the Expo host and redirects it on the Vite host", () => {
    expect(parseDestination(editor)).toMatchObject({
      status: "valid",
      shape: "screen",
      href: `/tasks?from=today&reminder=${id}`,
    });
    expect(resolveNavigation(editor, { keepScreens: true })).toEqual({ action: "stay" });
    expect(resolveNavigation(`${editor}#x`, { keepScreens: false })).toEqual({
      action: "redirect",
      href: `/tasks?from=today&reminder=${id}#x`,
    });
  });

  it.each(["/task-editor", "/task-editor?kind=task", "/task-editor?kind=reminder"])(
    "keeps the New task page %s on the Expo host, which serves it",
    (page) => {
      expect(resolveNavigation(page, { keepScreens: true })).toEqual({ action: "stay" });
      expect(resolveNavigation(page, { keepScreens: false })).toMatchObject({ href: "/tasks" });
    },
  );

  it.each(["/task-editor?id=", "/task-editor?kind=event", "/tasks?task="])(
    "still recovers from the broken record link %s on the Expo host",
    (link) => {
      expect(resolveNavigation(link, { keepScreens: true })).toMatchObject({
        action: "redirect",
        href: "/tasks",
      });
    },
  );

  it("keeps the Settings list on the Expo host and opens Profile on the Vite host", () => {
    expect(parseDestination("/settings")).toMatchObject({
      status: "valid",
      shape: "legacy",
      href: "/settings?page=profile",
    });
    expect(resolveNavigation("/settings", { keepScreens: true })).toEqual({ action: "stay" });
    expect(resolveNavigation("/settings/#x", { keepScreens: true })).toEqual({ action: "stay" });
    expect(resolveNavigation("/settings#x", { keepScreens: false })).toEqual({
      action: "redirect",
      href: "/settings?page=profile#x",
    });
  });

  it("keeps a record opened inside a filtered view", () => {
    const filtered = `/tasks?view=today&sort=due&task=${id}`;
    expect(parseDestination(filtered)).toMatchObject({
      status: "valid",
      shape: "presentation",
      href: `/tasks?task=${id}`,
    });
    expect(resolveNavigation(filtered, { keepScreens: false })).toEqual({ action: "stay" });
  });

  it("treats a container link with other keys as a workspace view", () => {
    expect(parseDestination(`/tasks?list=${id}&sort=due`)).toMatchObject({
      destination: { kind: "workspace", query: `list=${id}&sort=due` },
    });
    expect(parseDestination(`/tasks?list=${id}&archive=project`)).toMatchObject({
      destination: { kind: "workspace" },
    });
    expect(parseDestination(`/tasks?list=${id}&project=${other}`)).toMatchObject({
      destination: { kind: "workspace" },
    });
  });
});

describe("sign-in return", () => {
  it.each([
    // Typed destinations come back canonical, fragment kept.
    [`/tasks?task=${id}`, `/tasks?task=${id}`],
    [`/task-editor?id=${id}&kind=task&readOnly=1`, `/tasks?task=${id}`],
    [`/reminders?reminder=${id}#notes`, `/tasks?reminder=${id}#notes`],
    [`/mail?view=all&thread=${id}`, `/mail?thread=${id}`],
    [
      `/calendar?follow=0&date=2026-11-17&event=${id}`,
      `/calendar?date=2026-11-17&event=${id}&follow=0`,
    ],
    [`/finances/transactions?transactionId=${id}`, `/finances/transactions?transactionId=${id}`],
    ["/settings?section=security", "/settings?page=security"],
    ["/setup", "/setup"],
    // Held and unmodeled forms come back exactly as written.
    [`/tasks?view=today&task=${id}#x`, `/tasks?view=today&task=${id}#x`],
    ["/settings?page=security&focus=1#sessions", "/settings?page=security&focus=1#sessions"],
    ["/downloads", "/downloads"],
    ["/finances/automations?x=1", "/finances/automations?x=1"],
    // Invalid destinations return their recovery.
    ["/calendar?event=nope", "/calendar"],
    ["/tasks?task=nope", "/tasks"],
  ])("returns %s to %s", (next, target) => {
    expect(navigationReturnTarget(next)).toBe(target);
    expect(parseDestination(signInHref(next))).toMatchObject({
      status: "valid",
      destination: { family: "shell", screen: "login", next: target },
    });
  });

  it.each([
    [null],
    [undefined],
    [""],
    ["today"],
    ["//evil.example"],
    ["/\\evil.example"],
    ["/tasks\u0000"],
    ["/.//evil.example"],
    ["/"],
    ["/login"],
    ["/signup/"],
    ["/forgot-password?next=%2Ftoday"],
  ])("falls back for %s", (next) => {
    expect(navigationReturnTarget(next)).toBeNull();
  });

  it("signs in without a target when the location cannot return", () => {
    expect(signInHref("/login")).toBe("/login");
    expect(signInHref("/settings?page=security")).toBe(
      `/login?next=${encodeURIComponent("/settings?page=security")}`,
    );
  });
});

describe("stale records", () => {
  const event: Destination = { family: "calendar", date: "2026-11-17", event: id, follow: false };
  const thread: Destination = { family: "mail", scope: "starred", accounts: [other], thread: id };

  it.each([403, 404, 410])("recovers a %s to the same view without the record", (status) => {
    expect(staleDestinationRecovery(event, status)).toEqual({
      href: "/calendar?date=2026-11-17&follow=0",
      notice: "This event is no longer available.",
    });
    expect(staleDestinationRecovery(thread, status)).toEqual({
      href: `/mail?account=${other}&view=starred`,
      notice: "This conversation is no longer available.",
    });
    expect(
      staleDestinationRecovery(
        { family: "finances", section: "transactions", transactionId: id },
        status,
      ),
    ).toEqual({
      href: "/finances/transactions",
      notice: "This transaction is no longer available.",
    });
    expect(
      staleDestinationRecovery({ family: "finances", section: "chat", message: id }, status),
    ).toEqual({ href: "/finances/chat", notice: "This message is no longer available." });
    expect(
      staleDestinationRecovery(
        {
          family: "tasks",
          kind: "record",
          record: { kind: "task", id, origin: { view: "today" } },
        },
        status,
      ),
    ).toEqual({ href: "/today", notice: "This task is no longer available." });
  });

  it("keeps retry state for other failures and for destinations without a record", () => {
    expect(staleDestinationRecovery(event, 500)).toBeNull();
    expect(staleDestinationRecovery(event, undefined)).toBeNull();
    expect(staleDestinationRecovery({ family: "calendar" }, 404)).toBeNull();
    expect(
      staleDestinationRecovery({ family: "mail", scope: "all", accounts: [] }, 404),
    ).toBeNull();
    expect(staleDestinationRecovery({ family: "finances", section: "chat" }, 404)).toBeNull();
    expect(
      staleDestinationRecovery({ family: "finances", section: "transactions" }, 404),
    ).toBeNull();
    expect(staleDestinationRecovery({ family: "finances", section: "plan" }, 404)).toBeNull();
    expect(
      staleDestinationRecovery(
        { family: "tasks", kind: "container", container: "list", id, archived: false },
        404,
      ),
    ).toBeNull();
    expect(staleDestinationRecovery({ family: "today", screen: "today" }, 404)).toBeNull();
  });
});

describe("trailing slash normalization", () => {
  it("strips trailing slashes in linear time", async () => {
    const { normalizedPath, trimTrailingSlashes } = await import("./url.js");
    expect(trimTrailingSlashes("/login///")).toBe("/login");
    expect(normalizedPath("///")).toBe("/");
    const hostile = `${"/".repeat(200_000)}x`;
    const started = performance.now();
    expect(trimTrailingSlashes(hostile)).toBe(hostile);
    expect(performance.now() - started).toBeLessThan(50);
  });
});
