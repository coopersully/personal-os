// @vitest-environment jsdom
// Registers the module mocks before any app module loads.
import "./app.test-support.js";
import type { ConnectorSyncResult } from "@personal-os/domain";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import {
  calendar,
  capacity,
  event,
  findSettingsLink,
  id,
  mailbox,
  mailThread,
  mocks,
  now,
  readRecovery,
  recoverRead,
  reminder,
  secondId,
  setup,
  thirdId,
  user,
} from "./app.test-support.js";

describe("Personal OS web app", () => {
  it("loads a mail conversation addressed directly by URL", async () => {
    const deepLinkedId = "99999999-9999-4999-8999-999999999999";
    mocks.getMailThread.mockResolvedValue({ ...mailThread, id: deepLinkedId });
    mocks.listMailMessages.mockResolvedValue([
      {
        attachments: [],
        bodyText: mailThread.bodyText,
        cc: [],
        from: mailThread.from,
        id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        receivedAt: now,
        threadId: deepLinkedId,
        to: mailThread.to,
      },
    ]);
    setup(`/mail?thread=${deepLinkedId}`);
    expect(
      await screen.findByText("Hello Example User. This is the full message."),
    ).toBeInTheDocument();
    expect(mocks.getMailThread).toHaveBeenCalledWith(deepLinkedId);
  });

  it("deduplicates the thread summary while retaining distinct provider messages", async () => {
    mocks.listMailMessages.mockResolvedValue([
      {
        attachments: [],
        bodyText: mailThread.bodyText,
        cc: [],
        from: mailThread.from,
        id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        receivedAt: now,
        threadId: mailThread.id,
        to: mailThread.to,
      },
      {
        attachments: [],
        bodyText: "A distinct provider message.",
        cc: [],
        from: mailThread.from,
        id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        receivedAt: now,
        threadId: mailThread.id,
        to: mailThread.to,
      },
    ]);
    setup(`/mail?thread=${mailThread.id}`);

    expect(await screen.findByText("A distinct provider message.")).toBeInTheDocument();
    expect(screen.getByText(mailThread.bodyText)).toBeInTheDocument();
  });

  it("sets up iCloud services and upgrades Google Mail permissions", async () => {
    mocks.listConnectors.mockResolvedValue([
      ...(await mocks.listConnectors()),
      {
        calendarEnabled: true,
        email: "person@icloud.com",
        id: "88888888-8888-4888-8888-888888888888",
        label: "person@icloud.com",
        lastSyncedAt: null,
        mailEnabled: true,
        provider: "icloud",
        syncError: null,
        syncStatus: "idle",
      },
    ]);
    setup("/settings");
    const browser = userEvent.setup();
    await browser.click(await findSettingsLink("Connections"));
    await browser.click(
      await screen.findByRole("button", { name: "Enable Mail for Broken Google" }),
    );
    await waitFor(() =>
      expect(mocks.getGoogleAuthorizationUrl).toHaveBeenCalledWith({ accountId: thirdId }),
    );

    await browser.click(screen.getByRole("button", { name: "Connect" }));
    await browser.click(screen.getByRole("menuitem", { name: "iCloud" }));
    expect(
      await screen.findByText(/app-specific password—not your Apple Account password/),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByLabelText("Apple Account email")).not.toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Connect" }));
    await browser.click(screen.getByRole("menuitem", { name: "iCloud" }));
    await browser.type(screen.getByLabelText("Apple Account email"), "test@icloud.com");
    await browser.type(screen.getByLabelText("App-specific password"), ["xxxx", "xxxx"].join("-"));
    await browser.click(screen.getByRole("button", { name: "Continue" }));
    await browser.click(screen.getByRole("switch", { name: /Calendar/ }));
    await browser.click(screen.getByRole("button", { name: "Add iCloud" }));
    await waitFor(() =>
      expect(mocks.connectICloud).toHaveBeenCalledWith({
        appSpecificPassword: ["xxxx", "xxxx"].join("-"),
        calendar: false,
        email: "test@icloud.com",
        mail: true,
      }),
    );
    expect(screen.getAllByText("person@icloud.com").length).toBeGreaterThan(0);
  });

  it("renders mailbox loading, empty, and error alternatives", async () => {
    mocks.listConnectors.mockImplementationOnce(() => new Promise(() => undefined));
    const pendingAccountView = setup("/mail");
    expect(await screen.findByRole("button", { name: "Loading mail accounts" })).toBeDisabled();
    pendingAccountView.unmount();

    mocks.listConnectors.mockResolvedValueOnce([]);
    const emptyAccountView = setup("/mail");
    expect(await screen.findByRole("link", { name: "Connect a mailbox" })).toHaveAttribute(
      "href",
      "/settings?page=connections",
    );
    emptyAccountView.unmount();

    mocks.listConnectors.mockRejectedValueOnce(new Error("accounts unavailable"));
    const accountErrorView = setup("/mail");
    expect(await readRecovery()).toBeInTheDocument();
    accountErrorView.unmount();

    mocks.listMailboxes.mockRejectedValueOnce(new Error("mailboxes unavailable"));
    const mailboxErrorView = setup("/mail");
    expect(await readRecovery()).toBeInTheDocument();
    expect(screen.queryByText("Couldn’t load mailboxes.")).not.toBeInTheDocument();
    mailboxErrorView.unmount();

    mocks.listMailThreads.mockRejectedValueOnce(new Error("mail unavailable"));
    const threadErrorView = setup("/mail");
    expect(await readRecovery()).toBeInTheDocument();
    threadErrorView.unmount();

    mocks.listMailThreads.mockResolvedValueOnce([]);
    const noThreadsView = setup("/mail");
    expect(await screen.findByText("Nothing here")).toBeInTheDocument();
    expect(screen.getByText("Select a conversation")).toBeInTheDocument();
    noThreadsView.unmount();

    mocks.getMailSetupContext.mockRejectedValueOnce(new Error("mail setup unavailable"));
    const setupErrorView = setup("/mail");
    const browser = userEvent.setup();
    await recoverRead();
    await browser.click(await screen.findByRole("button", { name: "Compose a message" }));
    expect(await screen.findByLabelText("From")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save draft" })).toBeEnabled();
    setupErrorView.unmount();
  });

  it.each([
    "mail",
    "calendar",
  ])("gates account read recovery in the %s workspace until retry succeeds", async (workspace) => {
    mocks.listConnectors.mockRejectedValue(new Error("accounts unavailable"));
    setup(`/${workspace}`);
    const browser = userEvent.setup();
    const recovery = await screen.findByRole("dialog", { name: "Let’s reconnect" });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Reconnect 0 accounts" })).not.toBeInTheDocument();
    const reads = mocks.listConnectors.mock.calls.length;
    mocks.listConnectors.mockResolvedValue([]);
    await browser.click(within(recovery).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(mocks.listConnectors.mock.calls.length).toBeGreaterThan(reads));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("keeps a weather provider outage out of the read recovery gate", async () => {
    const originalGeolocation = Object.getOwnPropertyDescriptor(navigator, "geolocation");
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: {
        getCurrentPosition: (success: PositionCallback) =>
          success({ coords: { latitude: 40.7, longitude: -74 } } as GeolocationPosition),
      },
    });
    try {
      mocks.getWeather.mockRejectedValue(new Error("weather unavailable"));
      const view = setup("/today");
      await waitFor(() => expect(mocks.getWeather).toHaveBeenCalled());
      expect(await screen.findByRole("heading", { name: "up next" })).toBeInTheDocument();
      expect(screen.queryByRole("dialog", { name: "Let’s reconnect" })).not.toBeInTheDocument();
      view.unmount();
    } finally {
      if (originalGeolocation) Object.defineProperty(navigator, "geolocation", originalGeolocation);
      else Reflect.deleteProperty(navigator, "geolocation");
    }
  });

  it("keeps background mail account failures from reopening sync details", async () => {
    mocks.listConnectors.mockRejectedValue(new Error("accounts unavailable"));
    const { queryClient } = setup("/mail");
    await readRecovery();
    mocks.listConnectors.mockResolvedValue([]);
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: ["connectors"] });
    });
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Mail sync details" })).not.toBeInTheDocument(),
    );
    mocks.listConnectors.mockRejectedValue(new Error("accounts unavailable again"));
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: ["connectors"] });
    });
    expect(await readRecovery()).toBeInTheDocument();
    const details = screen.getByRole("button", { name: "Mail sync details", hidden: true });
    expect(details).toHaveAttribute("aria-expanded", "false");
  });

  it.each([
    true,
    false,
  ])("announces Settings sync continuation honestly (pending=%s)", async (pending) => {
    const successes = vi.spyOn(toast, "success");
    mocks.syncConnector.mockResolvedValue({
      changed: 25,
      pending,
      nextSyncAt: pending ? now : null,
    });
    const view = setup("/settings?page=connections");
    const user = userEvent.setup();
    let syncButton: HTMLElement;
    try {
      syncButton = await screen.findByRole("button", { name: "Sync Google" });
    } catch (lookupError) {
      // Inspect only after the unchanged default lookup fails; never replace its error.
      try {
        const cap = (count: number) => Math.min(count, 20);
        const route = new URL(view.location.value, "https://fixture.invalid");
        const calls = [
          ["getMe", mocks.getMe.mock],
          ["listConnectors", mocks.listConnectors.mock],
          ["syncConnector", mocks.syncConnector.mock],
        ] as const;
        const connectorData = view.queryClient.getQueryData(["connectors"]);
        const queries = [["me"], ["connectors"]].map((queryKey) => {
          const state = view.queryClient.getQueryState(queryKey);
          return {
            query: queryKey[0],
            status: state?.status ?? "missing",
            fetchStatus: state?.fetchStatus ?? "missing",
            hasData: state?.data !== undefined,
            hasError: state?.error != null,
            errorClass:
              state?.error == null
                ? "none"
                : state.error instanceof TypeError
                  ? "type_error"
                  : state.error instanceof Error
                    ? "error"
                    : "non_error",
          };
        });
        const diagnostic = {
          pending,
          route: {
            isSettings: route.pathname === "/settings",
            isConnections: route.searchParams.get("page") === "connections",
          },
          queries,
          calls: calls.map(([name, mock]) => ({
            name,
            count: cap(mock.calls.length),
            truncated: mock.calls.length > 20,
            results: mock.results.slice(-4).map((result) => result.type),
            settledResults: mock.settledResults.slice(-4).map((result) => result.type),
          })),
          fixture: {
            connectorArray: Array.isArray(connectorData),
            connectorCount: Array.isArray(connectorData) ? cap(connectorData.length) : 0,
            truncated: Array.isArray(connectorData) && connectorData.length > 20,
            expectedGoogle:
              Array.isArray(connectorData) &&
              connectorData
                .slice(0, 20)
                .some(
                  (account) =>
                    typeof account === "object" &&
                    account !== null &&
                    "id" in account &&
                    account.id === secondId &&
                    "provider" in account &&
                    account.provider === "google" &&
                    "label" in account &&
                    account.label === "Google",
                ),
          },
          render: {
            containerConnected: view.container.isConnected,
            main: cap(screen.queryAllByRole("main").length),
            mainIncludingHidden: cap(screen.queryAllByRole("main", { hidden: true }).length),
            connectionsHeading: cap(
              screen.queryAllByRole("heading", { name: "Connections" }).length,
            ),
            connectionsHeadingIncludingHidden: cap(
              screen.queryAllByRole("heading", {
                name: "Connections",
                hidden: true,
              }).length,
            ),
            loadingLabel: cap(screen.queryAllByText("Loading connections", { exact: true }).length),
            recoveryTitle: cap(
              screen.queryAllByText("Couldn’t load connections.", { exact: true }).length,
            ),
            recoveryDialog: cap(
              screen.queryAllByRole("dialog", { name: "Let’s reconnect" }).length,
            ),
            recoveryDialogIncludingHidden: cap(
              screen.queryAllByRole("dialog", { name: "Let’s reconnect", hidden: true }).length,
            ),
            exactButton: cap(screen.queryAllByRole("button", { name: "Sync Google" }).length),
            exactButtonIncludingHidden: cap(
              screen.queryAllByRole("button", { name: "Sync Google", hidden: true }).length,
            ),
          },
        };
        const serialized = JSON.stringify(diagnostic);
        console.error(
          "SETTINGS_SYNC_LOOKUP_DIAGNOSTIC",
          serialized.length <= 4096 ? serialized : "bounded_snapshot_unavailable",
        );
      } catch {
        // Diagnostic collection must not hide or replace the original lookup failure.
      }
      throw lookupError;
    }
    await user.click(syncButton);
    const message = pending
      ? "Updates saved. Mail synchronization will continue automatically."
      : "Connection synced.";
    await waitFor(() => expect(successes).toHaveBeenCalledWith(message));
    expect(screen.getByRole("main")).not.toHaveTextContent(message);
    if (pending) expect(successes).not.toHaveBeenCalledWith("Connection synced.");
  });

  it.each([
    true,
    false,
  ])("announces the settled Mail batch honestly (pending=%s)", async (pending) => {
    const successes = vi.spyOn(toast, "success");
    let finish: (result: ConnectorSyncResult) => void = () => {};
    mocks.syncConnector.mockImplementation(
      () =>
        new Promise<ConnectorSyncResult>((resolve) => {
          finish = resolve;
        }),
    );
    setup("/mail");
    await userEvent
      .setup()
      .click(await screen.findByRole("button", { name: "Sync all mail accounts" }));
    await waitFor(() => expect(mocks.syncConnector).toHaveBeenCalled());
    expect(successes).not.toHaveBeenCalled();
    await act(async () => finish({ changed: 25, pending, nextSyncAt: pending ? now : null }));
    const message = pending
      ? "Updates saved. Mail synchronization will continue automatically."
      : "Mail accounts synced.";
    await waitFor(() => expect(successes).toHaveBeenCalledWith(message));
    expect(screen.getByRole("main")).not.toHaveTextContent(message);
    if (pending) expect(successes).not.toHaveBeenCalledWith("Mail accounts synced.");
  });

  it("refreshes partial mail sync results and retries only the failed account", async () => {
    const errors = vi.spyOn(toast, "error");
    const successes = vi.spyOn(toast, "success");
    mocks.listConnectors.mockResolvedValue(
      [secondId, thirdId].map((accountId) => ({
        id: accountId,
        calendarEnabled: false,
        mailEnabled: true,
        provider: "google",
        label: accountId === secondId ? "Personal mail" : "Work mail",
        email: accountId === secondId ? "personal@example.com" : "work@example.com",
        syncStatus: "idle",
        syncError: null,
        lastSyncedAt: null,
      })),
    );
    let rejectFailedAccount: (error: Error) => void = () => undefined;
    mocks.syncConnector.mockImplementation((accountId: string) =>
      accountId === thirdId
        ? new Promise((_resolve, reject) => {
            rejectFailedAccount = reject;
          })
        : Promise.resolve({ changed: 25, pending: true, nextSyncAt: now }),
    );
    setup("/mail");
    const browser = userEvent.setup();
    await waitFor(() => expect(mocks.listMailThreads).toHaveBeenCalled());
    const accountLoads = mocks.listConnectors.mock.calls.length;
    const mailboxLoads = mocks.listMailboxes.mock.calls.length;
    const threadLoads = mocks.listMailThreads.mock.calls.length;
    await browser.click(await screen.findByRole("button", { name: "Sync all mail accounts" }));
    await waitFor(() => expect(mocks.syncConnector).toHaveBeenCalledTimes(2));
    expect(screen.getByRole("button", { name: "Sync all mail accounts" })).toBeDisabled();
    await act(async () => {
      rejectFailedAccount(new Error("private sync failure"));
    });
    await waitFor(() =>
      expect(errors).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          description:
            "0 of 2 mail accounts synced. 1 will continue automatically. 1 account needs another attempt.",
        }),
      ),
    );
    expect(
      within(screen.getByRole("navigation", { name: "Top navigation" })).queryByText(
        /will continue automatically/,
      ),
    ).not.toBeInTheDocument();
    await waitFor(() => {
      expect(mocks.listConnectors.mock.calls.length).toBeGreaterThan(accountLoads);
      expect(mocks.listMailboxes.mock.calls.length).toBeGreaterThan(mailboxLoads);
      expect(mocks.listMailThreads.mock.calls.length).toBeGreaterThan(threadLoads);
      expect(screen.getByRole("button", { name: "Retry failed mail accounts" })).toBeEnabled();
    });
    expect(screen.queryByText("private sync failure")).not.toBeInTheDocument();
    mocks.syncConnector.mockResolvedValue({ changed: 1, pending: false, nextSyncAt: null });
    await browser.click(screen.getByRole("button", { name: "Retry failed mail accounts" }));
    await waitFor(() => expect(mocks.syncConnector).toHaveBeenCalledTimes(3));
    expect(mocks.syncConnector.mock.calls.map(([accountId]) => accountId)).toEqual([
      secondId,
      thirdId,
      thirdId,
    ]);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Sync all mail accounts" })).toBeEnabled();
      expect(successes).toHaveBeenCalledWith(
        "Updates saved. Mail synchronization will continue automatically.",
      );
      expect(successes).not.toHaveBeenCalledWith("Mail accounts synced.");
    });
  });

  it("renders iCloud mail and calendar states while connector work is pending or fails", async () => {
    const icloudAccount = {
      calendarEnabled: false,
      email: "person@icloud.com",
      id: secondId,
      label: "person@icloud.com",
      lastSyncedAt: null,
      mailEnabled: true,
      provider: "icloud" as const,
      syncError: null,
      syncStatus: "idle" as const,
    };
    mocks.listConnectors.mockResolvedValue([icloudAccount]);
    mocks.listMailboxes.mockResolvedValue([
      { ...mailbox, accountId: secondId, provider: "icloud", unreadCount: 0 },
    ]);
    mocks.listMailThreads.mockResolvedValue([
      { ...mailThread, accountId: secondId, provider: "icloud" },
    ]);
    let rejectSync: (error: Error) => void = () => undefined;
    mocks.syncConnector.mockReturnValueOnce(
      new Promise((_resolve, reject) => {
        rejectSync = reject;
      }),
    );
    const mailView = setup("/mail");
    const browser = userEvent.setup();
    await browser.click(await screen.findByRole("button", { name: "1 of 1 mail accounts" }));
    expect(await screen.findByRole("switch", { name: "Hide person@icloud.com" })).toBeDisabled();
    const syncButton = screen.getByRole("button", { name: "Sync all mail accounts" });
    await browser.click(syncButton);
    expect(syncButton).toBeDisabled();
    expect(syncButton.querySelector(".spin")).toBeInTheDocument();
    rejectSync(new Error("iCloud sync unavailable"));
    await waitFor(() => expect(syncButton).not.toBeDisabled());
    expect(
      within(screen.getByRole("navigation", { name: "Top navigation" })).queryByRole("alert"),
    ).toBeNull();
    mailView.unmount();

    mocks.listConnectors.mockResolvedValue([icloudAccount]);
    mocks.listCalendars.mockResolvedValue([
      {
        ...calendar,
        accountId: secondId,
        name: "Family",
        provider: "icloud",
      },
    ]);
    let resolveConnect: (value: { accountId: string; email: string }) => void = () => undefined;
    mocks.connectICloud.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveConnect = resolve;
      }),
    );
    const settingsView = setup("/settings");
    await browser.click(await findSettingsLink("Calendar"));
    expect(await screen.findByRole("switch", { name: "Hide Family" })).toBeInTheDocument();
    await browser.click(await findSettingsLink("Connections"));
    await browser.click(screen.getByRole("button", { name: "Connect" }));
    await browser.click(screen.getByRole("menuitem", { name: "iCloud" }));
    await browser.type(screen.getByLabelText("Apple Account email"), "new@icloud.com");
    await browser.type(screen.getByLabelText("App-specific password"), ["xxxx", "xxxx"].join("-"));
    await browser.click(screen.getByRole("button", { name: "Continue" }));
    await browser.click(screen.getByRole("button", { name: "Add iCloud" }));
    expect(await screen.findByText("Connecting iCloud")).toBeInTheDocument();
    resolveConnect({ accountId: secondId, email: "new@icloud.com" });
    await waitFor(() => expect(mocks.connectICloud).toHaveBeenCalled());
    settingsView.unmount();
  });

  it("reports the eventual failure of a pending sign-in", async () => {
    mocks.getMe.mockRejectedValueOnce(new Error("unauthorized"));
    let rejectLogin: (error: Error) => void = () => undefined;
    mocks.login.mockReturnValueOnce(
      new Promise((_resolve, reject) => {
        rejectLogin = reject;
      }),
    );
    const authView = setup();
    const browser = userEvent.setup();
    await browser.type(await screen.findByLabelText("Email"), "test@example.com");
    await browser.type(screen.getByLabelText("Password"), "LocalTestOnly123!");
    await browser.click(screen.getByRole("button", { name: "Log in" }));
    expect(await screen.findByText("Signing in")).toBeInTheDocument();
    rejectLogin(new Error("Later failure"));
    expect(
      await screen.findByText(/Couldn’t confirm whether we could sign in/),
    ).toBeInTheDocument();
    authView.unmount();
  });

  it("redirects to Today and supports desktop listeners without a pin", async () => {
    vi.stubGlobal("__TAURI_INTERNALS__", {});
    const desktopView = setup("/unknown");
    const readiness = () => ({
      route: desktopView.location.value,
      queries: [["me"], ["daily-brief", user.planningTimezone]].map((queryKey) => {
        const state = desktopView.queryClient.getQueryState(queryKey);
        return {
          queryKey,
          status: state?.status ?? "missing",
          fetchStatus: state?.fetchStatus ?? "missing",
          hasData: state?.data !== undefined,
          error: state?.error?.message ?? null,
        };
      }),
    });
    try {
      // Redirect, query readiness, and rendering share one bounded desktop setup deadline.
      await waitFor(
        () => {
          const current = readiness();
          expect(current.route).toBe("/today");
          for (const query of current.queries) {
            expect(query).toMatchObject({ status: "success", fetchStatus: "idle", hasData: true });
          }
          expect(screen.getByRole("heading", { name: "up next" })).toBeInTheDocument();
        },
        {
          timeout: 5_000,
          onTimeout: (error) =>
            new Error(`${error.message}\nDesktop setup readiness: ${JSON.stringify(readiness())}`),
        },
      );
      for (const event of [
        "desktop-action",
        "desktop-session-invalidated",
        "desktop-material-changed",
        "desktop-settings-changed",
      ]) {
        expect(mocks.listen).toHaveBeenCalledWith(event, expect.any(Function));
      }
      expect(screen.queryByRole("button", { name: "Keep window on top" })).toBeNull();
    } finally {
      desktopView.unmount();
    }
  }, 15_000);

  it("offers recovery for failed calendar and reminder reads", async () => {
    mocks.listEvents.mockRejectedValueOnce(new Error("week unavailable"));
    const calendarView = setup("/calendar");
    expect(await readRecovery()).toBeInTheDocument();
    calendarView.unmount();

    mocks.listReminders.mockRejectedValueOnce(new Error("reminders unavailable"));
    const remindersErrorView = setup("/reminders");
    expect(await readRecovery()).toBeInTheDocument();
    remindersErrorView.unmount();
  });

  it("applies completed reminder filters to empty History", async () => {
    const browser = userEvent.setup();
    mocks.listReminders.mockResolvedValue({ items: [], nextCursor: null });
    const remindersView = setup("/reminders");
    expect(await screen.findByText("No matching items")).toBeInTheDocument();
    expect(screen.getByText("Try another filter or search.")).toBeInTheDocument();
    await browser.click(screen.getByRole("link", { name: "History" }));
    await browser.click(screen.getByRole("button", { name: "Filters" }));
    await browser.selectOptions(screen.getByLabelText("Type"), "reminder");
    await browser.selectOptions(screen.getByLabelText("Show"), "completed");
    await browser.click(screen.getByRole("button", { name: "Apply filters" }));
    expect(await screen.findByText("No matching items")).toBeInTheDocument();
    expect(mocks.listTaskWorkspace).toHaveBeenCalledWith({
      sort: "default",
      group: "none",
      view: "history",
      kind: "reminder",
      status: "completed",
      limit: 50,
    });
    remindersView.unmount();
  });

  it("preserves legacy activity parameters on failure and handles empty activity", async () => {
    mocks.listActivity.mockRejectedValueOnce(new Error("activity unavailable"));
    const activityView = setup("/activity?q=agent#log");
    expect(await screen.findByText("Activity unavailable")).toBeInTheDocument();
    // The legacy path goes straight to the canonical page, keeping its query and fragment.
    expect(activityView.location.value).toBe("/settings?page=activity&q=agent#log");
    activityView.unmount();

    mocks.listActivity.mockResolvedValue([]);
    const emptyActivityView = setup("/activity");
    expect(await screen.findByText("No activity yet")).toBeInTheDocument();
    emptyActivityView.unmount();
  });

  it("keeps calendar edits and creation disabled until calendars load", async () => {
    const browser = userEvent.setup();
    mocks.listEvents.mockResolvedValue([event]);
    mocks.listReminders.mockResolvedValue({ items: [reminder], nextCursor: null });
    mocks.listCalendars.mockReturnValueOnce(new Promise(() => undefined));
    const calendarPendingView = setup("/calendar");
    expect(await screen.findByText("Focus block")).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: /^Calendar view:/ }));
    await browser.click(screen.getByRole("menuitemradio", { name: "Month" }));
    await browser.click(await screen.findByRole("button", { name: /^1:00 PM Focus block/ }));
    expect(await screen.findByRole("dialog")).toHaveTextContent("Calendar");
    expect(screen.getByRole("button", { name: "Edit Event" })).toBeDisabled();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await browser.click(screen.getByRole("button", { name: "Create event" }));
    expect(await screen.findByLabelText("Description")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create event" })).toBeDisabled();
    calendarPendingView.unmount();
  });

  it("disables reminder submission while creation is pending", async () => {
    const browser = userEvent.setup();
    let resolveReminder: (value: typeof reminder) => void = () => undefined;
    mocks.createReminder.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveReminder = resolve;
      }),
    );
    const pendingEditorView = setup();
    expect(await screen.findByText("Focus block")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "k", metaKey: true });
    await browser.type(screen.getByLabelText("What needs attention?"), "Pending reminder");
    await browser.click(screen.getByRole("button", { name: "Create reminder" }));
    expect(await screen.findByRole("button", { name: "Saving…" })).toBeDisabled();
    resolveReminder(reminder);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    pendingEditorView.unmount();
  });

  it("shows a pending connector sync in Settings", async () => {
    const browser = userEvent.setup();
    let resolveSync: (value: ConnectorSyncResult) => void = () => undefined;
    mocks.syncConnector.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveSync = resolve;
      }),
    );
    const syncingView = setup("/settings");
    await browser.click(await findSettingsLink("Connections"));
    await browser.click(await screen.findByRole("button", { name: "Sync Google" }));
    await waitFor(() => expect(syncingView.container.querySelector(".spin")).toBeInTheDocument());
    resolveSync({ changed: 1, pending: false, nextSyncAt: null });
    syncingView.unmount();
  });

  it("renders the empty branches and catches mutation failures", async () => {
    mocks.getDailyBrief.mockResolvedValue({
      allDay: [],
      anytime: [],
      capacity,
      generatedAt: now,
      laterToday: [],
      next: null,
      now: [],
      overdue: [],
      timeZone: "UTC",
      tasks: [],
      completedTasks: [],
      today: [],
      tomorrow: [],
    });
    mocks.listConnectors.mockResolvedValue([]);
    mocks.listTasks.mockResolvedValue({ items: [], nextCursor: null });
    mocks.createReminder.mockRejectedValue(new Error("Could not save"));
    setup();
    const browser = userEvent.setup();
    expect(await screen.findByText("nothing else scheduled today")).toBeInTheDocument();
    expect(screen.getByText("your schedule is clear")).toBeVisible();
    expect(screen.getByText("nothing in this range")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "k", metaKey: true });
    await browser.type(screen.getByLabelText("What needs attention?"), "Failing reminder");
    await browser.click(screen.getByRole("button", { name: "Create reminder" }));
    expect(
      await screen.findByText(/Couldn’t confirm whether we could save this reminder/),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Close" }));
    await browser.click(
      within(screen.getByRole("navigation", { name: "Workspace navigation" })).getByRole("link", {
        name: "Settings",
      }),
    );
    await browser.click(await findSettingsLink("Connections"));
    expect(await screen.findByText("No connected accounts")).toBeInTheDocument();
  });

  it("surfaces connector mutation failures", async () => {
    mocks.getGoogleAuthorizationUrl.mockRejectedValueOnce(
      new Error("Google Calendar is not configured."),
    );
    mocks.syncConnector.mockRejectedValueOnce(new Error("Google sync failed."));
    mocks.deleteConnector.mockRejectedValueOnce(new Error("Google disconnect failed."));
    mocks.connectICloud.mockRejectedValueOnce(new Error("iCloud connection failed."));
    setup("/settings");
    const browser = userEvent.setup();

    await browser.click(await findSettingsLink("Connections"));
    await browser.click(await screen.findByRole("button", { name: "Connect" }));
    await browser.click(screen.getByRole("menuitem", { name: "Google" }));
    expect(await screen.findAllByText("Couldn’t connect Google. Try again.")).not.toHaveLength(0);
    await browser.click(screen.getByRole("button", { name: "Sync Google" }));
    expect(await screen.findAllByText("Couldn’t sync this account. Try again.")).not.toHaveLength(
      0,
    );
    await browser.click(screen.getByRole("button", { name: "Disconnect Google" }));
    await browser.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: "Disconnect account" }),
    );
    expect(
      await screen.findAllByText(
        "Couldn’t confirm whether we could disconnect this account. Check the latest state before trying again to avoid making the change twice.",
      ),
    ).not.toHaveLength(0);
    await browser.click(screen.getByRole("button", { name: "Connect" }));
    await browser.click(screen.getByRole("menuitem", { name: "iCloud" }));
    await browser.type(screen.getByLabelText("Apple Account email"), "test@icloud.com");
    await browser.type(screen.getByLabelText("App-specific password"), "bad-password");
    await browser.click(screen.getByRole("button", { name: "Continue" }));
    await browser.click(screen.getByRole("button", { name: "Add iCloud" }));
    expect(
      await screen.findAllByText(
        "Couldn’t confirm whether we could connect iCloud. Check the latest state before trying again to avoid making the change twice.",
      ),
    ).not.toHaveLength(0);
  });

  it("shows safe connection health and gives each reconnect state a direct repair action", async () => {
    mocks.listConnectors.mockResolvedValue([
      {
        calendarEnabled: true,
        email: "google@example.com",
        health: {
          message: "Google authorization is no longer valid. Reconnect to resume syncing.",
          nextSyncAt: null,
          recovery: "reconnect",
          state: "reconnect",
        },
        id,
        label: "Personal Google",
        lastSyncAttemptAt: now,
        lastSyncedAt: now,
        mailEnabled: true,
        nextSyncAt: null,
        provider: "google",
        syncError: "raw-provider-canary",
        syncStatus: "error",
      },
      {
        calendarEnabled: true,
        email: "person@icloud.com",
        health: {
          message: "iCloud authorization is no longer valid. Reconnect to resume syncing.",
          nextSyncAt: null,
          recovery: "reconnect",
          state: "reconnect",
        },
        id: secondId,
        label: "Personal iCloud",
        lastSyncAttemptAt: now,
        lastSyncedAt: now,
        mailEnabled: true,
        nextSyncAt: null,
        provider: "icloud",
        syncError: "raw-provider-canary",
        syncStatus: "error",
      },
    ]);
    setup("/settings?page=connections");
    const browser = userEvent.setup();

    await browser.click(await screen.findByRole("button", { name: "Snooze for 15 minutes" }));
    const googleRow = (await screen.findByText("Personal Google")).closest('[data-slot="item"]');
    if (!(googleRow instanceof HTMLElement)) {
      throw new Error("Google connection row was not rendered.");
    }
    await browser.click(within(googleRow).getByRole("button", { name: "Reconnect" }));
    await waitFor(() =>
      expect(mocks.getGoogleAuthorizationUrl).toHaveBeenCalledWith({ accountId: id }),
    );

    const iCloudRow = screen.getByText("Personal iCloud").closest('[data-slot="item"]');
    if (!(iCloudRow instanceof HTMLElement)) {
      throw new Error("iCloud connection row was not rendered.");
    }
    await browser.click(within(iCloudRow).getByRole("button", { name: "Reconnect" }));
    expect(screen.getByLabelText("Apple Account email")).toHaveValue("person@icloud.com");
    expect(screen.queryByText("raw-provider-canary")).not.toBeInTheDocument();
  });

  it("shows one safe callback outcome and removes callback state from the URL", async () => {
    type Outcome = import("@personal-os/domain").ConnectorAuthorizationOutcome;
    const connected = {
      accountId: id,
      provider: "google",
      providerMessage: "raw-provider-canary",
      retryable: false,
      status: "connected",
    } satisfies Outcome & { providerMessage: string };
    let finish: (outcome: Outcome) => void = () => {
      throw new Error("Callback fixture resolver was not initialized.");
    };
    const pending = new Promise<Outcome>((resolve) => {
      finish = resolve;
    });
    mocks.getConnectorAuthorizationAttempt.mockReturnValue(pending);
    const view = setup(`/settings?page=connections&connection_attempt=${id}`);
    expect(await screen.findByText("Confirming your connection")).toBeInTheDocument();
    expect(mocks.getConnectorAuthorizationAttempt).toHaveBeenCalledTimes(1);
    expect(mocks.getConnectorAuthorizationAttempt).toHaveBeenCalledWith(id);
    await act(async () => {
      finish(connected);
      await pending;
    });

    try {
      expect(await screen.findByText("Google is connected")).toBeInTheDocument();
    } catch (error) {
      // Private diagnostic: inspect only after the original lookup has failed.
      try {
        const route = new URL(view.location.value, "https://fixture.invalid");
        const attempt = mocks.getConnectorAuthorizationAttempt.mock;
        const labels = [
          "Connections",
          "Loading connections",
          "Couldn’t load connections.",
          "Connections unavailable",
          "Confirming your connection",
          "Google is connected",
          "Restart the connection",
        ];
        const queries = [["connectors"], ["connector-authorization-attempt", id]].map(
          (queryKey) => {
            const state = view.queryClient.getQueryState(queryKey);
            const outcome = (state?.data as { status?: unknown } | undefined)?.status;
            return {
              query: queryKey[0],
              status: state?.status ?? "missing",
              fetchStatus: state?.fetchStatus ?? "missing",
              hasData: state?.data !== undefined,
              hasError: state?.error != null,
              outcome:
                typeof outcome === "string" &&
                [
                  "connected",
                  "pending",
                  "cancelled",
                  "expired",
                  "permission_incomplete",
                  "failed",
                ].includes(outcome)
                  ? outcome
                  : "absent-or-other",
            };
          },
        );
        console.error(
          "CALLBACK_LOOKUP_DIAGNOSTIC",
          JSON.stringify({
            route: {
              isSettings: route.pathname === "/settings",
              isConnections: route.searchParams.get("page") === "connections",
              hasAttempt: route.searchParams.has("connection_attempt"),
              attemptMatchesFixture: route.searchParams.get("connection_attempt") === id,
              hasRestartResult: route.searchParams.get("connection_result") === "restart_required",
            },
            attempt: {
              calls: Math.min(attempt.calls.length, 100),
              callsTruncated: attempt.calls.length > 100,
              lastCallMatchesFixture: attempt.calls.at(-1)?.[0] === id,
              results: attempt.results.slice(-4).map((result) => result.type),
              settledResults: attempt.settledResults.slice(-4).map((result) => result.type),
            },
            queries,
            dom: Array.from(
              view.container.querySelectorAll(
                '[role="alert"], [data-slot="alert"], [data-slot="alert-title"], h1, h2, h3',
              ),
            )
              .slice(0, 12)
              .map((element) => ({
                tag: element.tagName,
                isAlert: element.getAttribute("role") === "alert",
                labels: labels.filter((label) =>
                  (element.textContent ?? "").slice(0, 256).includes(label),
                ),
              })),
          }),
        );
      } catch {
        // A failed capture must never replace the original lookup/assertion error.
      }
      throw error;
    }
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(screen.queryByText("raw-provider-canary")).not.toBeInTheDocument();
    await waitFor(() => expect(view.location.value).toBe("/settings?page=connections"));
    expect(mocks.getConnectorAuthorizationAttempt).toHaveBeenCalledWith(id);
  });

  it("returns to sign-in after native logout without detaching the app window", async () => {
    const browser = userEvent.setup();
    mocks.isTauri.mockReturnValue(true);
    setup("/settings?page=security");
    await screen.findByRole("button", { name: "Log out" });
    mocks.logout.mockImplementationOnce(async () => {
      mocks.getMe.mockRejectedValue(new Error("unauthorized"));
    });
    await browser.click(screen.getByRole("button", { name: "Log out" }));
    await browser.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Log out" }),
    );
    expect(await screen.findByRole("heading", { name: "Login" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Log out" })).not.toBeInTheDocument();
  });

  it("opens Google authorization in the system browser on desktop", async () => {
    const authorizationUrl = "https://accounts.google.com/o/oauth2/v2/auth?client_id=test";
    mocks.isTauri.mockReturnValue(true);
    mocks.getGoogleAuthorizationUrl.mockResolvedValue(authorizationUrl);
    setup("/settings");
    const browser = userEvent.setup();

    await browser.click(await findSettingsLink("Connections"));
    await browser.click(await screen.findByRole("button", { name: "Connect" }));
    await browser.click(screen.getByRole("menuitem", { name: "Google" }));

    await waitFor(() => expect(mocks.openUrl).toHaveBeenCalledWith(authorizationUrl));
  });

  it("creates and maintains goals and motives as agent-ready decision context", async () => {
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
    const motive = {
      createdAt: now,
      detail: "Choose people and durable work over urgency.",
      id: secondId,
      isActive: true,
      title: "Act with care",
      updatedAt: now,
    };
    mocks.listGoals.mockResolvedValue([goal]);
    mocks.listMotives.mockResolvedValue([motive]);
    mocks.createGoal.mockResolvedValue(goal);
    mocks.updateGoal.mockResolvedValue(goal);
    mocks.deleteGoal.mockResolvedValue(undefined);
    mocks.createMotive.mockResolvedValue(motive);
    mocks.updateMotive.mockResolvedValue(motive);
    mocks.deleteMotive.mockResolvedValue(undefined);
    const browser = userEvent.setup();
    const goals = setup("/goals");
    expect(
      await screen.findByText("Protect focus", undefined, { timeout: 5_000 }),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: /^Protect focus/ }));
    await browser.clear(screen.getByRole("spinbutton", { name: "Progress" }));
    await browser.type(screen.getByRole("spinbutton", { name: "Progress" }), "30");
    await browser.tab();
    await waitFor(() => expect(mocks.updateGoal).toHaveBeenCalledWith(id, { progress: 30 }));
    expect(screen.queryByLabelText("Outcome")).not.toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Close" }));
    await browser.click(screen.getByRole("button", { name: "Add goal" }));
    await browser.type(screen.getByLabelText("Outcome"), "   ");
    await browser.click(screen.getByRole("button", { name: "Create goal" }));
    expect(await screen.findByText("Enter a goal.")).toBeInTheDocument();
    expect(mocks.createGoal).not.toHaveBeenCalled();
    await browser.clear(screen.getByLabelText("Outcome"));
    await browser.type(screen.getByLabelText("Outcome"), "Build a calmer week");
    await browser.type(
      screen.getByLabelText("What does success look like?"),
      "Leave enough margin.",
    );
    await browser.click(screen.getByRole("button", { name: "Create goal" }));
    await waitFor(() =>
      expect(mocks.createGoal).toHaveBeenCalledWith({
        description: "Leave enough margin.",
        progress: 0,
        targetDate: null,
        title: "Build a calmer week",
      }),
    );
    await browser.click(screen.getByRole("button", { name: /^Protect focus/ }));
    await browser.click(screen.getByRole("button", { name: "Remove Protect focus" }));
    await browser.click(
      within(await screen.findByRole("dialog", { name: "Delete goal?" })).getByRole("button", {
        name: "Delete goal",
      }),
    );
    await waitFor(() => expect(mocks.deleteGoal).toHaveBeenCalledWith(id));
    goals.unmount();
    const motives = setup("/motives");
    expect(
      await screen.findByText("Act with care", undefined, { timeout: 5_000 }),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: /^Act with care/ }));
    await browser.click(screen.getByRole("button", { name: "Pause" }));
    await waitFor(() =>
      expect(mocks.updateMotive).toHaveBeenCalledWith(secondId, { isActive: false }),
    );
    expect(screen.queryByLabelText("Motive")).not.toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Close" }));
    await browser.click(screen.getByRole("button", { name: "Add motive" }));
    await browser.type(screen.getByLabelText("Motive"), "   ");
    await browser.click(screen.getByRole("button", { name: "Create motive" }));
    expect(await screen.findByText("Enter a motive.")).toBeInTheDocument();
    expect(mocks.createMotive).not.toHaveBeenCalled();
    await browser.clear(screen.getByLabelText("Motive"));
    await browser.type(screen.getByLabelText("Motive"), "Keep learning");
    await browser.type(screen.getByLabelText("Context"), "Favor experiments over certainty.");
    await browser.click(screen.getByRole("button", { name: "Create motive" }));
    await waitFor(() =>
      expect(mocks.createMotive).toHaveBeenCalledWith({
        detail: "Favor experiments over certainty.",
        title: "Keep learning",
      }),
    );
    await browser.click(screen.getByRole("button", { name: /^Act with care/ }));
    await browser.click(screen.getByRole("button", { name: "Remove Act with care" }));
    await browser.click(
      within(await screen.findByRole("dialog", { name: "Delete motive?" })).getByRole("button", {
        name: "Delete motive",
      }),
    );
    await waitFor(() => expect(mocks.deleteMotive).toHaveBeenCalledWith(secondId));
    motives.unmount();
  });

  it("keeps empty settings collection actions unique and initial errors recoverable", async () => {
    mocks.listGoals.mockResolvedValue([]);
    mocks.listMotives.mockResolvedValue([]);
    const view = setup("/settings?page=goals");
    await screen.findByText("No active outcomes");
    expect(screen.getAllByRole("button", { name: "Add goal" })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "Add motive" })).toHaveLength(1);
    // Keep the remount: queued Sonner dismissals from the first root can overlap
    // the next root's initial query error and make its toast host resubscribe.
    view.unmount();
    mocks.listSessions.mockRejectedValue(new Error("private diagnostic"));
    setup("/settings?page=security&subpage=sessions");
    const recovery = await readRecovery();
    expect(screen.queryByText("private diagnostic")).not.toBeInTheDocument();
    mocks.listSessions.mockResolvedValue([]);
    fireEvent.click(within(recovery).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("No signed-in devices")).toBeInTheDocument();
    expect(mocks.listSessions).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(recovery).not.toBeInTheDocument());
  });

  it("keeps goal and motive edge states explicit", async () => {
    const completed = {
      createdAt: now,
      description: null,
      id,
      progress: 90,
      status: "completed" as const,
      targetDate: null,
      title: "Completed goal",
      updatedAt: now,
    };
    const paused = {
      ...completed,
      id: secondId,
      progress: 0,
      status: "paused" as const,
      title: "Paused goal",
    };
    const inactive = {
      createdAt: now,
      detail: null,
      id,
      isActive: false,
      title: "Paused motive",
      updatedAt: now,
    };
    mocks.listGoals.mockResolvedValue([completed, paused]);
    mocks.listMotives.mockResolvedValue([inactive]);
    mocks.updateGoal.mockResolvedValue(completed);
    mocks.updateMotive.mockResolvedValue(inactive);
    mocks.createGoal.mockRejectedValueOnce(new Error("Goal rejected"));
    mocks.createMotive.mockRejectedValueOnce(new Error("Motive rejected"));
    const browser = userEvent.setup();
    const goals = setup("/goals");
    expect(
      within(await screen.findByRole("region", { name: "Active Outcomes" })).queryByRole("button", {
        name: /^Completed goal/,
      }),
    ).not.toBeInTheDocument();
    await browser.click(screen.getByRole("link", { name: "Completed Outcomes" }));
    const completedSections = await screen.findAllByRole("region", { name: "Completed Outcomes" });
    const completedSection = completedSections.at(-1);
    if (!completedSection) throw new Error("Completed outcomes section is missing");
    expect(
      within(completedSection).getByRole("button", { name: /^Completed goal/ }),
    ).toBeInTheDocument();

    await browser.click(await screen.findByRole("button", { name: /^Completed goal/ }));
    expect(screen.getByRole("button", { name: "Edit Success looks like" })).toHaveTextContent(
      "Not set",
    );
    await browser.clear(screen.getByRole("spinbutton", { name: "Progress" }));
    await browser.type(screen.getByRole("spinbutton", { name: "Progress" }), "100");
    await browser.tab();
    await waitFor(() =>
      expect(mocks.updateGoal).toHaveBeenCalledWith(id, { progress: 100, status: "completed" }),
    );
    expect(screen.queryByRole("button", { name: "Pause" })).not.toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Close" }));
    await browser.click(screen.getByRole("link", { name: "Back to Goals & Motives" }));
    await browser.click(screen.getByRole("button", { name: /^Paused goal/ }));
    await browser.click(screen.getByRole("button", { name: "Resume" }));
    await waitFor(() =>
      expect(mocks.updateGoal).toHaveBeenCalledWith(secondId, { status: "active" }),
    );
    expect(screen.queryByLabelText("Outcome")).not.toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Close" }));
    await browser.click(screen.getByRole("button", { name: "Add goal" }));
    await browser.type(screen.getByLabelText("Outcome"), "Rejected goal");
    await browser.type(screen.getByLabelText("Target date"), "2026-09-01");
    await browser.click(screen.getByRole("button", { name: "Create goal" }));
    expect(
      await screen.findAllByText(/Couldn’t confirm whether we could create this goal/),
    ).not.toHaveLength(0);
    goals.unmount();
    const motives = setup("/motives");
    await browser.click(await screen.findByRole("button", { name: /^Paused motive/ }));
    expect(await screen.findByRole("button", { name: "Edit Why it matters" })).toBeInTheDocument();
    expect(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Resume" }),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Resume" }));
    await waitFor(() => expect(mocks.updateMotive).toHaveBeenCalledWith(id, { isActive: true }));
    expect(screen.queryByLabelText("Motive")).not.toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Close" }));
    await browser.click(screen.getByRole("button", { name: "Add motive" }));
    await browser.type(screen.getByLabelText("Motive"), "Rejected motive");
    await browser.click(screen.getByRole("button", { name: "Create motive" }));
    expect(
      await screen.findAllByText(/Couldn’t confirm whether we could create this motive/),
    ).not.toHaveLength(0);
    motives.unmount();
    mocks.listGoals.mockRejectedValue(new Error("Goals unavailable"));
    const brokenGoals = setup("/goals");
    expect(await readRecovery()).toBeInTheDocument();
    brokenGoals.unmount();
    mocks.listMotives.mockRejectedValue(new Error("Motives unavailable"));
    setup("/motives");
    expect(await readRecovery()).toBeInTheDocument();
  });
});
