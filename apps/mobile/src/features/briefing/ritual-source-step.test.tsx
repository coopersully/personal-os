// @vitest-environment jsdom

import type { RitualStep, RitualTemplate } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useEffect, useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ritualPalette } from "./ritual-palette";
import { RitualScreen } from "./ritual-screen";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
vi.mock("react-native", () => import("../../../test/native"));
vi.mock("../../components/icons", () => ({
  Icon: ({ name }: { name: string }) => <span data-icon={name} />,
}));
vi.mock("react-native-svg", () => import("../../../test/svg"));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock("expo-haptics", () => ({
  impactAsync: vi.fn(async () => {}),
  notificationAsync: vi.fn(async () => {}),
  ImpactFeedbackStyle: { Light: "light" },
  NotificationFeedbackType: { Success: "success" },
}));
vi.mock("../../components/glass-surface", async () => ({
  GlassSurface: (await import("../../../test/native")).View,
}));
vi.mock("../../components/keyboard-avoiding-page", async () => ({
  KeyboardAvoidingPage: (await import("../../../test/native")).View,
}));
const h = vi.hoisted(() => ({
  open: vi.fn(),
  waiting: 1,
  api: { getTodayGlance: vi.fn(), getFinanceGlance: vi.fn() },
}));
vi.mock("../decisions/inbox-stack", () => ({
  InboxStack: ({
    workspaces,
    onWaiting,
  }: {
    workspaces: string[];
    onWaiting?: (count: number) => void;
  }) => {
    useEffect(() => onWaiting?.(h.waiting), [onWaiting]);
    return <p>{["stack", ...workspaces].join(" ")}</p>;
  },
}));
vi.mock("./live-data", () => ({
  glanceKey: (owner: string) => ["today", owner, "glance"],
  openGlancePath: h.open,
}));
vi.mock("../auth/context", () => ({
  useAuth: () => ({ state: { user: { id: "owner" } }, session: { api: () => h.api } }),
}));

const step = (patch: Partial<RitualStep>): RitualStep => ({
  id: "s1",
  label: "Today",
  kind: "checkbox",
  type: "show",
  source: "today.needs_you",
  ...patch,
});
const glance = (needsYou: unknown[]) => ({
  verdict: { kind: "needs_you", count: needsYou.length },
  needsYou,
  nextEvent: null,
  checklist: [],
  money: null,
  timeZone: "UTC",
});
const on = { answer: vi.fn(), seen: vi.fn(), close: vi.fn() };
const none = () => {};
function Opened({ current, template }: { current: RitualStep; template: RitualTemplate }) {
  const [visited, setVisited] = useState(false);
  return (
    <RitualScreen
      name="Morning"
      template={template}
      progress={{ steps: [{ step: current, done: false }], doneCount: 0, current, upcoming: [] }}
      current={current}
      value={undefined}
      palette={ritualPalette(template === "evening" ? "evening" : "morning")}
      after={null}
      choices={null}
      busy={false}
      visited={visited}
      onVisit={() => setVisited(true)}
      onAnswer={on.answer}
      onSeen={on.seen}
      onReopen={none}
      onLater={none}
      onSkip={none}
      onClose={on.close}
    />
  );
}
function show({ step, template = "morning" }: { step: RitualStep; template?: RitualTemplate }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <Opened current={step} template={template} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  h.open.mockReset();
  h.api.getTodayGlance.mockReset();
  h.api.getFinanceGlance.mockReset();
});
afterEach(cleanup);

it("lists what needs you, opening only rows that have a record", async () => {
  h.api.getTodayGlance.mockResolvedValue(
    glance([
      { id: "a", title: "Pay rent", context: "Due today", path: "/tasks?task=a" },
      { id: "b", title: "Call landlord", context: null, path: null },
    ]),
  );
  const reading = step({ optional: true, label: "Needs you" });
  show({ step: reading });
  expect(screen.getByRole("heading", { name: "Needs you" })).toBeVisible();
  expect(screen.getByText("Optional")).toBeVisible();
  const rent = await screen.findByRole("link", { name: "Pay rent, Due today" });
  expect(rent.querySelector('[data-icon="chevron"]')).not.toBeNull();
  const call = screen.getByRole("link", { name: "Call landlord" });
  expect(call).toBeDisabled();
  expect(call.querySelector('[data-icon="chevron"]')).toBeNull();
  fireEvent.click(rent);
  // The full screen steps aside before the record opens.
  expect(on.close).toHaveBeenCalledOnce();
  expect(h.open).toHaveBeenCalledWith("/tasks?task=a");
  expect(h.api.getFinanceGlance).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  expect(on.seen).toHaveBeenCalledWith(reading);
});

it("opens the one thing to do first, then takes Done", async () => {
  h.api.getTodayGlance.mockResolvedValue(
    glance([{ id: "m", title: "Dana", context: "Asked for the deck", path: "/mail?thread=m" }]),
  );
  const decide = step({ type: "decide", label: "Clear the deck" });
  show({ step: decide });
  fireEvent.click(await screen.findByRole("button", { name: "Reply" }));
  expect(h.open).toHaveBeenCalledWith("/mail?thread=m");
  expect(on.answer).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByRole("button", { name: "Done" }));
  expect(on.answer).toHaveBeenCalledWith(decide, true);
  cleanup();
  h.api.getTodayGlance.mockResolvedValue(
    glance([{ id: "t", title: "Pay rent", context: null, path: "/tasks?task=t" }]),
  );
  show({ step: decide });
  expect(await screen.findByRole("button", { name: "Open" })).toBeVisible();
});

it("says when a source has nothing, and finishes a decide step once", async () => {
  h.api.getFinanceGlance.mockResolvedValue({ openQuestions: 0 });
  const money = step({ source: "finances.open_questions", type: "decide", label: "Money" });
  show({ step: money });
  expect(await screen.findByText("Nothing to decide in Finances")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  expect(on.answer).toHaveBeenCalledExactlyOnceWith(money, true);
});

it("says when its source could not be read", async () => {
  h.api.getTodayGlance.mockRejectedValue(new Error("offline"));
  show({ step: step({}) });
  expect(await screen.findByText("Couldn’t load this right now.")).toBeVisible();
  expect(screen.getByRole("button", { name: "Next" })).toBeEnabled();
});

it("answers choices on the stack and lists only the other needs, by chart", async () => {
  const decision = { id: "d", title: "Report prep", action: "yes_no", path: "/reviews" };
  h.api.getTodayGlance.mockResolvedValue({
    ...glance([
      decision,
      { id: "a", title: "Pay rent", action: "complete", path: "/tasks?task=a" },
    ]),
    agentConnected: true,
    decisions: [decision],
  });
  const decide = step({ type: "decide", label: "Decide" });
  const view = show({ step: decide, template: "morning" });
  expect(await screen.findByRole("link", { name: "Pay rent" })).toBeVisible();
  expect(screen.queryByText("Report prep")).toBeNull();
  expect(await screen.findByText("stack calendar tasks")).toBeVisible();
  view.unmount();
  const evening = show({ step: decide, template: "evening" });
  expect(await screen.findByText("stack calendar tasks finances")).toBeVisible();
  evening.unmount();
  // With only choices waiting the stack speaks for itself: no "Nothing needs you" beneath it.
  h.api.getTodayGlance.mockResolvedValue({
    ...glance([decision]),
    agentConnected: true,
    decisions: [decision],
  });
  show({ step: decide, template: "morning" });
  await screen.findByText("stack calendar tasks");
  expect(screen.queryByText("Nothing needs you")).toBeNull();
  // A Show step stays a read-only view.
  cleanup();
  show({ step: step({ type: "show" }) });
  expect(await screen.findByRole("link", { name: "Report prep" })).toBeVisible();
  expect(screen.queryByText(/stack/)).toBeNull();
});

it("shows no choices without an agent, and never says clear above a waiting Finance card", async () => {
  const money = step({ source: "finances.open_questions", type: "decide", label: "Money" });
  h.api.getFinanceGlance.mockResolvedValue({ openQuestions: 2 });
  h.api.getTodayGlance.mockResolvedValue({ ...glance([]), agentConnected: false });
  const view = show({ step: money });
  expect(await screen.findByRole("link", { name: /^2 Finance questions/ })).toBeVisible();
  await waitFor(() => expect(h.api.getTodayGlance).toHaveBeenCalled());
  expect(screen.queryByText(/stack/)).toBeNull();
  view.unmount();
  h.api.getTodayGlance.mockResolvedValue({ ...glance([]), agentConnected: true });
  const waiting = show({ step: money });
  expect(await screen.findByText("stack finances")).toBeVisible();
  await waitFor(() => expect(screen.queryByRole("link")).toBeNull());
  waiting.unmount();
  h.waiting = 0;
  show({ step: step({ type: "decide", label: "Decide" }), template: "evening" });
  expect(await screen.findByText("Nothing needs you")).toBeVisible();
  h.waiting = 1;
});
