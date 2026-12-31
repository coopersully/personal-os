import { expect, it } from "vitest";
import { shellPageTitle } from "./page-title";

it("names shared pages plainly in a browser and qualifies them in the Mac app", () => {
  expect(shellPageTitle("/tasks", false)).toBe("To-do");
  expect(shellPageTitle("/tasks", true)).toBe("To Do List");
  expect(shellPageTitle("/mail", true)).toBe("Conversations");
  expect(shellPageTitle("/finances", true)).toBe("My Finances");
  expect(shellPageTitle("/finances/assistant", false)).toBe("Assistant");
  expect(shellPageTitle("/finances/assistant", true)).toBe("Finances Chat");
  expect(shellPageTitle("/mail/messages", true)).toBe("Mail Messages");
  expect(shellPageTitle("/mail/messages", false)).toBe("Messages");
  expect(shellPageTitle("/calendar/decisions", true)).toBe("Calendar Decisions");
  expect(shellPageTitle("/calendar/decisions", false)).toBe("Decisions");
});

it("names the detailed Finance pages the web host draws", () => {
  expect(shellPageTitle("/finances/cashflow", false)).toBe("Cash flow");
  expect(shellPageTitle("/finances/setup", false)).toBe("Financial profile");
  expect(shellPageTitle("/finances/automations", true)).toBe("Finances Automations");
});

it("titles workspaces without pages and leaves editors and detail screens untitled", () => {
  expect(shellPageTitle("/", false)).toBe("Today");
  expect(shellPageTitle("/today", true)).toBe("Today");
  expect(shellPageTitle("/calendar", false)).toBe("Calendar");
  expect(shellPageTitle("/settings/account", true)).toBe("Settings");
  expect(shellPageTitle("/messages", false)).toBe("Messages");
  expect(shellPageTitle("/tasks/unknown", true)).toBeNull();
  expect(shellPageTitle("/calendar/week", false)).toBeNull();
  expect(shellPageTitle("/task-editor", true)).toBeNull();
  expect(shellPageTitle("/constructor", false)).toBeNull();
});

it.each([
  ["/reviews", "Decisions"],
  ["/calendar/agent", "Calendar agent"],
  ["/tasks/agent", "Tasks agent"],
  ["/mail/managed", "Mail"],
])("names %s, which draws no title of its own", (path, title) => {
  expect(shellPageTitle(path, false)).toBe(title);
  expect(shellPageTitle(path, true)).toBe(title);
});

it("names the Mail view that is open instead of always saying Inbox", () => {
  expect(shellPageTitle("/mail", false, new URLSearchParams("view=starred"))).toBe("Starred");
  expect(shellPageTitle("/mail", false, new URLSearchParams("view=drafts"))).toBe("Drafts");
  expect(shellPageTitle("/mail", false, new URLSearchParams("view=unknown"))).toBe("Inbox");
  expect(shellPageTitle("/mail", false, new URLSearchParams("unread=1"))).toBe("Unread");
  expect(shellPageTitle("/mail", false, new URLSearchParams("unread=1&view=sent"))).toBe("Sent");
  expect(shellPageTitle("/mail", false)).toBe("Inbox");
});

it("names Mail's first page, which other workspaces have too", () => {
  expect(shellPageTitle("/mail/overview", false)).toBe("Overview");
  expect(shellPageTitle("/mail/overview", true)).toBe("Mail Overview");
});
