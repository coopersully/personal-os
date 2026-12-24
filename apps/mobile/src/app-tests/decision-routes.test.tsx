// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, expect, it, vi } from "vitest";
import Specialist from "../app/(workspaces)/finances/chat";
import LegacyManage from "../app/(workspaces)/finances/manage";
import LegacyMoney from "../app/(workspaces)/finances/money";
import LegacyPlanning from "../app/(workspaces)/finances/planning";
import Chat from "../app/agent-chat";
import Calendar from "../app/calendar/decisions";
import Finance from "../app/finances/decisions";
import Mail from "../app/mail/decisions";
import Messages from "../app/messages";
import Reviews from "../app/reviews";
import Tasks from "../app/tasks/decisions";
import Today from "../app/today";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const upkeep = vi.hoisted(() => ({ schedules: [{ state: "active" }] }));
vi.mock("../features/mail/data", () => ({
  useMailUpkeep: () => ({ data: upkeep, isPending: false }),
}));
const params = vi.hoisted(() => ({ current: {} as Record<string, string | string[]> }));
vi.mock("../features/mail/decided-senders", () => ({ DecidedSenders: () => <p>You decided</p> }));
vi.mock("react-native", () => import("../../test/native"));
vi.mock("expo-router", () => ({
  useLocalSearchParams: () => params.current,
  Redirect: ({ href }: { href: string }) => <a href={href}>Continue</a>,
}));
vi.mock("../components/screen", () => ({
  Screen: ({ children }: PropsWithChildren) => <main>{children}</main>,
}));
vi.mock("../features/decisions/finance-decisions", () => ({
  WorkspaceDecisions: ({
    workspace,
    preferredMailThread,
    requestedMailReply,
    requestedMailRule,
  }: {
    workspace?: string;
    preferredMailThread?: string;
    requestedMailReply?: { thread: string; revision?: string };
    requestedMailRule?: string;
  }) => (
    <p>
      {workspace ?? "all"} stack
      {requestedMailReply
        ? ` exact ${requestedMailReply.thread}@${requestedMailReply.revision ?? "latest"}`
        : ""}
      {preferredMailThread ? ` thread ${preferredMailThread}` : ""}
      {requestedMailRule ? ` rule ${requestedMailRule}` : ""}
    </p>
  ),
}));
vi.mock("../features/decisions/item-review", () => ({
  ItemReview: ({
    workspace,
    item,
    returnTo,
  }: {
    workspace: string;
    item: string;
    returnTo?: string;
  }) => (
    <p>
      review {workspace} {item} {returnTo ?? "none"}
    </p>
  ),
  MailQuestionsReview: () => <p>mail questions</p>,
}));
vi.mock("../features/decisions/finance-stack", () => ({
  FinanceDecisionStack: () => <p>finance stack</p>,
}));
vi.mock("../features/briefing/sky-context", () => ({
  TodaySkyProvider: ({ enabled, children }: PropsWithChildren<{ enabled: boolean }>) => (
    <section aria-label={enabled ? "Local sky" : "Sky disabled"}>{children}</section>
  ),
}));
vi.mock("../features/briefing/today", () => ({ default: () => <h1>Daily brief</h1> }));
vi.mock("../features/manager/conversation", () => ({
  ManagerConversation: () => <h1>Manager conversation</h1>,
}));
const pictures = vi.hoisted(() => ({ on: false }));
vi.mock("../components/picture-screen", () => ({
  get hasPictures() {
    return pictures.on;
  },
}));
vi.mock("../features/finances/assistant", () => ({
  FinanceAssistantScreen: ({ message }: { message?: string }) => (
    <h1>Ask Finances {message ?? "latest"}</h1>
  ),
}));
vi.mock("../features/finances/ui", () => ({
  FinanceScreen: ({ title, children }: PropsWithChildren<{ title: string }>) => (
    <main aria-label={title}>{children}</main>
  ),
}));
vi.mock("../features/finances/conversation", () => ({
  Conversation: () => <h1>Specialist conversation</h1>,
}));
afterEach(() => {
  cleanup();
  pictures.on = false;
  params.current = {};
});
it.each([
  [Calendar, "calendar stack"],
  [Mail, "mail stack"],
  [Tasks, "tasks stack"],
  [Finance, "finance stack"],
  [Reviews, "all stack"],
] as const)("opens workspace-specific reviews and the cross-workspace stack", (Route, scope) => {
  render(<Route />);
  expect(screen.getByText(scope)).toBeVisible();
});
it("keeps both manager bookmarks distinct from the Finance specialist and shows the Today sky on a cold link", () => {
  const view = render(<Chat />);
  expect(screen.getByRole("heading", { name: "Manager conversation" })).toBeVisible();
  view.rerender(<Messages />);
  expect(screen.getByRole("heading", { name: "Manager conversation" })).toBeVisible();
  view.rerender(<Specialist />);
  expect(screen.getByRole("main", { name: "Finance chat" })).toHaveTextContent(
    "Specialist conversation",
  );
  view.rerender(<Today />);
  expect(screen.getByRole("region", { name: "Local sky" })).toHaveTextContent("Daily brief");
});
it("opens a finance chat link on iPhone as the Ask Finances page, at its message", () => {
  pictures.on = true;
  const view = render(<Specialist />);
  expect(screen.getByRole("heading", { name: "Ask Finances latest" })).toBeVisible();
  params.current = { message: "message-1" };
  view.rerender(<Specialist />);
  expect(screen.getByRole("heading", { name: "Ask Finances message-1" })).toBeVisible();
  expect(screen.queryByRole("main", { name: "Finance chat" })).toBeNull();
});
it.each([
  [LegacyManage, "/finances/assistant?view=For+you"],
  [LegacyMoney, "/finances/spending"],
  [LegacyPlanning, "/finances/plan"],
] as const)("preserves the destination for legacy finance links", (Route, path) => {
  render(<Route />);
  expect(screen.getByRole("link", { name: "Continue" })).toHaveAttribute("href", path);
});

it("returns an unconfigured Mail decision link to the inbox", () => {
  upkeep.schedules = [];
  try {
    render(<Mail />);
    expect(screen.getByRole("link", { name: "Continue" })).toHaveAttribute("href", "/mail");
  } finally {
    upkeep.schedules = [{ state: "active" }];
  }
});

it.each([
  [Calendar, "calendar", "calendar stack"],
  [Tasks, "tasks", "tasks stack"],
] as const)("focuses one review item above the workspace decisions", (Route, workspace, scope) => {
  params.current = { review: "attention:abc", return: `/${workspace}?view=day` };
  render(<Route />);
  expect(
    screen.getByText(`review ${workspace} attention:abc /${workspace}?view=day`),
  ).toBeVisible();
  expect(screen.getByText(scope)).toBeVisible();
});

it("opens Mail reviews and questions without the Mail agent and focuses a rule in the deck", () => {
  upkeep.schedules = [];
  try {
    params.current = { review: "mail-question:abc" };
    const view = render(<Mail />);
    expect(screen.getByText("review mail mail-question:abc none")).toBeVisible();
    expect(screen.getByText("mail stack")).toBeVisible();
    expect(screen.queryByRole("link", { name: "Continue" })).toBeNull();
    params.current = { review: "mail-rule:rule-1" };
    view.rerender(<Mail />);
    expect(screen.getByText("mail stack rule rule-1")).toBeVisible();
    params.current = { view: "questions" };
    view.rerender(<Mail />);
    expect(screen.getByText("mail questions")).toBeVisible();
    expect(screen.queryByText(/^review mail/)).toBeNull();
  } finally {
    upkeep.schedules = [{ state: "active" }];
  }
});

it.each([
  [Calendar, "calendar stack"],
  [Tasks, "tasks stack"],
] as const)("treats repeated or empty review parameters as absent", (Route, scope) => {
  params.current = { review: ["attention:a", "attention:b"], return: "" };
  const view = render(<Route />);
  expect(screen.queryByText(/^review/)).toBeNull();
  expect(screen.getByText(scope)).toBeVisible();
  params.current = { review: "attention:a", return: ["/tasks", "/tasks?view=all"] };
  view.rerender(<Route />);
  expect(screen.getByText(/^review \w+ attention:a none$/)).toBeVisible();
});

it("keeps repeated non-target Mail parameters out of review", () => {
  params.current = {
    review: ["mail-rule:a", "mail-rule:b"],
    view: ["questions", "questions"],
  };
  render(<Mail />);
  expect(screen.getByText("mail stack")).toBeVisible();
  expect(screen.queryByText("mail questions")).toBeNull();
  expect(screen.queryByText(/^review/)).toBeNull();
});

const thread = "00000000-0000-4000-8000-00000000000a";
it("targets a specific Mail thread with or without a revision", () => {
  params.current = { thread };
  const view = render(<Mail />);
  expect(screen.getByText(`mail stack exact ${thread}@latest`)).toBeVisible();
  params.current = { thread, revision: "4" };
  view.rerender(<Mail />);
  expect(screen.getByText(`mail stack exact ${thread}@4`)).toBeVisible();
});

it.each<Record<string, string | string[]>>([
  { thread: "" },
  { thread: "malformed" },
  { thread: [thread, thread] },
  { revision: "4" },
  { thread, revision: ["1", "2"] },
  { thread, revision: "0" },
  { thread, revision: "01" },
  { thread, review: "mail-rule:x" },
])("refuses an ambiguous Mail reply route %j", (value) => {
  params.current = value;
  render(<Mail />);
  expect(screen.getByText("This reply is no longer available.")).toBeVisible();
  expect(screen.queryByText(/mail stack/)).toBeNull();
});
