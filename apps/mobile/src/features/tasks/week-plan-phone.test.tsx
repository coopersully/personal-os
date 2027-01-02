// @vitest-environment jsdom
import type { WeekPlan } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren, ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { PictureProps } from "../../components/picture";
import type { RowAction } from "../../components/row-action-button";
import { WeekPlanScreen } from "./week-plan-screen";

vi.mock("../../components/dropdown", () => import("../../../test/dropdown"));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});

const card = {
  id: "00000000-0000-4000-8000-000000000001",
  decisionRevision: "1",
  status: "pending" as const,
  taskId: "00000000-0000-4000-8000-000000000011",
  title: "Renew passport",
  reason: "Due Thursday.",
  startsAt: "2026-03-03T14:00:00Z",
  endsAt: "2026-03-03T15:00:00Z",
};
const base: WeekPlan = {
  weekOf: "2026-03-02",
  timezone: "America/New_York",
  revision: 0,
  skipped: false,
  automatic: true,
  due: false,
  prepared: null,
  pickedBy: "due_and_priority",
  calendarReady: true,
  cards: [],
  suggestions: [],
  leftOut: [],
};
const h = vi.hoisted(() => ({
  toast: Object.assign(vi.fn(), {
    loading: vi.fn(() => "toast"),
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    dismiss: vi.fn(),
  }),
  schedules: [] as unknown[],
  openURL: vi.fn(),
  push: vi.fn(),
  back: vi.fn(),
  draft: { text: "", change: vi.fn() },
  api: {
    getWeekPlan: vi.fn(),
    listEvents: vi.fn(),
    prepareWeekPlan: vi.fn(),
    skipWeekPlan: vi.fn(),
    setWeekPlanAutomatic: vi.fn(),
    updateTask: vi.fn(),
    answerScheduleProposal: vi.fn(),
    getScheduleProposal: vi.fn(),
    undoScheduleProposal: vi.fn(),
  },
}));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  Linking: { openURL: h.openURL },
}));
vi.mock("react-native-svg", () => import("../../../test/svg"));
vi.mock("expo-glass-effect", () => ({}));
vi.mock("expo-router", () => ({
  router: { push: h.push, back: h.back, canGoBack: () => true },
  Stack: { Screen: () => null },
}));
type Detail = { title: string; menu?: RowAction[]; trailing?: unknown; onBack: () => void };
// The page's own header, with its "…" menu laid open.
vi.mock("../../components/workspace-chrome", () => ({
  WorkspaceChrome: ({ detail, children }: { detail: Detail; children: ReactNode }) => (
    <>
      <header>
        {detail.title}
        <button type="button" onClick={detail.onBack}>
          Back
        </button>
        {detail.menu?.map(({ id, label, onPress }) => (
          <button type="button" key={id} onClick={onPress}>
            {label}
          </button>
        ))}
      </header>
      {children}
    </>
  ),
}));

vi.mock("../../components/picture-screen", () => ({
  hasPictures: true,
  PictureScreen: ({ picture, children }: PropsWithChildren<{ picture: PictureProps }>) => (
    <main>
      <h1>{picture.title}</h1>
      <p>{picture.detail}</p>
      {picture.artLabel && <div role="img" aria-label={picture.artLabel} />}
      {typeof picture.art === "function" && picture.art(246)}
      {children}
    </main>
  ),
}));
vi.mock("../manager/conversation-draft", () => ({
  managerDraft: {
    forOwner: () => ({ read: () => ({ text: h.draft.text }), change: h.draft.change }),
  },
}));
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../../components/screen", () => ({
  Screen: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("./data", () => ({ errorMessage: () => "Refresh and try again." }));
vi.mock("../auth/context", () => ({
  useOptionalAuth: () => null,
  useAuth: () => ({
    state: { status: "signedIn", user: { id: "owner" } },
    session: {
      epoch: () => 1,
      api: () => ({
        ...h.api,
        getCoordinatorHostSetup: async () => ({ bootstrap: "", schedules: h.schedules }),
      }),
    },
  }),
}));

function open(...plans: WeekPlan[]) {
  for (const plan of plans.slice(0, -1)) h.api.getWeekPlan.mockResolvedValueOnce(plan);
  h.api.getWeekPlan.mockResolvedValue(plans.at(-1));
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <WeekPlanScreen />
    </QueryClientProvider>,
  );
}
const press = async (name: string | RegExp) =>
  fireEvent.click(await screen.findByRole("button", { name }));

beforeEach(() => {
  h.schedules = [];
  h.draft.text = "";
  h.openURL.mockResolvedValue(true);
  h.api.listEvents.mockResolvedValue([meeting]);
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  h.toast.loading.mockReturnValue("toast");
});

const meeting = {
  id: "event",
  startsAt: "2026-03-04T14:00:00Z",
  endsAt: "2026-03-04T16:30:00Z",
  allDay: false,
  status: "confirmed",
};
beforeEach(() => vi.setSystemTime(new Date("2026-03-01T17:00:00Z")));
afterEach(() => vi.useRealTimers());

it("draws the week and asks one question at a time", async () => {
  const other = { ...card, id: "00000000-0000-4000-8000-000000000002", title: "Call the dentist" };
  open({ ...base, revision: 1, cards: [{ ...card, status: "accepted" }, other] });
  expect(
    await screen.findByRole("heading", { name: "Next week has room for 1 thing" }),
  ).toBeTruthy();
  expect(await screen.findByText("White is booked. Yellow is what I’d add.")).toBeTruthy();
  expect(
    screen.getByRole("img", {
      name: /Tuesday, 1 hour booked, 1 hour to add\. Wednesday, 2 hours 30 minutes booked/,
    }),
  ).toBeTruthy();
  expect(h.api.listEvents).toHaveBeenCalledWith({
    from: "2026-03-02T05:00:00.000Z",
    // Clocks change on the Sunday.
    to: "2026-03-09T04:00:00.000Z",
  });
  // One question alone needs no count.
  expect(screen.queryByText(/^\d+ left$/)).toBeNull();
  expect(screen.getByText(/Call the dentist on Tuesday at 9:00\sAM\?/)).toBeTruthy();
  expect(screen.getByText("Due Thursday. Takes 1 hr.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "More decision actions" }));
  fireEvent.click(screen.getByText("Ask about this"));
  expect(h.draft.change).toHaveBeenCalledWith(
    expect.stringMatching(/^About Call the dentist on Tuesday/),
    null,
    [],
  );
  expect(h.push).toHaveBeenCalledWith("/agent-chat");
});

it("keeps a message already being written when asking about a card", async () => {
  h.draft.text = "Half a thought";
  open({ ...base, cards: [card] });
  fireEvent.click(await screen.findByRole("button", { name: "More decision actions" }));
  fireEvent.click(screen.getByText("Ask about this"));
  expect(h.draft.change).not.toHaveBeenCalled();
  expect(h.push).toHaveBeenCalled();
});

it("starts the plan and keeps the rest of the choices in the menu", async () => {
  const { id: _id, decisionRevision: _revision, status: _status, ...suggestion } = card;
  h.schedules = [{ id: "s", label: "nohmi", state: "active", version: 1, lastObservedAt: null }];
  h.api.prepareWeekPlan.mockResolvedValue({ ...base, cards: [card], suggestions: [suggestion] });
  h.api.setWeekPlanAutomatic.mockResolvedValue({ ...base, automatic: false });
  open(
    { ...base, suggestions: [suggestion] },
    { ...base, cards: [card], suggestions: [suggestion] },
  );
  await press("Plan my week");
  await waitFor(() => expect(h.api.prepareWeekPlan).toHaveBeenCalledTimes(1));
  await press("Suggest more");
  await waitFor(() => expect(h.api.prepareWeekPlan).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(h.toast.success).toHaveBeenCalledTimes(2));
  await press("Stop preparing on Sundays");
  await waitFor(() => expect(h.api.setWeekPlanAutomatic).toHaveBeenCalledWith(false));
});

it("asks for a length, and keeps what is settled under More options", async () => {
  h.api.listEvents.mockResolvedValue([]);
  open({
    ...base,
    cards: [{ ...card, status: "accepted", endsAt: "2026-03-03T14:20:00Z" }],
    leftOut: [
      {
        taskId: "task-1",
        taskRevision: 3,
        title: "Clean garage",
        why: "needs_estimate",
        estimateMinutes: null,
        dueAt: null,
      },
    ],
  });
  expect(await screen.findByRole("heading", { name: "Next week is planned" })).toBeTruthy();
  expect(screen.getByText("Clean garage")).toBeTruthy();
  expect(await screen.findByRole("img", { name: /Tuesday, 20 minutes booked/ })).toBeTruthy();
  expect(screen.queryByText("Planned")).toBeNull();
  await press("More options");
  expect(screen.getByText("Planned")).toBeTruthy();
});

it("skips the week from the menu and brings it back from the page", async () => {
  h.api.skipWeekPlan.mockResolvedValue({ ...base, revision: 1, skipped: true });
  open(base, { ...base, revision: 1, skipped: true });
  expect(
    await screen.findByRole("heading", { name: "Nothing needs a time next week" }),
  ).toBeTruthy();
  await press("Skip this week");
  expect(await screen.findByRole("heading", { name: "You skipped next week" })).toBeTruthy();
  await waitFor(() => expect(h.toast.success).toHaveBeenCalled());
  await press("Plan this week");
  await waitFor(() => expect(h.api.skipWeekPlan).toHaveBeenCalledTimes(2));
});

it("never draws an unread calendar as a free week", async () => {
  h.api.listEvents.mockRejectedValue(new Error("offline"));
  open(base);
  expect(
    await screen.findByText("Your booked time didn’t load. Pull down to try again."),
  ).toBeTruthy();
  expect(screen.queryByRole("img")).toBeNull();
  cleanup();
  h.api.listEvents.mockClear();
  open({ ...base, calendarReady: false });
  expect(
    await screen.findByRole("heading", { name: "Your calendar needs a refresh first" }),
  ).toBeTruthy();
  expect(h.api.listEvents).not.toHaveBeenCalled();
});

it("continues with Claude and says so when it can't open", async () => {
  h.openURL.mockRejectedValue(new Error("no browser"));
  open(base);
  await press("Talk it through");
  expect(h.openURL).toHaveBeenCalledWith(expect.stringContaining("https://claude.ai/new?q="));
  await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith("Couldn’t open Claude."));
});
