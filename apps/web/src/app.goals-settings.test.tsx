// @vitest-environment jsdom
// Registers the module mocks before any app module loads.
import "./app.test-support.js";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { id, mocks, now, secondId, setup } from "./app.test-support.js";

// Whole-app renders under coverage instrumentation need more than the default five seconds.
vi.setConfig({ testTimeout: 20_000 });

const goal = {
  createdAt: now,
  description: "Make room for meaningful work.",
  id,
  progress: 20,
  status: "active" as const,
  targetDate: "2026-08-01",
  title: "Protect focus",
  updatedAt: now,
};

describe("goal details", () => {
  it("saves and clears the goal context and target date, then pauses it", async () => {
    mocks.listGoals.mockResolvedValue([goal]);
    mocks.updateGoal.mockResolvedValue(goal);
    const browser = userEvent.setup();
    setup("/settings?page=goals");
    await browser.click(
      await screen.findByRole("button", { name: /^Protect focus/ }, { timeout: 5_000 }),
    );

    await browser.click(screen.getByRole("button", { name: "Edit Success looks like" }));
    const context = screen.getByRole("textbox", { name: "Success looks like" });
    await browser.clear(context);
    await browser.type(context, "Two quiet mornings");
    await browser.tab();
    await waitFor(() =>
      expect(mocks.updateGoal).toHaveBeenCalledWith(id, { description: "Two quiet mornings" }),
    );

    await browser.click(screen.getByRole("button", { name: "Edit Success looks like" }));
    await browser.clear(screen.getByRole("textbox", { name: "Success looks like" }));
    await browser.tab();
    await waitFor(() => expect(mocks.updateGoal).toHaveBeenCalledWith(id, { description: null }));

    await browser.click(screen.getByRole("button", { name: "Edit Target date" }));
    const month = await screen.findByRole("grid");
    await browser.click(within(month).getByText("15", { selector: "button" }));
    await waitFor(() =>
      expect(mocks.updateGoal).toHaveBeenCalledWith(id, {
        targetDate: expect.stringMatching(/^\d{4}-\d{2}-15$/),
      }),
    );

    await browser.click(screen.getByRole("button", { name: "Edit Target date" }));
    await browser.click(await screen.findByRole("button", { name: "Clear date" }));
    await waitFor(() => expect(mocks.updateGoal).toHaveBeenCalledWith(id, { targetDate: null }));

    await browser.click(screen.getByRole("button", { name: "Pause" }));
    await waitFor(() => expect(mocks.updateGoal).toHaveBeenCalledWith(id, { status: "paused" }));
  });

  it("reopens a completed goal when its progress drops below 100", async () => {
    const completed = { ...goal, progress: 100, status: "completed" as const };
    mocks.listGoals.mockResolvedValue([completed]);
    mocks.updateGoal.mockResolvedValue(completed);
    const browser = userEvent.setup();
    setup("/settings?page=goals&subpage=completed-outcomes");
    await browser.click(
      await screen.findByRole("button", { name: /^Protect focus/ }, { timeout: 5_000 }),
    );
    const progress = screen.getByRole("spinbutton", { name: "Progress" });
    await browser.clear(progress);
    await browser.type(progress, "60");
    await browser.tab();
    await waitFor(() =>
      expect(mocks.updateGoal).toHaveBeenCalledWith(id, { progress: 60, status: "active" }),
    );
  });

  it("says when no outcomes are completed yet", async () => {
    mocks.listGoals.mockResolvedValue([goal]);
    setup("/settings?page=goals&subpage=completed-outcomes");
    expect(
      await screen.findByText("No completed outcomes yet", {}, { timeout: 5_000 }),
    ).toBeInTheDocument();
    expect(screen.getByText("Goals you finish will appear here.")).toBeInTheDocument();
  });
});

describe("motive details", () => {
  it("saves and clears why a motive matters", async () => {
    const motive = {
      createdAt: now,
      detail: "Choose people over urgency.",
      id: secondId,
      isActive: true,
      title: "Act with care",
      updatedAt: now,
    };
    mocks.listMotives.mockResolvedValue([motive]);
    mocks.updateMotive.mockResolvedValue(motive);
    const browser = userEvent.setup();
    setup("/settings?page=goals");
    await browser.click(
      await screen.findByRole("button", { name: /^Act with care/ }, { timeout: 5_000 }),
    );
    const dialog = screen.getByRole("dialog");
    await browser.click(within(dialog).getByRole("button", { name: "Edit Why it matters" }));
    const detail = within(dialog).getByRole("textbox", { name: "Why it matters" });
    await browser.clear(detail);
    await browser.type(detail, "Durable work first");
    await browser.tab();
    await waitFor(() =>
      expect(mocks.updateMotive).toHaveBeenCalledWith(secondId, { detail: "Durable work first" }),
    );
    await browser.click(within(dialog).getByRole("button", { name: "Edit Why it matters" }));
    await browser.clear(within(dialog).getByRole("textbox", { name: "Why it matters" }));
    await browser.tab();
    await waitFor(() =>
      expect(mocks.updateMotive).toHaveBeenCalledWith(secondId, { detail: null }),
    );
  });
});
