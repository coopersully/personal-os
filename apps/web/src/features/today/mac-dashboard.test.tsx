// @vitest-environment jsdom
import { todayLayoutKey } from "@personal-os/client-features/navigation";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { beforeEach, expect, it, vi } from "vitest";
import { MacDashboard, TodayCardHeader } from "./mac-dashboard";

const api = vi.hoisted(() => ({
  getTodayDashboard: vi.fn(),
  getTodayGlance: vi.fn(),
  updateTodayPreference: vi.fn(),
}));
vi.mock("@/api", () => ({ api }));
vi.mock("sonner", () => ({
  toast: { loading: vi.fn(() => 1), success: vi.fn(), error: vi.fn(), dismiss: vi.fn() },
}));
const board = {
  revision: 8,
  date: "2026-12-14",
  slots: ["schedule", "weather", "tasks"],
  preferences: {},
  published: true,
  composition: { summaries: {} },
};
beforeEach(() => {
  vi.clearAllMocks();
  for (const method of Object.values(api)) method.mockReset();
  api.getTodayDashboard.mockResolvedValue(board);
  api.getTodayGlance.mockResolvedValue(null);
});
async function start(weather?: import("@personal-os/domain").WeatherSnapshot) {
  const user = userEvent.setup();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <MacDashboard owner="test" zone="America/New_York" weather={weather} ritual={null}>
        {{
          schedule: (
            <TodayCardHeader>
              <h2>Schedule</h2>
            </TodayCardHeader>
          ),
          weather: "Forecast",
          tasks: (
            <TodayCardHeader>
              <h2>Tasks</h2>
            </TodayCardHeader>
          ),
        }}
      </MacDashboard>
    </QueryClientProvider>,
  );
  const edit = screen.getByRole("button", { name: "Edit cards" });
  await waitFor(() => expect(edit).toBeEnabled());
  return { user, edit, client, unmount: view.unmount };
}
it("moves by keyboard with the current revision and protects the newly pinned slot", async () => {
  api.updateTodayPreference.mockResolvedValue({
    ...board,
    revision: 9,
    preferences: { tasks: { pin: 1 } },
    slots: ["schedule", "tasks", "weather"],
  });
  const { user, edit } = await start();
  await user.click(edit);
  const move = screen.getByRole("button", { name: "Move Tasks & reminders earlier and pin" });
  move.focus();
  await user.keyboard("{Enter}");
  await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Layout saved", { id: 1 }));
  expect(api.updateTodayPreference).toHaveBeenCalledWith({
    action: "pin",
    card: "tasks",
    slot: 1,
    date: board.date,
    revision: 8,
  });
  expect(screen.getByRole("button", { name: "Move Weather earlier and pin" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Move Schedule later and pin" })).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "Finish editing cards" }));
  expect(move).not.toBeInTheDocument();
});
it("recovers the server layout with one error toast after a rejected pin", async () => {
  api.updateTodayPreference.mockRejectedValueOnce(new Error("stale"));
  const { user } = await start();
  await user.click(screen.getByRole("button", { name: "Arrange Schedule" }));
  const menu = await screen.findByRole("menu");
  await user.click(within(menu).getByRole("menuitem", { name: "Pin here" }));
  await waitFor(() => expect(toast.error).toHaveBeenCalledOnce());
  expect(api.getTodayDashboard).toHaveBeenCalledTimes(2);
  expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("layout change"), { id: 1 });
  expect(toast.success).not.toHaveBeenCalled();
  expect(screen.queryByText(/layout change/)).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Arrange Schedule" })).toBeEnabled();
});

it("allows a drag only in edit mode and saves the targeted slot once", async () => {
  api.updateTodayPreference.mockResolvedValueOnce({
    ...board,
    revision: 9,
    slots: ["tasks", "weather", "schedule"],
  });
  const { user, edit } = await start();
  const source = screen.getByRole("group", { name: "Tasks & reminders" });
  const target = screen.getByRole("group", { name: "Schedule" });
  const dataTransfer = { setData: vi.fn(), effectAllowed: "", dropEffect: "" };
  expect(fireEvent.dragStart(source, { dataTransfer })).toBe(false);
  await user.click(edit);
  fireEvent.dragStart(source, { dataTransfer });
  expect(dataTransfer.effectAllowed).toBe("move");
  fireEvent.dragOver(source, { dataTransfer });
  expect(source).not.toHaveAttribute("data-target");
  fireEvent.dragOver(target, { dataTransfer });
  expect(target).toHaveAttribute("data-target", "true");
  fireEvent(
    target,
    new MouseEvent("dragleave", {
      bubbles: true,
      relatedTarget: within(target).getByRole("heading"),
    }),
  );
  expect(target).toHaveAttribute("data-target", "true");
  fireEvent.dragLeave(target);
  expect(target).not.toHaveAttribute("data-target");
  fireEvent.dragOver(target, { dataTransfer });
  fireEvent.drop(target);
  fireEvent.drop(target);
  await waitFor(() => expect(toast.success).toHaveBeenCalledOnce());
  expect(api.updateTodayPreference).toHaveBeenCalledExactlyOnceWith({
    card: "tasks",
    action: "pin",
    slot: 0,
    date: board.date,
    revision: board.revision,
  });
  expect(target).not.toHaveAttribute("data-target");
});

it.each([{ revision: 9 }, { date: "2026-12-15" }])(
  "rejects a drag after mobile changes the board or the day rolls over %o",
  async (change) => {
    const { user, edit, client } = await start();
    await user.click(edit);
    const source = screen.getByRole("group", { name: "Weather" });
    fireEvent.dragStart(source, { dataTransfer: { setData: vi.fn() } });
    client.setQueryData(todayLayoutKey("test"), {
      ...board,
      ...change,
      preferences: { schedule: { pin: 0 } },
    });
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Move Weather earlier and pin" })).toBeDisabled(),
    );
    fireEvent.drop(screen.getByRole("group", { name: "Tasks & reminders" }));
    expect(toast.error).toHaveBeenCalledWith("The layout changed. Move the card again.");
    expect(api.updateTodayPreference).not.toHaveBeenCalled();
    expect(screen.queryByText(/layout changed/)).toBeNull();
  },
);

it("protects the prior layout if a save and recovery both fail and retries without writing", async () => {
  const { user, edit } = await start();
  api.updateTodayPreference.mockRejectedValueOnce(Error("stale"));
  api.getTodayDashboard.mockRejectedValueOnce(Error("offline"));
  await user.click(screen.getByRole("button", { name: "Arrange Schedule" }));
  await user.click(await screen.findByRole("menuitem", { name: "Pin here" }));
  await waitFor(() => expect(edit).toBeDisabled());
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith(
      expect.stringContaining("last saved layout"),
      expect.objectContaining({ action: expect.anything() }),
    ),
  );
  expect(toast.error).toHaveBeenCalledOnce();
  expect(screen.queryByText(/last saved layout/)).toBeNull();
  expect(screen.getByRole("button", { name: "Arrange Schedule" })).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "Cards" }));
  await user.click(await screen.findByRole("menuitem", { name: "Reload cards" }));
  await waitFor(() => expect(edit).toBeEnabled());
  expect(api.updateTodayPreference).toHaveBeenCalledOnce();
});
it("exposes the edit shortcut on keyboard focus and reports a summary outage without hiding the cards", async () => {
  api.getTodayGlance.mockRejectedValueOnce(Error("offline"));
  const { edit } = await start();
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith(
      expect.stringContaining("summary"),
      expect.objectContaining({ action: expect.anything() }),
    ),
  );
  expect(screen.queryByText(/refresh today/)).toBeNull();
  edit.focus();
  expect(await screen.findByRole("tooltip")).toHaveTextContent("Edit cards");
});

it("keeps the verdict and weather forecast together without duplicating the placeholder", async () => {
  api.getTodayGlance.mockResolvedValueOnce({
    timeZone: "UTC",
    verdict: { kind: "needs_you", count: 1, uncheckedWorkspace: null, lastCheckedAt: null },
  });
  await start({
    condition: "Cloudy",
    alerts: [{ kind: "rain", label: "Rain by noon" }],
    observedAt: "2026-12-14T10:00:00Z",
    temperatureF: 44.7,
    usAqi: 27,
    location: {
      shortLabel: "Portland",
      label: "Portland",
      source: "saved",
      city: "Portland",
      region: "OR",
      country: "US",
      coordinates: { latitude: 45, longitude: -122 },
      mapUrl: "https://example.com",
    },
  });
  expect(await screen.findByRole("heading", { name: "1 thing needs you" })).toBeVisible();
  expect(screen.getByText("Portland · 45° · Cloudy")).toBeVisible();
  const weather = within(screen.getByRole("region", { name: "Weather" }));
  expect(weather.getByText("Rain by noon")).toBeVisible();
  expect(weather.getByText("Air quality · 27")).toBeVisible();
  expect(screen.queryByText("Forecast")).toBeNull();
});
it.each(["Unpin", "Hide for today", "Move and pin"])(
  "writes the exact revision for the Schedule menu action %s",
  async (action) => {
    api.getTodayDashboard.mockResolvedValueOnce({
      ...board,
      preferences: { schedule: { pin: 0 } },
    });
    api.updateTodayPreference.mockResolvedValueOnce({ ...board, revision: 9 });
    const { user } = await start();
    await user.click(screen.getByRole("button", { name: "Arrange Schedule" }));
    await user.click(await screen.findByRole("menuitem", { name: action }));
    if (action === "Move and pin") {
      (await screen.findByRole("menuitem", { name: /2.*Weather/ })).focus();
      await user.keyboard("{Enter}");
    }
    await waitFor(() => expect(api.updateTodayPreference).toHaveBeenCalledOnce());
    expect(api.updateTodayPreference).toHaveBeenCalledExactlyOnceWith({
      revision: 8,
      date: board.date,
      card: "schedule",
      ...(action === "Move and pin"
        ? { action: "pin", slot: 1 }
        : { action: action === "Unpin" ? "unpin" : "hide" }),
    });
  },
);
it.each(["Unpin", "Automatic"])(
  "keeps daily visibility distinct from permanently hidden cards and supports %s",
  async (choice) => {
    api.getTodayDashboard.mockResolvedValueOnce({
      ...board,
      preferences: {
        schedule: { pin: 0, daily: { date: board.date, visible: true } },
        weather: { daily: { date: board.date, visible: false } },
        tasks: { always: true },
      },
    });
    api.updateTodayPreference.mockResolvedValueOnce({ ...board, revision: 9 });
    const { user } = await start();
    await user.click(screen.getByRole("button", { name: "Cards" }));
    expect(await screen.findByRole("menuitem", { name: /Weather.*Hide today/ })).toBeVisible();
    await user.click(screen.getByRole("menuitem", { name: /Tasks.*Always hide/ }));
    expect(await screen.findByRole("menuitemradio", { name: "Show today" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    await user.click(screen.getByRole("menuitem", { name: /Schedule.*Show today/ }));
    (
      await screen.findByRole(choice === "Unpin" ? "menuitem" : "menuitemradio", { name: choice })
    ).focus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(api.updateTodayPreference).toHaveBeenCalledOnce());
    expect(api.updateTodayPreference).toHaveBeenCalledExactlyOnceWith({
      revision: 8,
      date: board.date,
      card: "schedule",
      action: choice === "Unpin" ? "unpin" : "auto",
    });
  },
);
it.each([true, false])(
  "dismisses a pending layout toast after leaving the workspace (success %s)",
  async (success) => {
    const pending = Promise.withResolvers<typeof board>();
    api.updateTodayPreference.mockReturnValueOnce(pending.promise);
    const { user, unmount } = await start();
    await user.click(screen.getByRole("button", { name: "Arrange Schedule" }));
    await user.click(await screen.findByRole("menuitem", { name: "Pin here" }));
    expect(api.updateTodayPreference).toHaveBeenCalledOnce();
    unmount();
    if (success) pending.resolve({ ...board, revision: 9 });
    else pending.reject(Error("offline"));
    await waitFor(() => expect(toast.dismiss).toHaveBeenCalledWith(1));
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  },
);

it("shows the published summary for a composed card and the placeholder without weather", async () => {
  api.getTodayDashboard.mockResolvedValue({
    ...board,
    slots: ["schedule", "weather", "money"],
    composition: { summaries: { money: "Rent is due Friday." } },
  });
  await start();
  expect(await screen.findByText("Rent is due Friday.")).toBeVisible();
  expect(screen.getByRole("heading", { name: "Money" })).toBeVisible();
  expect(screen.getByText("Forecast")).toBeVisible();
});
