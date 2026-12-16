// @vitest-environment jsdom
import { defaultTodayComposition, resolveTodayDashboard } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren, ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { BriefingBoard } from "./board";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
vi.mock("react-native", () => import("../../../test/native"));

type Weather = {
  location: { shortLabel: string };
  condition: string;
  temperatureF: number;
  usAqi: number | null;
  alerts: { label: string }[];
};
const h = vi.hoisted(() => ({
  owner: "owner" as string | undefined,
  api: {
    getTodayDashboard: vi.fn(),
    updateTodayPreference: vi.fn(),
  },
  weather: null as Weather | null,
  toast: { loading: vi.fn(() => "toast-1"), success: vi.fn(), error: vi.fn(), dismiss: vi.fn() },
}));
vi.mock("expo-router", async () => {
  const { useEffect } = await import("react");
  return { useFocusEffect: (effect: () => void) => useEffect(effect, [effect]) };
});
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("../auth/context", () => ({
  useAuth: () => ({
    state: { user: h.owner ? { id: h.owner } : null },
    session: { api: () => h.api },
  }),
}));
vi.mock("./sky-context", () => ({
  useTodaySky: () => ({
    weather: h.weather,
    sky: { topColor: "#123", ink: "white", secondary: "white" },
  }),
}));
vi.mock("../../components/dashboard-ui", () => ({
  CardOptions: ({
    title,
    close,
    children,
  }: PropsWithChildren<{ title: string; close: () => void }>) => (
    <section aria-label={title}>
      {children}
      <button type="button" onClick={close}>
        Close {title}
      </button>
    </section>
  ),
}));

const date = "2026-12-07";
const composition = {
  ...defaultTodayComposition,
  summaries: { mail: "Two replies are waiting." },
};
const dashboard = (preferences = {}, revision = 5, cards = composition) =>
  resolveTodayDashboard(date, revision, preferences, cards, false);

let client: QueryClient;
function mount(schedule: ReactNode = <p>Schedule card</p>, tasks: ReactNode = <p>Tasks card</p>) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <BriefingBoard schedule={schedule} tasks={tasks} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  h.owner = "owner";
  h.weather = null;
  h.api.getTodayDashboard.mockResolvedValue(dashboard());
});
afterEach(() => {
  cleanup();
  client?.clear();
});

it("shows the weather tile with air quality and alerts, and summaries for other cards", async () => {
  h.weather = {
    location: { shortLabel: "Brooklyn" },
    condition: "Light snow",
    temperatureF: 31.6,
    usAqi: 42,
    alerts: [{ label: "Winter weather advisory" }],
  };
  h.api.getTodayDashboard.mockResolvedValue(dashboard({ weather: { always: false, pin: 1 } }));
  mount();
  expect(await screen.findByText("Two replies are waiting.")).toBeVisible();
  expect(screen.getByText("Mail highlights")).toBeVisible();
  const weather = screen.getByRole("group", { name: "Weather" });
  expect(weather).toHaveTextContent("Brooklyn · Light snow");
  expect(weather).toHaveTextContent("32°");
  expect(weather).toHaveTextContent("Air quality · 42");
  expect(weather).toHaveTextContent("Winter weather advisory");
  expect(screen.getByText("Schedule card")).toBeVisible();
  expect(screen.getByText("Tasks card")).toBeVisible();
});

it("leaves out cards that have nothing to show", async () => {
  h.api.getTodayDashboard.mockResolvedValue(dashboard({ weather: { always: false, pin: 0 } }));
  mount(null, null);
  expect(await screen.findByText("Two replies are waiting.")).toBeVisible();
  expect(screen.queryByRole("group", { name: "Weather" })).toBeNull();
  expect(screen.queryByText("Schedule card")).toBeNull();
  expect(screen.queryByText("Tasks card")).toBeNull();
});

it("omits air quality when the forecast has none", async () => {
  h.weather = {
    location: { shortLabel: "Queens" },
    condition: "Clear",
    temperatureF: 50,
    usAqi: null,
    alerts: [],
  };
  h.api.getTodayDashboard.mockResolvedValue(dashboard({ weather: { always: false, pin: 0 } }));
  mount();
  const weather = await screen.findByRole("group", { name: "Weather" });
  expect(weather).not.toHaveTextContent("Air quality");
});

it("offers automatic, show and hide choices that match each card's preference", async () => {
  h.api.getTodayDashboard.mockResolvedValue(
    dashboard({
      weather: { always: true },
      mail: { daily: { date, visible: true } },
    }),
  );
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "Cards" }));
  // Always hidden: automatic restores it, and there is no second "always hide".
  expect(screen.getByRole("button", { name: "Automatic · Weather" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Always hide · Weather" })).toBeNull();
  // Shown just for today: automatic as well.
  expect(screen.getByRole("button", { name: "Automatic · Mail highlights" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Hide today · Schedule" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Show today · Weather" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Close Dashboard cards" }));
  expect(screen.queryByRole("region", { name: "Dashboard cards" })).toBeNull();
});

it("offers to show a hidden card today", async () => {
  h.api.getTodayDashboard.mockResolvedValue(
    dashboard({ mail: { daily: { date: "2026-12-06", visible: true } } }, 5, {
      ...composition,
      cards: composition.cards.filter((card) => card !== "mail"),
    }),
  );
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "Cards" }));
  expect(screen.getByRole("button", { name: "Show today · Mail highlights" })).toBeVisible();
  expect(screen.queryByText("Two replies are waiting.")).toBeNull();
});

it("reports an unconfirmed layout change and rereads the dashboard", async () => {
  h.api.updateTodayPreference.mockRejectedValue(new Error("Conflict"));
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "Cards" }));
  const calls = h.api.getTodayDashboard.mock.calls.length;
  fireEvent.click(screen.getByRole("button", { name: "Hide today · Schedule" }));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith(
      "Couldn’t confirm the layout change. Check the latest order and try again.",
      { id: "toast-1" },
    ),
  );
  await waitFor(() => expect(h.api.getTodayDashboard.mock.calls.length).toBeGreaterThan(calls));
  expect(h.toast.success).not.toHaveBeenCalled();
});

it("drops the result of a save that finishes after the dashboard closed", async () => {
  let finish!: (value: unknown) => void;
  h.api.updateTodayPreference.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const view = mount();
  fireEvent.click(await screen.findByRole("button", { name: "Cards" }));
  fireEvent.click(screen.getByRole("button", { name: "Hide today · Schedule" }));
  await waitFor(() => expect(h.api.updateTodayPreference).toHaveBeenCalledOnce());
  view.unmount();
  finish(dashboard({}, 6));
  await waitFor(() => expect(h.toast.dismiss).toHaveBeenCalledWith("toast-1"));
  expect(h.toast.success).not.toHaveBeenCalled();
  expect(h.toast.error).not.toHaveBeenCalled();
});

it("does not read the dashboard without a signed-in owner", () => {
  h.owner = undefined;
  mount();
  expect(screen.queryByRole("button", { name: "Cards" })).toBeNull();
  expect(h.api.getTodayDashboard).not.toHaveBeenCalled();
});
