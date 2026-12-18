// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { desktopPageTitle } from "./desktop-title";

afterEach(() => vi.unstubAllGlobals());

it("keeps browser labels when breadcrumbs supply the context", () => {
  expect(desktopPageTitle("mail", "Inbox")).toBe("Inbox");
});

it("distinguishes built-in desktop destinations without relying on breadcrumbs", () => {
  vi.stubGlobal("isTauri", true);
  for (const label of ["Inbox", "View", "Needs review", "Messages"]) {
    const titles = ["tasks", "mail", "finances", "calendar"].map((owner) =>
      desktopPageTitle(owner, label),
    );
    expect(new Set(titles).size).toBe(titles.length);
    expect(titles).not.toContain(label);
  }
  expect(desktopPageTitle("tasks", "Inbox")).toBe("To Do List");
  expect(desktopPageTitle("mail", "Inbox")).toBe("Conversations");
  expect(desktopPageTitle("finances", "Overview")).toBe("My Finances");
  expect(desktopPageTitle("settings", "Mail")).toBe("Mail Settings");
  expect(desktopPageTitle("finances", "Transactions")).toBe("Transactions");
});
