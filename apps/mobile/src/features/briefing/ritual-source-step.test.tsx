// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { RitualSourceStepRow } from "./ritual-source-step";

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
const h = vi.hoisted(() => ({
  open: vi.fn(),
  waiting: 1,
  api: { getTodayGlance: vi.fn(), getFinanceGlance: vi.fn() },
}));
vi.mock("../decisions/inbox-stack", () => ({
  InboxStack: ({
    workspaces,
    heading,
    onWaiting,
  }: {
    workspaces: string[];
    heading?: string;
    onWaiting?: (count: number) => void;
  }) => {
    useEffect(() => onWaiting?.(h.waiting), [onWaiting]);
    return <p>{[heading, "stack", ...workspaces].filter(Boolean).join(" ")}</p>;
  },
}));
vi.mock("./live-data", () => ({
  glanceKey: (owner: string) => ["today", owner, "glance"],
  openGlancePath: h.open,
}));
vi.mock("../auth/context", () => ({
  useAuth: () => ({ state: { user: { id: "owner" } }, session: { api: () => h.api } }),
}));

type Props = Parameters<typeof RitualSourceStepRow>[0];
const step = (patch: Partial<Props["step"]>) =>
  ({
    id: "s1",
    label: "Today",
    kind: "checkbox",
    source: "today.needs_you",
    ...patch,
  }) as Props["step"];
const glance = (needsYou: unknown[]) => ({
  verdict: { kind: "needs_you", count: needsYou.length },
  needsYou,
  nextEvent: null,
  checklist: [],
  money: null,
  timeZone: "UTC",
});
function show(props: Partial<Props> & { step: Props["step"] }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <RitualSourceStepRow done={false} onDone={vi.fn()} onOpen={vi.fn()} {...props} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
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
  const onOpen = vi.fn();
  show({ step: step({ optional: true, label: "Needs you" }), onOpen });
  expect(screen.getByText("Needs you (optional)")).toBeVisible();
  const rent = await screen.findByRole("link", { name: "Pay rent, Due today" });
  expect(rent.querySelector('[data-icon="chevron"]')).not.toBeNull();
  const call = screen.getByRole("link", { name: "Call landlord" });
  expect(call).toBeDisabled();
  expect(call.querySelector('[data-icon="chevron"]')).toBeNull();
  fireEvent.click(rent);
  expect(onOpen).toHaveBeenCalledOnce();
  expect(h.open).toHaveBeenCalledWith("/tasks?task=a");
  expect(h.api.getFinanceGlance).not.toHaveBeenCalled();
});

it("says when a source has nothing, and finishes a decide step once", async () => {
  h.api.getFinanceGlance.mockResolvedValue({ openQuestions: 0 });
  const onDone = vi.fn();
  const view = show({
    step: step({ source: "finances.open_questions", type: "decide", label: "Money" }),
    onDone,
  });
  expect(await screen.findByText("Nothing to decide in Finances")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Done deciding" }));
  expect(onDone).toHaveBeenCalledOnce();
  view.unmount();
  show({
    step: step({ source: "finances.open_questions", type: "decide", label: "Money" }),
    done: true,
  });
  expect(await screen.findByRole("button", { name: "Decided" })).toBeDisabled();
});

it("says when its source could not be read", async () => {
  h.api.getTodayGlance.mockRejectedValue(new Error("offline"));
  show({ step: step({}) });
  expect(await screen.findByText("Couldn’t load this right now.")).toBeVisible();
  expect(screen.queryByRole("button")).toBeNull();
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
