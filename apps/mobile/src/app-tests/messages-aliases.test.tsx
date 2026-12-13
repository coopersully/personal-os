// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import AgentChatBookmark from "../app/agent-chat.web";
import CalendarMessages from "../app/calendar/messages";
import FinancesMessages from "../app/finances/messages";
import MailMessages from "../app/mail/messages";
import TasksMessages from "../app/tasks/messages";
import { legacyMessagesHref } from "../features/manager/legacy-messages";
import { dispatch, owns } from "../navigation/dispatch";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({ params: {} as Record<string, string | string[]> }));
const tasksUpkeep = vi.hoisted(() => ({ installed: true, isPending: false }));
vi.mock("../features/tasks/upkeep", () => ({
  useTasksUpkeep: () => tasksUpkeep,
}));
vi.mock("expo-router", () => ({
  useLocalSearchParams: () => h.params,
  Redirect: ({ href }: { href: unknown }) => <output>{JSON.stringify(href)}</output>,
}));
afterEach(() => {
  cleanup();
  h.params = {};
});

const redirected = () => JSON.parse(screen.getByRole("status").textContent ?? "null");

it.each([
  [CalendarMessages, "calendar"],
  [MailMessages, "mail"],
  [TasksMessages, "tasks"],
  [FinancesMessages, "finances"],
] as const)("replaces a legacy workspace messages bookmark with the canonical conversation (%#)", (Route, workspace) => {
  // The path's workspace overwrites a written `workspace`; other keys are kept, as on the web.
  h.params = { workspace: "calendar", preview: "agent" };
  render(<Route />);
  expect(redirected()).toEqual({
    pathname: "/messages",
    params: { preview: "agent", workspace },
  });
});

it("opens Tasks instead of a Tasks chat until a Tasks agent is registered", () => {
  tasksUpkeep.installed = false;
  tasksUpkeep.isPending = true;
  const view = render(<TasksMessages />);
  expect(view.container).toBeEmptyDOMElement();
  tasksUpkeep.isPending = false;
  view.rerender(<TasksMessages />);
  expect(redirected()).toBe("/tasks");
  tasksUpkeep.installed = true;
});

it("replaces the browser /agent-chat bookmark with /messages, keeping its query", () => {
  h.params = { workspace: "mail" };
  render(<AgentChatBookmark />);
  expect(redirected()).toEqual({ pathname: "/messages", params: { workspace: "mail" } });
  cleanup();
  h.params = {};
  render(<AgentChatBookmark />);
  expect(redirected()).toEqual({ pathname: "/messages", params: {} });
});

it("keeps repeated keys and drops undefined ones", () => {
  expect(legacyMessagesHref({ tag: ["a", "b"], gone: undefined }, "tasks")).toEqual({
    pathname: "/messages",
    params: { tag: ["a", "b"], workspace: "tasks" },
  });
});

it("serves every legacy conversation bookmark from the Expo host, matching the shared contract", () => {
  for (const workspace of ["calendar", "mail", "tasks", "finances"]) {
    expect(owns(`/${workspace}/messages`, "?preview=agent")).toBe(true);
    expect(dispatch(`/${workspace}/messages`)).toEqual({
      owner: "expo",
      href: `/messages?workspace=${workspace}`,
      replace: true,
    });
  }
  expect(dispatch("/agent-chat?workspace=mail")).toEqual({
    owner: "expo",
    href: "/messages?workspace=mail",
    replace: true,
  });
});
