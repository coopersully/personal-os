// @vitest-environment jsdom
/** The iPhone's own Settings pages, opened in a browser, lead to the browser's page for it. */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import Account from "../app/settings/account.web";
import ActivityLog from "../app/settings/activity-log.web";
import Connected from "../app/settings/agents/connected";
import Guide from "../app/settings/agents/guide";
import Briefing from "../app/settings/briefing.web";
import CalendarPreferences from "../app/settings/calendar/preferences.web";
import YourDay from "../app/settings/calendar/your-day.web";
import Look from "../app/settings/look.web";
import TextingSetup from "../app/settings/texting-setup.web";
import WorkspaceIcons from "../app/settings/workspace-icons.web";
import { expoSettingsTarget, settingsScreenPaths } from "../features/settings/web-route";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("expo-router", () => ({
  Redirect: ({ href }: { href: string }) => <a href={href}>redirect</a>,
}));
afterEach(cleanup);

it.each([
  ["account", Account, "/settings?page=profile"],
  ["look", Look, "/settings?page=profile"],
  ["workspace-icons", WorkspaceIcons, "/settings?page=profile"],
  ["briefing", Briefing, "/settings?page=rituals"],
  ["activity-log", ActivityLog, "/settings?page=activity"],
  ["texting-setup", TextingSetup, "/settings?page=texting"],
  ["agents/guide", Guide, "/settings/agents/setup"],
  ["calendar/preferences", CalendarPreferences, "/settings?page=calendar"],
  ["calendar/your-day", YourDay, "/settings?page=profile"],
])("sends %s to a page the browser has", (_name, Page, href) => {
  render(<Page />);
  expect(screen.getByRole("link")).toHaveAttribute("href", href);
  const [path = "", query] = href.split("?");
  expect(query ? !!expoSettingsTarget(query) : settingsScreenPaths.has(path)).toBe(true);
});

it("sends the old list of connected agents to Agents", () => {
  render(<Connected />);
  expect(screen.getByRole("link")).toHaveAttribute("href", "/settings/agents");
});
