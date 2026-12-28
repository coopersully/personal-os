// @vitest-environment jsdom
import type { WeekPlan } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useWeekPlan, WeekReply, weekReplyId } from "./week-reply";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
const h = vi.hoisted(() => ({ push: vi.fn(), plan: vi.fn(), events: vi.fn() }));
vi.mock("react-native", () => import("../../../test/native"));
vi.mock("react-native-svg", () => import("../../../test/svg"));
vi.mock("expo-router", () => ({ router: { push: h.push } }));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../auth/context", () => ({
  useAuth: () => ({
    state: { user: { id: "owner" } },
    session: { api: () => ({ getWeekPlan: h.plan, listEvents: h.events }) },
  }),
}));
const plan: WeekPlan = {
  weekOf: "2026-03-02",
  timezone: "America/New_York",
  revision: 1,
  skipped: false,
  automatic: true,
  due: false,
  prepared: { by: "agent", at: "2026-03-01T14:00:00Z" } as WeekPlan["prepared"],
  pickedBy: "agent" as WeekPlan["pickedBy"],
  calendarReady: true,
  cards: [
    {
      id: "00000000-0000-4000-8000-000000000001",
      decisionRevision: "1",
      status: "pending",
      taskId: "00000000-0000-4000-8000-000000000011",
      title: "Renew passport",
      reason: "Due Thursday.",
      startsAt: "2026-03-03T14:00:00Z",
      endsAt: "2026-03-03T15:00:00Z",
    },
  ],
  suggestions: [],
  leftOut: [],
};
const show = (node: React.ReactNode) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      {node}
    </QueryClientProvider>,
  );
beforeEach(() => {
  vi.clearAllMocks();
  h.events.mockResolvedValue([]);
  h.plan.mockResolvedValue(plan);
});
afterEach(cleanup);

it("belongs to the agent's first message after it prepared the plan", () => {
  const messages = [
    { id: "before", direction: "outbound" as const, occurredAt: "2026-03-01T13:00:00Z" },
    { id: "person", direction: "inbound" as const, occurredAt: "2026-03-01T14:01:00Z" },
    { id: "reply", direction: "outbound" as const, occurredAt: "2026-03-01T14:02:00Z" },
    { id: "later", direction: "outbound" as const, occurredAt: "2026-03-01T15:00:00Z" },
  ];
  expect(weekReplyId(messages, plan)).toBe("reply");
  expect(weekReplyId(messages.slice(0, 2), plan)).toBeNull();
  expect(weekReplyId(messages, undefined)).toBeNull();
  expect(weekReplyId(messages, { ...plan, prepared: null })).toBeNull();
  expect(weekReplyId(messages, { ...plan, skipped: true })).toBeNull();
  expect(weekReplyId(messages, { ...plan, cards: [] })).toBeNull();
});

it("draws the week with the two usual answers", async () => {
  const reply = vi.fn();
  show(<WeekReply plan={plan} onReply={reply} />);
  fireEvent.click(await screen.findByRole("button", { name: "Start" }));
  expect(h.push).toHaveBeenCalledWith("/tasks/plan");
  fireEvent.click(screen.getByRole("button", { name: "Remind me tomorrow" }));
  expect(reply).toHaveBeenCalledWith("Remind me tomorrow");
});

it("offers no reply that can't be sent, and no drawing without the calendar", async () => {
  show(<WeekReply plan={plan} onReply={undefined} />);
  expect(await screen.findByRole("button", { name: "Start" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Remind me tomorrow" })).toBeNull();
  cleanup();
  h.events.mockClear();
  const view = show(<WeekReply plan={{ ...plan, calendarReady: false }} onReply={undefined} />);
  expect(view.container.textContent).toBe("");
  expect(h.events).not.toHaveBeenCalled();
});

it("reads the plan only when asked to", async () => {
  function Probe({ enabled }: { enabled: boolean }) {
    return <span>{useWeekPlan(enabled)?.weekOf ?? "none"}</span>;
  }
  show(<Probe enabled={false} />);
  expect(screen.getByText("none")).toBeVisible();
  expect(h.plan).not.toHaveBeenCalled();
  cleanup();
  show(<Probe enabled />);
  await waitFor(() => expect(screen.getByText("2026-03-02")).toBeVisible());
});
