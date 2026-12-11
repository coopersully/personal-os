// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { RitualOverlay } from "./ritual-overlay.js";

const mocks = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock("../desktop/ritual-bridge.js", () => ({
  onRitualExpanded: async () => () => {},
  readRitualState: mocks.read,
  ritualDeviceId: () => "test",
  setRitualExpanded: vi.fn(),
  submitRitualAction: vi.fn(),
  submitRitualResponse: vi.fn(),
}));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
it("unmounts private answers when the signed-in state becomes unavailable", async () => {
  vi.useFakeTimers();
  mocks.read
    .mockResolvedValueOnce({
      current: {
        id: "a",
        status: "pending",
        revision: 1,
        definition: { template: "morning", time: "06:00", title: "Private greeting", steps: [] },
        responses: [],
      },
      syncStatus: "saved",
    })
    .mockRejectedValue(new Error("Sign in to use rituals."));
  await act(async () => {
    render(<RitualOverlay />);
  });
  // A due desktop ritual rests as its card until the person opens it.
  expect(screen.getByRole("button", { name: "Open Private greeting" })).toBeInTheDocument();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1000);
  });
  expect(
    screen.queryByRole("button", { name: "Open Private greeting" }),
  ).not.toBeInTheDocument();
  expect(screen.queryByText("Your morning ritual is ready")).not.toBeInTheDocument();
});
