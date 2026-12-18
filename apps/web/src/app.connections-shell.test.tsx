// @vitest-environment jsdom
// Registers the module mocks before any app module loads.
import "./app.test-support.js";
import type { CalendarEvent } from "@personal-os/domain";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TodayAllDayEventCard } from "./app.js";
import { allDayEvent, id, mocks, now, secondId, setup } from "./app.test-support.js";

// Whole-app renders under coverage instrumentation need more than the default five seconds.
vi.setConfig({ testTimeout: 20_000 });

describe("connection authorization retries", () => {
  it("restarts a failed Google connection in the desktop browser", async () => {
    mocks.isTauri.mockReturnValue(true);
    mocks.getConnectorAuthorizationAttempt.mockResolvedValue({
      accountId: null,
      provider: "google",
      retryable: true,
      status: "failed",
    });
    const browser = userEvent.setup();
    setup(`/settings?page=connections&connection_attempt=${id}`);
    await browser.click(
      await screen.findByRole("button", { name: "Try again" }, { timeout: 5_000 }),
    );
    await waitFor(() => expect(mocks.getGoogleAuthorizationUrl).toHaveBeenCalledWith({}));
    await waitFor(() => expect(mocks.openUrl).toHaveBeenCalledWith("/settings?google=started"));
  });

  it("restarts a cancelled X bookmarks connection in the desktop browser", async () => {
    mocks.isTauri.mockReturnValue(true);
    mocks.getConnectorAuthorizationAttempt.mockResolvedValue({
      accountId: null,
      provider: "x",
      retryable: false,
      status: "cancelled",
    });
    const browser = userEvent.setup();
    setup(`/settings?page=connections&connection_attempt=${id}`);
    await browser.click(
      await screen.findByRole("button", { name: "Try again" }, { timeout: 5_000 }),
    );
    await waitFor(() => expect(mocks.getXBookmarkAuthorizationUrl).toHaveBeenCalled());
    await waitFor(() =>
      expect(mocks.openUrl).toHaveBeenCalledWith("https://x.com/i/oauth2/authorize"),
    );
  });

  it("reopens the account menu to restart an expired iCloud connection", async () => {
    mocks.getConnectorAuthorizationAttempt.mockResolvedValue({
      accountId: null,
      provider: "icloud",
      retryable: false,
      status: "expired",
    });
    const browser = userEvent.setup();
    setup(`/settings?page=connections&connection_attempt=${id}`);
    await browser.click(
      await screen.findByRole("button", { name: "Try again" }, { timeout: 5_000 }),
    );
    expect(await screen.findByText("Connect an account")).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: /iCloud/ })).toBeInTheDocument();
  });

  it("closes the iCloud dialog when dismissed", async () => {
    const browser = userEvent.setup();
    setup("/settings?page=connections");
    await browser.click(await screen.findByRole("button", { name: "Connect" }, { timeout: 5_000 }));
    await browser.click(await screen.findByRole("menuitem", { name: /iCloud/ }));
    expect(await screen.findByRole("dialog", { name: "Add iCloud" })).toBeInTheDocument();
    await browser.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "Add iCloud" })).not.toBeInTheDocument(),
    );
  });
});

describe("connections list", () => {
  it("shows only the X bookmarks account when no other account is connected", async () => {
    mocks.listConnectors.mockResolvedValue([]);
    mocks.getXBookmarkAccount.mockResolvedValue({
      displayName: null,
      id,
      lastSyncedAt: null,
      selectedFolderId: "folder-1",
      selectedFolderName: "Planning",
      syncError: null,
      syncStatus: "idle",
      username: "cooper",
    });
    mocks.listXBookmarkFolders.mockResolvedValue([
      { id, name: "Planning", remoteFolderId: "folder-1" },
    ]);
    setup("/settings?page=connections");
    expect(
      await screen.findByRole(
        "button",
        { name: "Sync X bookmarks for cooper" },
        { timeout: 5_000 },
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText("No connected accounts")).not.toBeInTheDocument();
  });
});

describe("connection health copy", () => {
  it.each([
    ["syncing", "Syncing now", "New information will appear when this sync finishes."],
    ["retrying", "Sync delayed", "No action is needed while automatic retries continue."],
  ])("explains a %s connection", async (state, title, guidance) => {
    mocks.listConnectors.mockResolvedValue([
      {
        id: secondId,
        calendarEnabled: true,
        provider: "google",
        label: "Google",
        email: "test@example.com",
        syncStatus: "idle",
        syncError: null,
        lastSyncedAt: now,
        mailEnabled: true,
        health: {
          message: null,
          nextSyncAt: state === "retrying" ? "2026-07-13T12:30:00.000Z" : null,
          recovery: null,
          state,
        },
      },
    ]);
    setup("/settings?page=connections");
    expect(await screen.findByText(title, {}, { timeout: 5_000 })).toBeInTheDocument();
    expect(screen.getByText(guidance)).toBeInTheDocument();
  });
});

describe("TodayAllDayEventCard", () => {
  it("labels an event from a provider without a brand mark", async () => {
    const onEdit = vi.fn();
    render(
      <TodayAllDayEventCard
        calendarColor={null}
        // A provider the web client does not know yet still gets a readable text label.
        event={{ ...allDayEvent, provider: "exchange_server" } as unknown as CalendarEvent}
        onEdit={onEdit}
        timeZone="UTC"
      />,
    );
    expect(screen.getByText("Exchange_Server")).toBeInTheDocument();
  });
});
