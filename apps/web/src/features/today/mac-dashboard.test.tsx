// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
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
  api.getTodayDashboard.mockResolvedValue(board);
  api.getTodayGlance.mockResolvedValue(null);
});
async function start() {
  const user = userEvent.setup();
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MacDashboard owner="test" zone="America/New_York" weather={undefined} ritual={null}>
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
  return { user, edit };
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
  await waitFor(() => expect(api.getTodayDashboard).toHaveBeenCalledTimes(2));
  expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("layout change"), { id: 1 });
  expect(toast.success).not.toHaveBeenCalled();
  expect(screen.queryByText(/layout change/)).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Arrange Schedule" })).toBeEnabled();
});
