// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { RowAction } from "../../components/row-action-button";
import { ManagerConversation } from "./conversation";
import { resetManagerDraft } from "./conversation-draft";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
const h = vi.hoisted(() => ({ push: vi.fn(), history: vi.fn(), weekly: vi.fn(), week: "" }));
vi.mock("react-native", async () => {
  const native = await import("../../../test/native");
  return {
    ...native,
    Platform: { ...native.Platform, OS: "ios" },
    AppState: { currentState: "active", addEventListener: () => ({ remove: () => {} }) },
  };
});
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock("../../components/keyboard-avoiding-page", () => ({
  KeyboardAvoidingPage: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("../../components/workspace-chrome", () => ({
  WorkspaceChrome: ({
    detail,
    children,
  }: PropsWithChildren<{ detail: { title: string; menu: RowAction[] } }>) => (
    <>
      <header>
        <h1>{detail.title}</h1>
        {detail.menu.map(({ id, label, disabled, onPress }) => (
          <button type="button" key={id} disabled={!!disabled} onClick={onPress}>
            {label}
          </button>
        ))}
      </header>
      {children}
    </>
  ),
}));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../../components/dashboard-ui", () => ({ Collapsible: () => null }));
vi.mock("./week-reply", () => ({
  useWeekPlan: () => ({}),
  weekReplyId: () => h.week,
  WeekReply: ({ onReply }: { onReply?: (text: string) => void }) => (
    <button type="button" onClick={() => onReply?.("Remind me tomorrow")}>
      Week drawing
    </button>
  ),
}));
vi.mock("react-native-reanimated", () => ({ useReducedMotion: () => true }));
vi.mock("expo-crypto", () => ({ randomUUID: () => "request-id" }));
vi.mock("expo-router", async () => {
  const { useEffect } = await import("react");
  return {
    router: { push: h.push },
    useFocusEffect: (callback: () => () => void) => useEffect(callback, [callback]),
  };
});
vi.mock("sonner-native", () => ({
  toast: Object.assign(vi.fn(), { error: vi.fn(), dismiss: vi.fn(), loading: vi.fn() }),
}));
vi.mock("../auth/context", () => {
  const session = {
    epoch: () => 1,
    api: () => ({ getManagerConversation: h.history, getWeeklyReview: h.weekly }),
  };
  return {
    useOptionalAuth: () => null,
    useAuth: () => ({
      state: { user: { id: "owner", planningTimezone: "America/New_York" } },
      session,
    }),
  };
});
vi.mock("../decisions/finance-decisions", () => ({ FinanceDecisions: () => null }));

const message = (id: string, direction: string, text: string, occurredAt: string) => ({
  id,
  direction,
  text,
  occurredAt,
});
beforeEach(() => {
  h.push.mockClear();
  h.week = "";
  h.weekly.mockResolvedValue({ saved: false });
  h.history.mockResolvedValue({
    ready: true,
    thinking: false,
    queued: false,
    before: null,
    messages: [
      message("a", "outbound", "Your week has room.", "2026-03-02T12:02:00Z"),
      message("b", "inbound", "Thanks", "2026-03-02T12:03:00Z"),
    ],
  });
  resetManagerDraft();
});
afterEach(cleanup);
const mount = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}
    >
      <ManagerConversation />
    </QueryClientProvider>,
  );

it("opens on the conversation, with its other abilities in the header menu", async () => {
  mount();
  expect(screen.getByRole("heading", { name: "nohmi" })).toBeVisible();
  expect(await screen.findByText("Your week has room.")).toBeVisible();
  expect(screen.getByRole("textbox", { name: "Message nohmi" })).toBeVisible();
  // One time, under the agent's last message before the answer.
  expect(screen.getAllByText(/7:02\sAM/)).toHaveLength(1);
  expect(screen.queryByText(/7:03\sAM/)).toBeNull();
  expect(screen.queryByText("Week drawing")).toBeNull();
  // Only the menu's own entry until it is asked for.
  fireEvent.click(screen.getByRole("button", { name: "Sunday follow-ups" }));
  expect(screen.getByRole("button", { name: "Hide Sunday follow-ups" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Sunday follow-ups", expanded: true })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Agent settings" }));
  expect(h.push).toHaveBeenCalledWith("/settings/agents");
});

it("draws the week under the message it belongs to, and a quick reply becomes the draft", async () => {
  h.week = "a";
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "Week drawing" }));
  expect(screen.getByRole("textbox", { name: "Message nohmi" })).toHaveValue("Remind me tomorrow");
});
