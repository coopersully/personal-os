// @vitest-environment jsdom
// Registers the module mocks before any app module loads.
import "./app.test-support.js";
import { getDefaultWorkspacePreferences } from "@personal-os/domain";
import { screen, waitFor } from "@testing-library/react";
import { findToast, mocks, now, secondId, setup, thirdId } from "./app.test-support.js";

// Whole-app renders under coverage instrumentation need more than the default five seconds.
vi.setConfig({ testTimeout: 20_000 });

function reconnectAccount(id: string, label: string) {
  return {
    id,
    calendarEnabled: true,
    provider: "google",
    label,
    email: `${label.toLowerCase()}@example.com`,
    syncStatus: "idle",
    syncError: null,
    lastSyncedAt: now,
    mailEnabled: false,
    health: { message: null, nextSyncAt: null, recovery: "user", state: "reconnect" },
  };
}

describe("calendar connection recovery", () => {
  it("asks to reconnect one calendar account", async () => {
    mocks.listConnectors.mockResolvedValue([reconnectAccount(secondId, "Work")]);
    setup("/calendar?view=day");
    await findToast("Reconnect an account");
    expect(
      screen.getByText("Work needs authorization before new information can sync."),
    ).toBeInTheDocument();
  });

  it("asks to reconnect several calendar accounts", async () => {
    mocks.listConnectors.mockResolvedValue([
      reconnectAccount(secondId, "Work"),
      reconnectAccount(thirdId, "Family"),
    ]);
    setup("/calendar?view=day");
    await findToast("Reconnect accounts");
    expect(
      screen.getByText("Work, Family needs authorization before new information can sync."),
    ).toBeInTheDocument();
  });
});

describe("calendar preferences", () => {
  it.each(["day", "week", "month"])(
    "falls back to default %s view preferences when Calendar settings are unavailable",
    async (view) => {
      mocks.getWorkspaceSettings.mockImplementation(async (workspace: string) => {
        if (workspace === "calendar") throw new Error("Calendar settings unavailable");
        return {
          workspace,
          revision: 0,
          preferences: getDefaultWorkspacePreferences(workspace as "tasks"),
        };
      });
      const followDefault = getDefaultWorkspacePreferences("calendar").autoFollowToday;
      const page = setup(`/calendar?view=${view}`);
      await waitFor(
        () => expect(page.location.value).toContain(`follow=${followDefault ? "1" : "0"}`),
        { timeout: 5_000 },
      );
      expect(page.location.value).toContain(`view=${view}`);
    },
  );

  it("does not follow today when the saved preference turns it off", async () => {
    mocks.getWorkspaceSettings.mockImplementation(async (workspace: string) => ({
      workspace,
      revision: 0,
      preferences: {
        ...getDefaultWorkspacePreferences(workspace as "calendar"),
        ...(workspace === "calendar" ? { autoFollowToday: false } : {}),
      },
    }));
    const page = setup("/calendar?view=day");
    await waitFor(() => expect(page.location.value).toContain("follow=0"), { timeout: 5_000 });
  });

  it("shows weekends when the link asks for them", async () => {
    mocks.getWorkspaceSettings.mockImplementation(async (workspace: string) => ({
      workspace,
      revision: 0,
      preferences: {
        ...getDefaultWorkspacePreferences(workspace as "calendar"),
        ...(workspace === "calendar" ? { showWeekends: false } : {}),
      },
    }));
    const page = setup("/calendar?view=week&weekends=1");
    await waitFor(() => expect(page.location.value).toContain("follow="), { timeout: 5_000 });
    expect(page.location.value).toContain("weekends=1");
    expect(screen.getAllByText(/Sun/).length).toBeGreaterThan(0);
  });
});
