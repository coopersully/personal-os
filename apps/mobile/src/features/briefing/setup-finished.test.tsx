// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { agentOffers, TodaySetupFinished, TodayWidgetsWalkthrough } from "./setup-finished";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
const h = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  share: vi.fn(async (_content: { message: string }) => ({ action: "sharedAction" })),
  setup: {
    morningBriefing: { enabled: true, minute: 405 },
    decisionAlerts: { enabled: false },
    status: "completed",
    agentOrderAskedAt: null,
    agents: { finances: false, mail: false, tasks: false, calendar: false, coordinator: false },
  },
}));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  Share: { share: h.share, dismissedAction: "dismissedAction" },
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock("expo-haptics", () => ({
  notificationAsync: vi.fn(async () => {}),
  NotificationFeedbackType: { Success: "success" },
}));
vi.mock("expo-router", () => ({
  router: { push: h.push, replace: h.replace },
  Stack: { Screen: () => null },
}));
vi.mock("expo-crypto", () => ({ randomUUID: () => "id" }));
vi.mock("sonner-native", () => ({ toast: { error: vi.fn() } }));
vi.mock("../rituals/device", () => ({ ritualDeviceId: async () => "device" }));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../auth/context", () => ({
  useOptionalAuth: () => null,
  useAuth: () => ({
    state: { status: "signedIn", user: { id: "owner", planningTimezone: "UTC" } },
    session: {
      api: () => ({
        getTodaySetup: async () => h.setup,
        getCoordinatorHostSetup: async () => ({ bootstrap: "Run nohmi hourly", schedules: [] }),
      }),
    },
  }),
}));
afterEach(cleanup);

function mount(node: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}

it("finishes with the saved briefing time and offers widgets and each agent not added", async () => {
  mount(<TodaySetupFinished />);
  expect(screen.getByRole("heading", { name: "You're set up" })).toBeVisible();
  expect(await screen.findByText("Morning briefing at 6:45 AM")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Set up widgets" }));
  expect(h.push).toHaveBeenCalledWith("/today-widgets");
  fireEvent.click(screen.getByRole("button", { name: "Add nohmi" }));
  await waitFor(() => expect(h.share).toHaveBeenCalledWith({ message: "Run nohmi hourly" }));
  fireEvent.click(screen.getByRole("button", { name: "Add the Mail agent" }));
  expect(h.push).toHaveBeenCalledWith("/mail/managed");
  fireEvent.click(screen.getByRole("button", { name: "Add the Finances agent" }));
  expect(h.push).toHaveBeenCalledWith("/finance-automations");
  fireEvent.click(screen.getByRole("button", { name: "Add the Calendar agent" }));
  expect(h.push).toHaveBeenCalledWith("/calendar/agent");
  fireEvent.click(screen.getByRole("button", { name: "Add the Tasks agent" }));
  expect(h.push).toHaveBeenCalledWith("/tasks/agent");
  fireEvent.click(screen.getByRole("button", { name: "Go to Today" }));
  expect(h.replace).toHaveBeenCalledWith("/");
});

it("offers no agent rows once every agent is added", () => {
  expect(
    agentOffers(
      { finances: true, mail: true, tasks: true, calendar: true, coordinator: true },
      () => {},
    ),
  ).toEqual([]);
  expect(
    agentOffers(
      { finances: true, mail: true, tasks: false, calendar: false, coordinator: true },
      () => {},
    ).map((offer) => offer.label),
  ).toEqual(["Add the Tasks agent", "Add the Calendar agent"]);
  expect(agentOffers(undefined, () => {}).map((offer) => offer.label)).toEqual(["Add an agent"]);
});

it("walks through adding a widget with locked surfaces kept to counts", () => {
  mount(<TodayWidgetsWalkthrough />);
  expect(screen.getByText(/can show event titles and sender names/)).toBeVisible();
  expect(screen.queryByText(/counts only|your verdict/)).toBeNull();
  expect(screen.getByText(/Search for nohmi/)).toBeVisible();
});
