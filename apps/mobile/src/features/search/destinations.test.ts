import { expect, it } from "vitest";
import {
  searchDestination,
  searchEventTime,
  searchResultIcon,
  searchResultLine,
  searchResultPreview,
  searchTitleRank,
} from "./destinations";

const result = (kind: string, state: string | null = null, title = "Name", href = "/web-only") => ({
  id: "r1",
  kind,
  title,
  preview: "",
  href,
  state,
});
it.each([
  ["calendar", "Event", "push", { pathname: "/calendar-event", params: { id: "r1" } }],
  ["calendar", "Calendar", "push", { pathname: "/settings/calendar/source", params: { id: "r1" } }],
  ["tasks", "Task", "push", { pathname: "/task-editor", params: { id: "r1", kind: "task" } }],
  [
    "tasks",
    "Reminder",
    "push",
    { pathname: "/task-editor", params: { id: "r1", kind: "reminder" } },
  ],
  [
    "tasks",
    "List",
    "push",
    {
      pathname: "/task-browser",
      params: { title: "Name", view: "all", kind: "task", listId: "r1" },
    },
  ],
  [
    "tasks",
    "Project",
    "push",
    {
      pathname: "/task-browser",
      params: { title: "Name", view: "all", kind: "task", projectId: "r1" },
    },
  ],
  ["mail", "Conversation", "navigate", "/mail"],
  ["mail", "Mailbox", "navigate", "/mail/mailboxes"],
  ["mail", "Rule", "push", { pathname: "/settings/mail/rule", params: { id: "r1" } }],
  ["finances", "Transaction", "push", { pathname: "/finance-transaction", params: { id: "r1" } }],
  ["finances", "Account", "push", { pathname: "/finance-account", params: { id: "r1" } }],
  ["finances", "Category", "push", "/settings/finances"],
  ["notes", "Page", "push", { pathname: "/notes/page", params: { id: "r1" } }],
  ["notes", "Collection", "push", { pathname: "/notes/page", params: { id: "r1" } }],
  ["finances", "Plan", "navigate", "/finances/plan"],
  ["calendar", "Something new", "navigate", "/calendar"],
] as const)("opens a %s %s result with %s", (workspace, kind, open, href) => {
  expect(searchDestination(workspace, result(kind))).toEqual({ kind: "screen", href, open });
});
const screenHref = (destination: ReturnType<typeof searchDestination>) =>
  destination.kind === "screen" ? destination.href : null;
it("shows every status inside a closed or archived container and opens Mail for an unlinked conversation", () => {
  expect(screenHref(searchDestination("tasks", result("Project", "Completed")))).toMatchObject({
    params: { projectId: "r1", status: "all" },
  });
  expect(screenHref(searchDestination("tasks", result("List", "Archived")))).toMatchObject({
    params: { listId: "r1", status: "all" },
  });
  // Mail's list search reads inboxes only, so it cannot show an archived conversation.
  expect(searchDestination("mail", result("Conversation", "Archived"))).toEqual({
    kind: "screen",
    href: "/mail/mailboxes",
    open: "navigate",
  });
  expect(
    screenHref(searchDestination("mail", result("Conversation", null, "from:confidential"))),
  ).toEqual("/mail");
  expect(searchDestination("mail", result("Conversation", null, " "))).toEqual({
    kind: "screen",
    href: "/mail",
    open: "navigate",
  });
});

const id = "10000000-0000-4000-8000-000000000001";
const linked = (kind: string, href: string, state: string | null = null) => ({
  ...result(kind, state),
  id,
  href,
});
it.each([null, "Archived"])("opens an unlinked Mail result by thread ID alone (%s)", (state) => {
  const item = { ...result("Conversation", state, "from:confidential"), id };
  expect(searchDestination("mail", item)).toEqual({ kind: "conversation", id });
});
// Server links from `apps/api/src/workspace-search/sources.ts` (inventory D-1 to D-5).
it.each([
  [
    "calendar",
    linked("Event", `/calendar?follow=0&date=2026-12-05&event=${id}`),
    { kind: "screen", open: "push", href: { pathname: "/calendar-event", params: { id } } },
  ],
  [
    "tasks",
    linked("Task", `/tasks?task=${id}`),
    {
      kind: "screen",
      open: "push",
      href: { pathname: "/task-editor", params: { id, kind: "task" } },
    },
  ],
  [
    "tasks",
    linked("Reminder", `/reminders?reminder=${id}`),
    {
      kind: "screen",
      open: "push",
      href: { pathname: "/task-editor", params: { id, kind: "reminder" } },
    },
  ],
  [
    "finances",
    linked("Transaction", `/finances/transactions?transactionId=${id}`),
    { kind: "screen", open: "push", href: { pathname: "/finance-transaction", params: { id } } },
  ],
  // Mail has no conversation route: the shared opener reads the thread, archived or not.
  ["mail", linked("Conversation", `/mail?view=all&thread=${id}`), { kind: "conversation", id }],
  [
    "mail",
    linked("Conversation", `/mail?view=all&thread=${id}`, "Archived"),
    { kind: "conversation", id },
  ],
] as const)(
  "opens a %s server link through the shared destination contract",
  (workspace, item, expected) => {
    expect(searchDestination(workspace, item)).toEqual(expected);
  },
);

it("falls back to the kind's nearest screen when the contract has no native screen", () => {
  // Containers, mailboxes, settings and the accounts page carry no record screen of their own.
  expect(searchDestination("tasks", linked("List", `/tasks?list=${id}`))).toMatchObject({
    kind: "screen",
    href: { pathname: "/task-browser", params: { listId: id } },
  });
  expect(searchDestination("mail", linked("Mailbox", `/mail?mailbox=${id}`))).toEqual({
    kind: "screen",
    href: "/mail/mailboxes",
    open: "navigate",
  });
  expect(
    searchDestination("mail", linked("Rule", `/settings?section=mail&reviewRule=${id}`)),
  ).toEqual({
    kind: "screen",
    href: { pathname: "/settings/mail/rule", params: { id } },
    open: "push",
  });
  // Settings links name the page that holds the record, so the record's own screen wins.
  expect(searchDestination("calendar", linked("Calendar", "/settings?section=calendar"))).toEqual({
    kind: "screen",
    href: { pathname: "/settings/calendar/source", params: { id } },
    open: "push",
  });
  expect(searchDestination("finances", linked("Account", "/finances/accounts"))).toEqual({
    kind: "screen",
    href: { pathname: "/finance-account", params: { id } },
    open: "push",
  });
  // A malformed record id is not opened through the contract.
  expect(searchDestination("tasks", linked("Task", "/tasks?task=nope"))).toEqual({
    kind: "screen",
    href: { pathname: "/task-editor", params: { id, kind: "task" } },
    open: "push",
  });
});
it("picks a registry icon per kind and trims empty preview parts", () => {
  expect(searchResultIcon("tasks", "Reminder")).toBe("clock");
  expect(searchResultIcon("finances", "Something new")).toBe("finances");
  expect(searchResultPreview({ preview: "Task ·  ·  · Due Nov 20, 2026" }, "UTC")).toBe(
    "Task · Due Nov 20, 2026",
  );
  expect(searchResultPreview({ preview: " · " }, "UTC")).toBe("");
});

it("says a result in a line, with a payment's amount apart", () => {
  const line = (kind: string, preview: string, state: string | null = null) =>
    searchResultLine({ ...result(kind, state), preview }, "UTC");
  const year = new Date().getFullYear();
  expect(line("Task", `Task · ${year}-03-04 · Errands`, "Completed")).toEqual({
    detail: "Completed · March 4 · Errands",
  });
  expect(line("Event", "2019-03-04")).toEqual({ detail: "March 4, 2019" });
  expect(line("Transaction", "USD -42.50 · 2019-03-04")).toEqual({
    detail: "March 4, 2019",
    amount: "−$42.50",
  });
  expect(line("Transaction", "USD 1200.00")).toEqual({ detail: "", amount: "$1,200" });
});

it("ranks the whole title over its start, a word's start and anything else", () => {
  const titles = ["Dinner", "Dinner with Dana", "Book the dinner", "Afterdinner"];
  expect(titles.map((title) => searchTitleRank(title, " dinner "))).toEqual([3, 2, 1, 0]);
});

it("says when an event starts on the phone's clock, and never moves an all-day one", () => {
  const now = new Date("2026-12-24T18:00:00Z");
  const time = (startsAt: string, zone = "America/Chicago") => searchEventTime(startsAt, zone, now);
  expect(time("2026-12-24T23:00:00Z")).toBe("Today at 5:00 PM");
  expect(time("2026-12-24T23:00:00Z", "America/New_York")).toBe("Today at 6:00 PM");
  expect(time("2026-12-25T15:00:00Z")).toBe("Tomorrow at 9:00 AM");
  // Already the 26th in UTC.
  expect(time("2026-12-26T01:00:00Z")).toBe("Tomorrow at 7:00 PM");
  expect(time("2026-12-28T15:00:00Z")).toBe("Dec 28 at 9:00 AM");
  expect(time("2027-01-04T15:00:00Z")).toBe("Jan 4, 2027 at 9:00 AM");
  for (const zone of ["America/Los_Angeles", "Asia/Tokyo"])
    expect(time("2026-12-28", zone)).toBe("Dec 28");
  const event = { ...result("Event"), preview: "Dec 28, 2040 18:00 · Home · Main St" };
  expect(searchResultLine({ ...event, startsAt: "2040-12-28T23:00:00Z" }, "UTC").detail).toBe(
    "Dec 28, 2040 at 11:00 PM · Home · Main St",
  );
});
