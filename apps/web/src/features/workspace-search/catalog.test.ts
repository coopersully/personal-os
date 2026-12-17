import { afterEach, expect, it, vi } from "vitest";
import { workspaceCatalog } from "./catalog";

const platform = vi.hoisted(() => ({ desktop: false }));
const glass = vi.hoisted(() => ({ enabled: false }));
vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => platform.desktop }));
vi.mock("@/features/desktop/glass", () => ({ hasGlass: () => glass.enabled }));
afterEach(() => {
  platform.desktop = false;
  glass.enabled = false;
});
it("limits desktop notification settings to native workspace search", () => {
  expect(workspaceCatalog("calendar", "Upcoming events")).not.toEqual(
    expect.arrayContaining([expect.objectContaining({ title: "Upcoming events" })]),
  );
  expect(workspaceCatalog("calendar", "Time zone")).toEqual(
    expect.arrayContaining([expect.objectContaining({ title: "Time zone" })]),
  );
  platform.desktop = true;
  expect(workspaceCatalog("calendar", "Upcoming events")).toEqual(
    expect.arrayContaining([expect.objectContaining({ title: "Upcoming events" })]),
  );
});

it("folds Inbox and Reminders into All tasks in the Mac app", () => {
  const web = workspaceCatalog("tasks", "").map((option) => option.href);
  expect(web).toEqual(expect.arrayContaining(["/tasks", "/reminders"]));
  glass.enabled = true;
  const mac = workspaceCatalog("tasks", "reminders");
  expect(mac.map((option) => option.href)).not.toContain("/reminders");
  expect(mac).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ title: "All tasks", href: "/tasks?view=all" }),
    ]),
  );
  expect(workspaceCatalog("tasks", "").map((option) => option.href)).not.toContain("/tasks");
});
