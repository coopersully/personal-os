// @vitest-environment jsdom
// Registers the module mocks before any app module loads.
import "./app.test-support.js";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import {
  expectNoInlineResult,
  findToast,
  id,
  mocks,
  now,
  readRecovery,
  recoverRead,
  secondId,
  setup,
  thirdId,
  user,
} from "./app.test-support.js";

describe("Personal OS web app", () => {
  it("manages private invitations from the admin-only settings surface", async () => {
    mocks.getMe.mockResolvedValue({ ...user, canManageInvitations: true });
    mocks.listInvitations.mockResolvedValue([
      {
        createdAt: now,
        createdBy: id,
        email: "active@example.com",
        expiresAt: "2026-07-27T12:00:00.000Z",
        id,
        redeemedAt: null,
        redeemedBy: null,
      },
      {
        createdAt: now,
        createdBy: id,
        email: null,
        expiresAt: "2026-07-01T12:00:00.000Z",
        id: secondId,
        redeemedAt: null,
        redeemedBy: null,
      },
      {
        createdAt: now,
        createdBy: id,
        email: "used@example.com",
        expiresAt: "2026-07-27T12:00:00.000Z",
        id: thirdId,
        redeemedAt: "2026-07-12T12:00:00.000Z",
        redeemedBy: secondId,
      },
    ]);
    const browser = userEvent.setup();
    setup("/settings?page=security&subpage=invitations");

    expect(
      await screen.findByRole("heading", { name: "Invitations", level: 2 }),
    ).toBeInTheDocument();
    expect(await screen.findByText("Expired")).toBeInTheDocument();
    expect(screen.getByText(/Redeemed/)).toBeInTheDocument();
    expect(screen.getByText("Expires in 14 days")).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "New invitation" }));
    await browser.type(screen.getByLabelText("Friend’s email (optional)"), "friend@example.com");
    await browser.click(screen.getByLabelText("Expires after"));
    await browser.click(await screen.findByRole("menuitemradio", { name: "30 days" }));
    await browser.click(screen.getByRole("button", { name: "Create invitation" }));
    expect(await screen.findByText("Invitation ready")).toBeInTheDocument();
    expect(mocks.createInvitation).toHaveBeenCalledWith({
      email: "friend@example.com",
      expiresInDays: 30,
    });
    const writeText = vi.spyOn(navigator.clipboard, "writeText");
    await browser.click(screen.getByRole("button", { name: "Copy code" }));
    expect(writeText).toHaveBeenCalledWith("invite-code");
  });

  it("invites someone to Finances only and marks that invitation in the list", async () => {
    mocks.getMe.mockResolvedValue({ ...user, canManageInvitations: true });
    const invitation = {
      createdAt: now,
      createdBy: id,
      email: "limited@example.com",
      expiresAt: "2026-07-27T12:00:00.000Z",
      id: secondId,
      redeemedAt: null,
      redeemedBy: null,
    };
    mocks.listInvitations.mockResolvedValue([
      { ...invitation, workspaces: ["finances"] },
      { ...invitation, id: thirdId, email: "full@example.com" },
    ]);
    const browser = userEvent.setup();
    setup("/settings?page=security&subpage=invitations");
    expect(await screen.findAllByText(/Finances only · /)).toHaveLength(1);
    await browser.click(screen.getByRole("button", { name: "New invitation" }));
    await browser.click(screen.getByLabelText("Can open"));
    await browser.click(await screen.findByRole("menuitemradio", { name: "Finances only" }));
    await browser.click(screen.getByRole("button", { name: "Create invitation" }));
    expect(await screen.findByText("Invitation ready")).toBeInTheDocument();
    expect(mocks.createInvitation).toHaveBeenLastCalledWith({
      expiresInDays: 14,
      workspaces: ["finances"],
    });
  });

  it("keeps invitation and email-confirmation failures actionable", async () => {
    const browser = userEvent.setup();
    mocks.getMe.mockResolvedValue({ ...user, canManageInvitations: true });
    mocks.listInvitations.mockRejectedValueOnce(new Error("Invitations unavailable"));
    const invitationError = vi.spyOn(toast, "error");
    const unavailable = setup("/settings?page=security&subpage=invitations");
    try {
      await recoverRead();
      expect(
        screen
          .getByRole("heading", { name: "Invitations", level: 2 })
          .closest(".settings-subsection"),
      ).not.toHaveTextContent("Couldn’t load invitations.");
    } finally {
      invitationError.mockRestore();
    }
    unavailable.unmount();

    mocks.listInvitations.mockResolvedValue([]);
    let rejectCreate: ((error: Error) => void) | undefined;
    mocks.createInvitation.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectCreate = reject;
        }),
    );
    const createFailure = setup("/settings?page=security&subpage=invitations");
    await browser.click(await screen.findByRole("button", { name: "New invitation" }));
    await browser.click(await screen.findByRole("button", { name: "Create invitation" }));
    expect(screen.getByRole("button", { name: "Creating invitation…" })).toBeDisabled();
    rejectCreate?.(new Error("Invitation creation failed"));
    expect(
      await screen.findByText(
        "Couldn’t confirm whether we could create this invitation. Check the latest state before trying again to avoid making the change twice.",
      ),
    ).toBeInTheDocument();
    expect(mocks.createInvitation).toHaveBeenCalledWith({ expiresInDays: 14 });
    createFailure.unmount();

    mocks.getMe.mockResolvedValue({ ...user, emailVerified: false });
    let rejectResend: ((error: Error) => void) | undefined;
    mocks.resendEmailVerification.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectResend = reject;
        }),
    );
    setup("/settings?page=profile");
    await browser.click(await screen.findByRole("button", { name: "Resend confirmation" }));
    expect(screen.getByRole("button", { name: "Resend confirmation" })).toBeDisabled();
    rejectResend?.(new Error("Confirmation send failed"));
    expect(
      await screen.findByText("Couldn’t send a confirmation email. Try again."),
    ).toBeInTheDocument();
  });

  it("connects and manages the selected X bookmark folder", async () => {
    mocks.isTauri.mockReturnValue(true);
    const account = {
      displayName: null,
      id,
      lastSyncedAt: null,
      selectedFolderId: "folder-1",
      selectedFolderName: "Planning",
      syncError: null,
      syncStatus: "idle",
      username: "cooper",
    };
    let finishAccount: ((value: typeof account) => void) | undefined;
    const accountRead = new Promise<typeof account>((resolve) => {
      finishAccount = resolve;
    });
    mocks.getXBookmarkAccount.mockReturnValue(accountRead);
    const folders = [
      { id, name: "Planning", remoteFolderId: "folder-1" },
      { id: secondId, name: "Reading", remoteFolderId: "folder-2" },
    ];
    let finishFolders: ((value: typeof folders) => void) | undefined;
    const foldersRead = new Promise<typeof folders>((resolve) => {
      finishFolders = resolve;
    });
    mocks.listXBookmarkFolders.mockReturnValue(foldersRead);
    const browser = userEvent.setup();
    const view = setup("/settings?page=connections");
    let readinessStage = "account request";
    let folder: HTMLElement;
    try {
      await waitFor(() => expect(mocks.getXBookmarkAccount).toHaveBeenCalled());
      readinessStage = "account handoff";
      await act(async () => {
        finishAccount?.(account);
        await accountRead;
      });
      readinessStage = "folders request";
      await waitFor(() => expect(mocks.listXBookmarkFolders).toHaveBeenCalled());
      readinessStage = "folders handoff";
      await act(async () => {
        finishFolders?.(folders);
        await foldersRead;
      });
      readinessStage = "folder trigger";
      folder = await screen.findByRole("button", { name: "X bookmark folder" });
    } catch (error) {
      // Failure-only metadata: never serialize query keys, account details, URLs or errors.
      let diagnostic = '{"captureFailed":true}';
      try {
        const query = (queryKey: string[]) => {
          const entry = view.queryClient.getQueryCache().find({ queryKey, exact: true });
          return entry
            ? {
                status: entry.state.status,
                fetchStatus: entry.state.fetchStatus,
                error: Boolean(entry.state.error),
                observed: entry.getObserversCount() > 0,
                active: entry.isActive(),
              }
            : null;
        };
        const accountData = view.queryClient.getQueryData(["x-bookmarks", "account"]);
        const folderData = view.queryClient.getQueryData(["x-bookmarks", "folders"]);
        const route = new URL(view.location.value, window.location.origin);
        const serialized = JSON.stringify({
          readinessStage,
          routeIsConnections:
            route.pathname === "/settings" && route.searchParams.get("page") === "connections",
          settingsConnected: !!view.container.querySelector('[data-workspace="settings"]'),
          connectionsHeadings: Math.min(
            99,
            screen.queryAllByRole("heading", { name: "Connections" }).length,
          ),
          recoveryDialogs: Math.min(
            99,
            screen.queryAllByRole("dialog", { name: "Let’s reconnect" }).length,
          ),
          queries: {
            me: query(["me"]),
            connectors: query(["connectors"]),
            account: query(["x-bookmarks", "account"]),
            folders: query(["x-bookmarks", "folders"]),
          },
          accountPresent: Boolean(accountData),
          accountMatchesFixture: JSON.stringify(accountData) === JSON.stringify(account),
          folderCount: Array.isArray(folderData) ? Math.min(999, folderData.length) : null,
          foldersMatchFixture:
            Array.isArray(folderData) && JSON.stringify(folderData) === JSON.stringify(folders),
          controls: {
            folderButtons: Math.min(
              99,
              screen.queryAllByRole("button", { name: "X bookmark folder" }).length,
            ),
            nativeSelects: Math.min(
              99,
              view.container.querySelectorAll('select[aria-label="X bookmark folder"]').length,
            ),
          },
          calls: {
            me: Math.min(999, mocks.getMe.mock.calls.length),
            account: Math.min(999, mocks.getXBookmarkAccount.mock.calls.length),
            folders: Math.min(999, mocks.listXBookmarkFolders.mock.calls.length),
            connectors: Math.min(999, mocks.listConnectors.mock.calls.length),
            openUrl: Math.min(999, mocks.openUrl.mock.calls.length),
          },
        });
        if (serialized.length <= 2048) diagnostic = serialized;
      } catch {
        // Capture failure must preserve the original readiness error.
      }
      try {
        console.error("x-bookmark-readiness-v1", diagnostic);
      } catch {
        // Diagnostic delivery must never replace the original failed assertion.
      }
      throw error;
    }
    await browser.click(folder);
    await browser.click(screen.getByRole("menuitemradio", { name: "Reading" }));
    await waitFor(() =>
      expect(mocks.selectXBookmarkFolder).toHaveBeenCalledWith("folder-2", expect.anything()),
    );
    await browser.click(screen.getByRole("button", { name: "Sync X bookmarks for cooper" }));
    await waitFor(() => expect(mocks.syncXBookmarks).toHaveBeenCalled());
    await browser.click(screen.getByRole("button", { name: "Disconnect X bookmarks for cooper" }));
    await browser.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: "Disconnect X bookmarks",
      }),
    );
    await waitFor(() => expect(mocks.deleteXBookmarkAccount).toHaveBeenCalled());

    await browser.click(screen.getByRole("button", { name: "Connect" }));
    await browser.click(screen.getByRole("menuitem", { name: "X bookmarks" }));
    await waitFor(() =>
      expect(mocks.openUrl).toHaveBeenCalledWith("https://x.com/i/oauth2/authorize"),
    );
  });

  it("routes every settings section and enforces invitation visibility", async () => {
    for (const section of [
      "agents",
      "automations",
      "calendars",
      "mail",
      "tasks",
      "workspace-access",
    ]) {
      const view = setup(`/settings?section=${section}`);
      await screen.findByRole("complementary", { name: "Account utility navigation" });
      view.unmount();
    }

    mocks.getMe.mockResolvedValue({ ...user, canManageInvitations: false });
    const invitations = setup("/settings?page=security&subpage=invitations");
    await waitFor(() => expect(invitations.location.value).toBe("/settings?page=profile"));
  });

  it("keeps every X bookmark failure visible and recoverable", async () => {
    mocks.isTauri.mockReturnValue(true);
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
      { id: secondId, name: "Reading", remoteFolderId: "folder-2" },
    ]);
    mocks.selectXBookmarkFolder.mockRejectedValueOnce(new Error("Folder selection failed"));
    mocks.syncXBookmarks.mockRejectedValueOnce(new Error("Bookmark sync failed"));
    mocks.deleteXBookmarkAccount.mockRejectedValueOnce(new Error("Disconnect failed"));
    const browser = userEvent.setup();
    const connected = setup("/settings?page=connections");
    const folder = await screen.findByRole("button", { name: "X bookmark folder" });
    await browser.click(folder);
    await browser.click(screen.getByRole("menuitemradio", { name: "Reading" }));
    expect(
      await screen.findAllByText("Couldn’t select this bookmark folder. Try again."),
    ).not.toHaveLength(0);
    const syncButton = screen.getByRole("button", { name: "Sync X bookmarks for cooper" });
    await waitFor(() => expect(syncButton).toBeEnabled());
    await browser.click(syncButton);
    expect(await screen.findAllByText("Couldn’t sync your bookmarks. Try again.")).not.toHaveLength(
      0,
    );
    const disconnectButton = screen.getByRole("button", {
      name: "Disconnect X bookmarks for cooper",
    });
    await waitFor(() => expect(disconnectButton).toBeEnabled());
    await browser.click(disconnectButton);
    await browser.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: "Disconnect X bookmarks",
      }),
    );
    expect(
      await screen.findAllByText(
        "Couldn’t confirm whether we could disconnect X bookmarks. Check the latest state before trying again to avoid making the change twice.",
      ),
    ).not.toHaveLength(0);
    connected.unmount();

    mocks.getXBookmarkAccount.mockResolvedValue(null);
    mocks.getXBookmarkAuthorizationUrl.mockRejectedValueOnce(new Error("X authorization failed"));
    setup("/settings?page=connections");
    await browser.click(await screen.findByRole("button", { name: "Connect" }));
    await browser.click(screen.getByRole("menuitem", { name: "X bookmarks" }));
    expect(await screen.findAllByText("Couldn’t connect X bookmarks. Try again.")).not.toHaveLength(
      0,
    );
  });

  it("shows every X bookmark account health state", async () => {
    mocks.isTauri.mockReturnValue(true);
    mocks.getXBookmarkAccount.mockResolvedValue({
      displayName: "Cooper",
      id,
      lastSyncedAt: now,
      selectedFolderId: null,
      selectedFolderName: null,
      syncError: "Access expired",
      syncStatus: "error",
      username: "cooper",
    });
    mocks.listXBookmarkFolders.mockResolvedValue([]);
    const needsAttention = setup("/settings?page=connections");
    expect(await screen.findByText("Cooper")).toBeInTheDocument();
    expect(screen.getByText("Needs attention")).toBeInTheDocument();
    expect(screen.getByText(/X bookmarks need attention/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "X bookmark folder" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Sync X bookmarks for cooper" })).toBeDisabled();
    needsAttention.unmount();

    mocks.getXBookmarkAccount.mockResolvedValue({
      displayName: null,
      id,
      lastSyncedAt: now,
      selectedFolderId: "folder-1",
      selectedFolderName: "Planning",
      syncError: null,
      syncStatus: "syncing",
      username: "cooper",
    });
    mocks.listXBookmarkFolders.mockResolvedValue([
      { id, name: "Planning", remoteFolderId: "folder-1" },
    ]);
    let finishSync: (() => void) | undefined;
    mocks.syncXBookmarks.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finishSync = resolve;
        }),
    );
    const browser = userEvent.setup();
    setup("/settings?page=connections");
    expect(await screen.findByText("Syncing")).toBeInTheDocument();
    expect(screen.getAllByText(/^Synced /)).not.toHaveLength(0);
    const syncButton = screen.getByRole("button", { name: "Sync X bookmarks for cooper" });
    await browser.click(syncButton);
    expect(syncButton).toBeDisabled();
    expect(screen.getByRole("button", { name: "X bookmark folder" })).toBeDisabled();
    finishSync?.();
  });

  it("keeps Pinterest wallpaper desktop-only and exposes its desktop controls intentionally", async () => {
    const webView = setup("/settings?page=wallpaper");
    try {
      // Outside the desktop app the wallpaper page falls back to Profile; there is no Appearance page.
      expect(await screen.findByRole("heading", { name: "Profile", level: 1 })).toBeInTheDocument();
    } catch (error) {
      // Inspect only after the original lookup fails; retain no application data or full DOM.
      try {
        const route = new URL(webView.location.value, "https://fixture.invalid");
        const page = route.searchParams.get("page");
        const labels = ["Profile", "Wallpaper", "Pinterest wallpaper", "Connections"];
        const queries = [["me"], ["connectors"], ["pinterest-wallpaper"]].map((queryKey) => {
          const state = webView.queryClient.getQueryState(queryKey);
          return {
            query: queryKey[0],
            status: state?.status ?? "missing",
            fetchStatus: state?.fetchStatus ?? "missing",
            hasData: state?.data !== undefined,
            hasError: state?.error != null,
          };
        });
        const calls = [
          ["getMe", mocks.getMe.mock],
          ["getPinterestWallpaperSettings", mocks.getPinterestWallpaperSettings.mock],
          ["listPinterestPins", mocks.listPinterestPins.mock],
        ] as const;
        console.error(
          "WALLPAPER_FALLBACK_DIAGNOSTIC",
          JSON.stringify({
            route: {
              isSettings: route.pathname === "/settings",
              page: page === "wallpaper" || page === "appearance" ? page : "missing-or-other",
            },
            native: {
              calls: Math.min(mocks.isTauri.mock.calls.length, 100),
              callsTruncated: mocks.isTauri.mock.calls.length > 100,
              results: mocks.isTauri.mock.results.slice(-4).map((result) => ({
                type: result.type,
                value: typeof result.value === "boolean" ? result.value : "other",
              })),
            },
            calls: calls.map(([name, mock]) => ({
              name,
              count: Math.min(mock.calls.length, 100),
              truncated: mock.calls.length > 100,
              results: mock.results.slice(-4).map((result) => result.type),
              settledResults: mock.settledResults.slice(-4).map((result) => result.type),
            })),
            queries,
            render: {
              containerConnected: webView.container.isConnected,
              hasSettingsWorkspace: !!webView.container.querySelector(
                '[data-workspace="settings"]',
              ),
              exposedAppearanceHeadings: Math.min(
                screen.queryAllByRole("heading", { name: "Appearance", level: 2 }).length,
                100,
              ),
              hasRecoveryDialog:
                screen.queryAllByRole("dialog", { name: "Let’s reconnect" }).length > 0,
              headings: Array.from(webView.container.querySelectorAll("h1, h2, h3"))
                .slice(0, 12)
                .map((element) => ({
                  tag: element.tagName,
                  labels: labels.filter((label) => (element.textContent ?? "").trim() === label),
                  ariaHiddenAncestor: !!element.closest('[aria-hidden="true"]'),
                  inertAncestor: !!element.closest("[inert]"),
                })),
            },
          }),
        );
      } catch {
        // A failed capture must never replace the original lookup/assertion error.
      }
      throw error;
    }
    expect(
      within(screen.getByRole("complementary", { name: "Account utility navigation" })).queryByRole(
        "link",
        { name: "Wallpaper" },
      ),
    ).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Public board URL")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Refresh wallpaper" })).not.toBeInTheDocument();
    expect(mocks.getPinterestWallpaperSettings).not.toHaveBeenCalled();
    webView.unmount();

    mocks.isTauri.mockReturnValue(true);
    mocks.listPinterestPins.mockRejectedValueOnce(new Error("Pinterest is unavailable"));
    const previewError = vi.spyOn(toast, "error");
    const failedPreview = setup("/settings?page=wallpaper");
    expect(await screen.findByRole("heading", { name: "Wallpaper", level: 1 })).toBeInTheDocument();
    expect(screen.getByLabelText("Mosaic fit")).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "Wallpaper" }).length).toBeGreaterThan(0);
    try {
      await recoverRead();
      expect(
        screen
          .getByRole("heading", { name: "Pinterest wallpaper", level: 2 })
          .closest(".settings-subsection"),
      ).not.toHaveTextContent("Couldn’t load wallpaper preview.");
    } finally {
      previewError.mockRestore();
    }
    expect(screen.getByRole("button", { name: "Refresh wallpaper" })).toBeDisabled();
    expect(
      screen.queryByRole("img", { name: "Wallpaper rendered for your display" }),
    ).not.toBeInTheDocument();
    failedPreview.unmount();

    let finishSave: (() => void) | undefined;
    mocks.listPinterestPins.mockResolvedValue([
      { id: "pin-1", imageUrl: "https://i.pinimg.com/736x/example-1.jpg", title: null },
      { id: "pin-2", imageUrl: "https://i.pinimg.com/736x/example-2.jpg", title: null },
      { id: "pin-3", imageUrl: "https://i.pinimg.com/736x/example-3.jpg", title: null },
      { id: "pin-4", imageUrl: "https://i.pinimg.com/736x/example-4.jpg", title: null },
    ]);
    mocks.updatePinterestWallpaperSettings.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finishSave = resolve;
        }),
    );
    const pendingSave = setup("/settings?page=wallpaper");
    const browser = userEvent.setup();
    await browser.click(await screen.findByRole("radio", { name: "Overlapping stack" }));
    await browser.keyboard("{Escape}");
    expect(screen.getByRole("button", { name: "Refresh wallpaper" })).toBeDisabled();
    finishSave?.();
    await waitFor(() => {
      expect(pendingSave.queryClient.isMutating()).toBe(0);
      expect(pendingSave.queryClient.isFetching()).toBe(0);
    });
    pendingSave.unmount();
  }, 10_000);

  it("keeps Pinterest settings, updates, and pending previews explicit", async () => {
    mocks.isTauri.mockReturnValue(true);
    const settings = {
      backgroundColor: "#ffffff",
      backgroundMode: "white" as const,
      boardUrl: "https://www.pinterest.com/example/board/",
      cornerRadius: 0,
      enabled: false,
      frameSpacing: 16,
      lastAppliedAt: null,
      layout: "grid" as const,
      mosaicFit: "preserve" as const,
      paddingBottom: 16,
      paddingEnd: 16,
      paddingLinked: true,
      paddingStart: 16,
      paddingTop: 16,
      rotationDegrees: 0,
      tileSize: 64,
    };
    const browser = userEvent.setup();

    const settingsErrorToast = vi.spyOn(toast, "error");
    mocks.getPinterestWallpaperSettings.mockRejectedValueOnce(new Error("Settings unavailable"));
    const failedSettings = setup("/settings?page=wallpaper");
    await recoverRead();
    failedSettings.unmount();
    settingsErrorToast.mockRestore();

    mocks.getPinterestWallpaperSettings.mockResolvedValue(settings);
    mocks.updatePinterestWallpaperSettings.mockRejectedValueOnce(
      new Error("Wallpaper save failed"),
    );
    const failedUpdate = setup("/settings?page=wallpaper");
    const boardUrl = await screen.findByLabelText("Public board URL");
    await waitFor(() => expect(boardUrl).toHaveValue(settings.boardUrl));
    fireEvent.change(boardUrl, { target: { value: "https://www.pinterest.com/test/other/" } });
    await browser.click(screen.getByRole("button", { name: "Save board" }));
    expect(
      await screen.findByText(
        "Couldn’t save this board URL. Your changes are still unsaved. Try again.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh wallpaper" })).toBeDisabled();
    failedUpdate.unmount();

    let finishPins:
      | ((pins: Array<{ id: string; imageUrl: string; title: null }>) => void)
      | undefined;
    mocks.listPinterestPins.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishPins = resolve;
        }),
    );
    const tooFewPins = setup("/settings?page=wallpaper");
    const refreshWallpaper = await screen.findByRole("button", { name: "Refresh wallpaper" });
    expect(refreshWallpaper).toBeDisabled();
    await waitFor(() => expect(finishPins).toBeDefined());
    finishPins?.([
      { id: "pin-1", imageUrl: "https://example.com/1.jpg", title: null },
      { id: "pin-2", imageUrl: "https://example.com/2.jpg", title: null },
      { id: "pin-3", imageUrl: "https://example.com/3.jpg", title: null },
    ]);
    await within(tooFewPins.container).findByAltText("Wallpaper rendered for your display");
    await waitFor(() => {
      expect(refreshWallpaper).toBeInTheDocument();
      expect(refreshWallpaper).toBeEnabled();
    });
    tooFewPins.unmount();
  }, 10_000);

  it.each([
    ["string", "Desktop wallpaper failed"],
    ["Error", new Error("Desktop wallpaper failed")],
  ])(
    "settles the current wallpaper apply %s rejection before teardown",
    async (_kind, failure) => {
      mocks.isTauri.mockReturnValue(true);
      const settings = {
        backgroundColor: "#ffffff",
        backgroundMode: "white",
        boardUrl: "https://www.pinterest.com/",
        cornerRadius: 0,
        enabled: false,
        frameSpacing: 16,
        lastAppliedAt: null,
        layout: "grid",
        mosaicFit: "preserve",
        paddingBottom: 16,
        paddingEnd: 16,
        paddingLinked: true,
        paddingStart: 16,
        paddingTop: 16,
        rotationDegrees: 0,
        tileSize: 64,
      };
      let finishSettings: ((value: typeof settings) => void) | undefined;
      const settingsRead = new Promise<typeof settings>((resolve) => {
        finishSettings = resolve;
      });
      mocks.getPinterestWallpaperSettings.mockReturnValue(settingsRead);
      const pins = [
        { id: "pin-1", imageUrl: "https://example.com/1.jpg", title: null },
        { id: "pin-2", imageUrl: "https://example.com/2.jpg", title: null },
        { id: "pin-3", imageUrl: "https://example.com/3.jpg", title: null },
        { id: "pin-4", imageUrl: "https://example.com/4.jpg", title: null },
      ];
      let finishPins: ((value: typeof pins) => void) | undefined;
      const pinsRead = new Promise<typeof pins>((resolve) => {
        finishPins = resolve;
      });
      mocks.listPinterestPins.mockReturnValue(pinsRead);
      let finishPreview: ((image: string) => void) | undefined;
      const preview = new Promise<string>((resolve) => {
        finishPreview = resolve;
      });
      let rejectApply: ((error: unknown) => void) | undefined;
      const application = new Promise<string>((_resolve, reject) => {
        rejectApply = reject;
      });
      const originalInvoke = mocks.invoke.getMockImplementation();
      mocks.invoke.mockImplementation((command: string) => {
        if (command === "preview_pinterest_wallpaper") return preview;
        if (command === "apply_pinterest_wallpaper") return application;
        return originalInvoke?.(command);
      });
      const browser = userEvent.setup();
      const view = setup("/settings?page=wallpaper");
      let readinessStage = "settings request";
      try {
        await waitFor(() => expect(mocks.getPinterestWallpaperSettings).toHaveBeenCalledTimes(1));
        readinessStage = "settings handoff";
        await act(async () => {
          finishSettings?.(settings);
          await settingsRead;
        });
        readinessStage = "pins request";
        await waitFor(() =>
          expect(mocks.listPinterestPins).toHaveBeenCalledWith(12, expect.any(String)),
        );
        readinessStage = "pins handoff";
        await act(async () => {
          finishPins?.(pins);
          await pinsRead;
        });
        readinessStage = "native preview request";
        await waitFor(() =>
          expect(mocks.invoke).toHaveBeenCalledWith(
            "preview_pinterest_wallpaper",
            expect.anything(),
          ),
        );
      } catch (error) {
        // Failure-only readiness evidence; never serialize query keys, payloads or errors.
        let diagnostic = '{"captureFailed":true}';
        try {
          const states = (prefix: string) =>
            view.queryClient
              .getQueryCache()
              .findAll({ queryKey: [prefix] })
              .slice(0, 3)
              .map((query) => ({
                status: query.state.status,
                fetchStatus: query.state.fetchStatus,
                isInvalidated: query.state.isInvalidated,
                error: Boolean(query.state.error),
                observed: query.getObserversCount() > 0,
                active: query.isActive(),
              }));
          const countInvocations = (command: string) =>
            Math.min(999, mocks.invoke.mock.calls.filter(([name]) => name === command).length);
          const pinQueries = view.queryClient
            .getQueryCache()
            .findAll({ queryKey: ["pinterest-wallpaper-preview"] })
            .filter(
              (query) => query.getObserversCount() > 0 && query.queryKey[1] === settings.boardUrl,
            );
          const pinData = pinQueries.length === 1 ? pinQueries[0]?.state.data : undefined;
          const previewQueries = view.queryClient
            .getQueryCache()
            .findAll({ queryKey: ["native-wallpaper-preview"] });
          const requestMatchesFixture = (request: unknown) => {
            if (typeof request !== "string") return false;
            try {
              const value = JSON.parse(request);
              return (
                value.boardLabel === "Pinterest" &&
                JSON.stringify(value.imageUrls) ===
                  JSON.stringify(pins.map((pin) => pin.imageUrl)) &&
                (
                  [
                    "backgroundColor",
                    "backgroundMode",
                    "cornerRadius",
                    "frameSpacing",
                    "layout",
                    "mosaicFit",
                    "paddingBottom",
                    "paddingEnd",
                    "paddingStart",
                    "paddingTop",
                    "rotationDegrees",
                    "tileSize",
                  ] as const
                ).every((key) => value[key] === settings[key])
              );
            } catch {
              return false;
            }
          };
          const serialized = JSON.stringify({
            readinessStage,
            settings: states("pinterest-wallpaper"),
            pins: states("pinterest-wallpaper-preview"),
            preview: states("native-wallpaper-preview"),
            environment: states("desktop-preview-environment"),
            previewRequests: previewQueries.slice(0, 3).map((query) => ({
              observed: query.getObserversCount() > 0,
              active: query.isActive(),
              settledRequestMatchesFixture: requestMatchesFixture(query.queryKey[1]),
            })),
            boardReady:
              view.container.querySelector<HTMLInputElement>("#pinterest-board-url")?.value ===
              settings.boardUrl,
            activePinQueries: Math.min(999, pinQueries.length),
            activePinsCount: Array.isArray(pinData) ? Math.min(999, pinData.length) : null,
            activePinsMatchFixture:
              Array.isArray(pinData) && JSON.stringify(pinData) === JSON.stringify(pins),
            activePinError: pinQueries.some((query) => Boolean(query.state.error)),
            tauri: mocks.isTauri.mock.results.at(-1)?.value === true,
            invocations: {
              environment: countInvocations("desktop_preview_environment"),
              preview: countInvocations("preview_pinterest_wallpaper"),
              apply: countInvocations("apply_pinterest_wallpaper"),
            },
          });
          if (serialized.length <= 2048) diagnostic = serialized;
        } catch {
          // Keep the fixed fallback when diagnostic capture itself fails.
        }
        try {
          console.error("wallpaper-readiness-v1", diagnostic);
        } catch {
          // A diagnostic sink failure must not replace the original assertion error.
        }
        throw error;
      }
      const refresh = within(view.container).getByRole("button", { name: "Refresh wallpaper" });
      expect(refresh).toBeDisabled();
      expect(
        mocks.invoke.mock.calls.filter(([command]) => command === "apply_pinterest_wallpaper"),
      ).toEqual([]);
      await act(async () => finishPreview?.("data:image/png;base64,dGVzdA=="));
      await within(view.container).findByAltText("Wallpaper rendered for your display");
      await waitFor(() => expect(refresh).toBeEnabled());
      await browser.click(refresh);
      await browser.click(screen.getByRole("button", { name: "Refresh" }));
      await waitFor(() =>
        expect(mocks.invoke).toHaveBeenCalledWith("apply_pinterest_wallpaper", {
          backgroundColor: "#ffffff",
          backgroundMode: "white",
          boardLabel: "Pinterest",
          cornerRadius: 0,
          imageUrls: [
            "https://example.com/1.jpg",
            "https://example.com/2.jpg",
            "https://example.com/3.jpg",
            "https://example.com/4.jpg",
          ],
          frameSpacing: 16,
          layout: "grid",
          mosaicFit: "preserve",
          paddingBottom: 16,
          paddingEnd: 16,
          paddingStart: 16,
          paddingTop: 16,
          rotationDegrees: 0,
          tileSize: 64,
        }),
      );
      // Desktop/preview invoke history must not stand in for this pending apply's outcome.
      expect(
        within(view.container).getByRole("button", { name: "Refreshing wallpaper" }),
      ).toBeDisabled();
      expect(
        screen.queryByText("Couldn’t refresh the wallpaper. Try again."),
      ).not.toBeInTheDocument();
      await act(async () => rejectApply?.(failure));
      const message = await screen.findByText("Couldn’t refresh the wallpaper. Try again.");
      expect(message.closest("[data-sonner-toast]")).not.toBeNull();
      expect(screen.getAllByText("Couldn’t refresh the wallpaper. Try again.")).toHaveLength(1);
      const editor = view.container.querySelector(".wallpaper-editor");
      expect(editor).toBeInTheDocument();
      expect(editor).not.toHaveTextContent("Couldn’t refresh the wallpaper. Try again.");
      expect(
        mocks.invoke.mock.calls.filter(([command]) => command === "apply_pinterest_wallpaper"),
      ).toHaveLength(1);
      view.unmount();
    },
    10_000,
  );

  it("blocks wallpaper application when native preview decoding fails and allows retry", async () => {
    const errorToast = vi.spyOn(toast, "error");
    mocks.isTauri.mockReturnValue(true);
    mocks.listPinterestPins.mockResolvedValue([
      { id: "one", imageUrl: "https://i.pinimg.com/736x/one.jpg", title: null },
    ]);
    const originalInvoke = mocks.invoke.getMockImplementation();
    let failed = true;
    let rejectPreview: ((reason: unknown) => void) | undefined;
    const previewFailure = new Promise<string>((_resolve, reject) => {
      rejectPreview = reject;
    });
    mocks.invoke.mockImplementation((command: string) => {
      if (command === "preview_pinterest_wallpaper" && failed) return previewFailure;
      return originalInvoke?.(command);
    });
    setup("/settings?page=wallpaper");
    // Separate fixture reads and the 250ms preview debounce from recovery's error transition.
    await waitFor(
      () =>
        expect(mocks.invoke).toHaveBeenCalledWith("preview_pinterest_wallpaper", expect.anything()),
      { timeout: 5_000 },
    );
    await act(async () => rejectPreview?.("Could not decode a Pinterest image"));
    await readRecovery();
    expect(errorToast).not.toHaveBeenCalled();
    const preview = screen.getByRole("region", { name: "Wallpaper preview", hidden: true });
    expect(within(preview).queryByText("Couldn’t render wallpaper.")).not.toBeInTheDocument();
    expect(screen.queryByText(/Preview unavailable/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh wallpaper", hidden: true })).toBeDisabled();
    expect(
      screen.queryByRole("img", { name: "Wallpaper rendered for your display" }),
    ).not.toBeInTheDocument();
    expect(mocks.recordPinterestWallpaperApplied).not.toHaveBeenCalled();
    failed = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Refresh wallpaper", hidden: true })).toBeEnabled(),
    );
    expect(
      screen.getByRole("img", { name: "Wallpaper rendered for your display" }),
    ).toHaveAttribute("src", "data:image/png;base64,dGVzdA==");
  });

  it("does not reapply today's scheduled Pinterest wallpaper", async () => {
    mocks.isTauri.mockReturnValue(true);
    mocks.getPinterestWallpaperSettings.mockResolvedValue({
      backgroundColor: "#ffffff",
      backgroundMode: "white",
      boardUrl: "https://www.pinterest.com/example/board/",
      cornerRadius: 0,
      enabled: true,
      frameSpacing: 16,
      lastAppliedAt: new Date().toISOString(),
      layout: "grid",
      mosaicFit: "preserve",
      paddingBottom: 16,
      paddingEnd: 16,
      paddingLinked: true,
      paddingStart: 16,
      paddingTop: 16,
      rotationDegrees: 0,
      tileSize: 64,
    });
    setup("/settings?page=wallpaper");

    await waitFor(() =>
      expect(screen.getByLabelText("Public board URL")).toHaveValue(
        "https://www.pinterest.com/example/board/",
      ),
    );
    expect(mocks.invoke).not.toHaveBeenCalledWith("apply_pinterest_wallpaper", expect.anything());
  });

  it("retains failed wallpaper fields when a later queued edit saves", async () => {
    mocks.isTauri.mockReturnValue(true);
    let saved = await mocks.getPinterestWallpaperSettings();
    mocks.getPinterestWallpaperSettings.mockImplementation(async () => saved);
    let rejectFirst: ((error: Error) => void) | undefined;
    mocks.updatePinterestWallpaperSettings
      .mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            rejectFirst = reject;
          }),
      )
      .mockImplementation(async (input) => {
        saved = { ...saved, ...input };
        return saved;
      });
    const browser = userEvent.setup();
    setup("/settings?page=wallpaper");
    await browser.click(await screen.findByRole("radio", { name: "Overlapping stack" }));
    await waitFor(() => expect(rejectFirst).toBeDefined());
    await browser.click(screen.getByRole("radio", { name: "Fill the rectangular frame" }));
    await act(async () => rejectFirst?.(new Error("Offline")));
    await waitFor(() => expect(saved).toMatchObject({ layout: "stack", mosaicFit: "fill" }));
    expect(screen.getByRole("radio", { name: "Overlapping stack" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Fill the rectangular frame" })).toBeChecked();
    expect(mocks.updatePinterestWallpaperSettings).toHaveBeenLastCalledWith({
      layout: "stack",
      mosaicFit: "fill",
    });
  });

  it("refreshes the wallpaper preview for the new local planning day", async () => {
    mocks.isTauri.mockReturnValue(true);
    vi.useFakeTimers({ toFake: ["Date"] });
    const beforeMidnight = new Date("2026-10-11T23:59:59.900");
    vi.setSystemTime(beforeMidnight);
    const view = setup("/settings?page=wallpaper");
    try {
      await waitFor(() => expect(mocks.listPinterestPins).toHaveBeenCalledWith(12, "2026-10-11"));
      vi.setSystemTime(new Date("2026-10-12T00:00:00"));
      await waitFor(() => expect(mocks.listPinterestPins).toHaveBeenCalledWith(12, "2026-10-12"));
    } finally {
      view.unmount();
      vi.useRealTimers();
    }
  });

  it("previews, tunes, and applies a Pinterest desktop wallpaper", async () => {
    mocks.isTauri.mockReturnValue(true);
    let settings = {
      backgroundColor: "#ffffff",
      backgroundMode: "white" as const,
      boardUrl: "https://www.pinterest.com/example/mindset/",
      cornerRadius: 0,
      enabled: false,
      frameSpacing: 16,
      lastAppliedAt: "2026-07-10T12:00:00.000Z",
      layout: "grid" as const,
      mosaicFit: "preserve" as const,
      paddingBottom: 16,
      paddingEnd: 16,
      paddingLinked: true,
      paddingStart: 16,
      paddingTop: 16,
      rotationDegrees: 0,
      tileSize: 64,
    };
    const pins = Array.from({ length: 5 }, (_, index) => ({
      id: `pin-${index}`,
      imageUrl: `https://i.pinimg.com/736x/example-${index}.jpg`,
      title: null,
    }));
    mocks.getPinterestWallpaperSettings.mockImplementation(async () => settings);
    mocks.updatePinterestWallpaperSettings.mockImplementation(async (input) => {
      settings = { ...settings, ...input };
      return settings;
    });
    mocks.listPinterestPins.mockResolvedValue(pins);
    const browser = userEvent.setup();
    setup("/settings?page=wallpaper");

    const boardUrl = await screen.findByLabelText("Public board URL");
    fireEvent.blur(boardUrl);
    expect(mocks.updatePinterestWallpaperSettings).not.toHaveBeenCalled();
    fireEvent.change(boardUrl, { target: { value: "not a URL" } });
    fireEvent.blur(boardUrl);
    expect(boardUrl).not.toHaveAttribute("aria-invalid", "true");
    expect(mocks.updatePinterestWallpaperSettings).not.toHaveBeenCalled();
    await browser.click(screen.getByRole("button", { name: "Save board" }));
    expect(boardUrl).toHaveAttribute("aria-invalid", "true");
    expect(mocks.updatePinterestWallpaperSettings).not.toHaveBeenCalled();
    fireEvent.change(boardUrl, {
      target: { value: "https://www.pinterest.com/example/new-board/" },
    });
    await browser.click(screen.getByRole("button", { name: "Save board" }));
    await waitFor(() =>
      expect(mocks.updatePinterestWallpaperSettings).toHaveBeenCalledWith(
        expect.objectContaining({ boardUrl: expect.any(String) }),
        expect.anything(),
      ),
    );

    expect(screen.getAllByRole("slider").length).toBeGreaterThan(0);
    await browser.click(screen.getByRole("radio", { name: "Overlapping stack" }));
    await browser.click(screen.getByRole("radio", { name: "Tiled grid" }));
    await browser.click(screen.getByRole("radio", { name: "Fill the rectangular frame" }));
    await browser.click(screen.getByRole("radio", { name: "Color-matched backdrop" }));
    await browser.click(screen.getByRole("radio", { name: "Daily random backdrop" }));
    await browser.click(screen.getByRole("radio", { name: "Custom backdrop" }));
    const color = await screen.findByLabelText("Custom backdrop color");
    fireEvent.change(color, { target: { value: "#123456" } });
    fireEvent.blur(color);

    const size = screen.getByRole("slider", { name: "Image size" });
    const initialSize = size.getAttribute("aria-valuenow");
    size.focus();
    await browser.keyboard("{ArrowRight}");
    await waitFor(() => expect(size).not.toHaveAttribute("aria-valuenow", initialSize));
    await browser.keyboard("{ArrowLeft}");
    await waitFor(() => expect(size).toHaveAttribute("aria-valuenow", initialSize));

    for (const slider of screen.getAllByRole("slider")) {
      slider.focus();
      await browser.keyboard("{ArrowRight}");
    }

    await browser.click(screen.getByRole("switch", { name: "Link edge padding" }));
    for (const slider of screen.getAllByRole("slider").slice(-4)) {
      slider.focus();
      await browser.keyboard("{ArrowRight}");
    }
    await browser.click(screen.getByRole("switch", { name: "Link edge padding" }));
    await browser.click(screen.getByRole("switch", { name: "Show desktop safe areas" }));

    await waitFor(() =>
      expect(
        screen.getByRole("img", { name: "Wallpaper rendered for your display" }),
      ).toHaveAttribute("src", "data:image/png;base64,dGVzdA=="),
    );
    expect(mocks.invoke).toHaveBeenCalledWith(
      "preview_pinterest_wallpaper",
      expect.objectContaining({
        request: expect.objectContaining({ imageUrls: pins.map((pin) => pin.imageUrl) }),
      }),
    );

    await browser.keyboard("{Escape}");
    await browser.click(screen.getByRole("switch", { name: "Refresh every day" }));
    await waitFor(() =>
      expect(mocks.updatePinterestWallpaperSettings).toHaveBeenCalledWith({ enabled: true }),
    );
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Refresh wallpaper" })).toBeEnabled(),
    );
    await browser.click(screen.getByRole("button", { name: "Refresh wallpaper" }));
    expect(mocks.recordPinterestWallpaperApplied).not.toHaveBeenCalled();
    await browser.click(screen.getByRole("button", { name: "Cancel" }));
    expect(mocks.recordPinterestWallpaperApplied).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Refresh wallpaper" })).toBeEnabled(),
    );
    await browser.click(screen.getByRole("button", { name: "Refresh wallpaper" }));
    await browser.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(mocks.recordPinterestWallpaperApplied).toHaveBeenCalled());
    expect(mocks.invoke).toHaveBeenCalledWith(
      "apply_pinterest_wallpaper",
      expect.objectContaining({
        boardLabel: "New Board",
        imageUrls: pins.map((pin) => pin.imageUrl),
      }),
    );
  }, 10_000);

  it("verifies, displays, and disconnects agent texting", async () => {
    mocks.getTextingConnection
      .mockResolvedValueOnce({
        consentEpoch: 0,
        country: null,
        id: null,
        maskedPhoneNumber: null,
        providerReady: true,
        senderPhoneNumber: "+18885550100",
        state: null,
        verifiedAt: null,
      })
      .mockResolvedValue({
        consentEpoch: 1,
        country: "US",
        id,
        maskedPhoneNumber: "••• ••• 0123",
        providerReady: true,
        senderPhoneNumber: "+18885550100",
        state: "active",
        verifiedAt: now,
      });
    const browser = userEvent.setup();
    setup("/settings?page=texting");
    expect(
      await screen.findByRole("heading", { name: "Optional SMS", level: 2 }),
    ).toBeInTheDocument();
    await browser.click(await screen.findByRole("button", { name: "Edit Phone" }));
    await browser.click(screen.getByRole("button", { name: "Country" }));
    await browser.click(screen.getByRole("menuitemradio", { name: "United States" }));
    await browser.type(screen.getByRole("textbox", { name: "Phone" }), "+1 212 555 0123");
    await browser.click(screen.getByRole("switch", { name: "Allow agent text messages" }));
    await browser.click(screen.getByRole("button", { name: "Send verification code" }));
    await browser.type(await screen.findByLabelText("Verification code"), "123456");
    await browser.click(screen.getByRole("button", { name: "Verify and connect" }));
    expect(await screen.findByText(/Connected/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit Phone" })).toHaveTextContent("0123");
    await browser.click(screen.getByRole("button", { name: "Disconnect number" }));
    await waitFor(() => expect(mocks.disconnectTexting).toHaveBeenCalled());
  });
  it("keeps the mobile account session after logout fails and resets it after a successful retry", async () => {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: vi.fn().mockReturnValue({
        addEventListener: vi.fn(),
        addListener: vi.fn(),
        matches: true,
        media: "(max-width: 900px)",
        removeEventListener: vi.fn(),
        removeListener: vi.fn(),
      }),
    });
    mocks.isTauri.mockReturnValue(true);
    mocks.logout.mockRejectedValueOnce(new Error("private logout failure"));
    const browser = userEvent.setup();
    const view = setup("/settings?page=goals");
    const resetQueries = vi.spyOn(view.queryClient, "resetQueries");
    await screen.findByRole("heading", { name: "Goals" });
    const session = view.queryClient.getQueryData(["me"]);
    expect(session).toBeDefined();

    await browser.click(
      within(screen.getByRole("navigation", { name: "Workspace sections" })).getByRole("link", {
        name: "account",
      }),
    );
    fireEvent.click(screen.getByRole("link", { name: "Security & Access" }));
    await browser.click(await screen.findByRole("button", { name: "Log out" }));
    await browser.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Log out" }),
    );

    expect(await screen.findByText("Couldn’t log out. Try again.")).toBeInTheDocument();
    expect(mocks.logout).toHaveBeenCalledTimes(1);
    expect(resetQueries).not.toHaveBeenCalled();
    expect(view.queryClient.getQueryData(["me"])).toEqual(session);
    expect(view.location.value).toBe("/settings?page=security");
    expect(screen.queryByRole("heading", { name: "Login" })).not.toBeInTheDocument();
    expect(screen.queryByText("private logout failure")).not.toBeInTheDocument();

    mocks.logout.mockImplementationOnce(async () => {
      mocks.getMe.mockRejectedValue(new Error("unauthorized"));
    });
    await browser.click(screen.getByRole("button", { name: "Log out" }));
    await browser.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Log out" }),
    );

    expect(await screen.findByRole("heading", { name: "Login" })).toBeInTheDocument();
    expect(mocks.logout).toHaveBeenCalledTimes(2);
    expect(resetQueries).toHaveBeenCalledOnce();
    expect(
      screen.queryByRole("navigation", { name: "Workspace sections" }),
    ).not.toBeInTheDocument();
  });
  it.each(["login", "recovery"] as const)(
    "explains domain-invalid email on the %s form and clears the correction after editing",
    async (mode) => {
      mocks.getMe.mockRejectedValueOnce(new Error("unauthorized"));
      const browser = userEvent.setup();
      setup();
      await screen.findByRole("heading", { name: "Login" });
      if (mode === "recovery") {
        await browser.click(screen.getByRole("button", { name: "Forgot?" }));
        mocks.requestPasswordReset.mockRejectedValueOnce(new Error("private recovery error"));
      } else {
        await browser.type(screen.getByLabelText("Password"), "LocalTestOnly123!");
      }
      const email = screen.getByLabelText("Email");
      await browser.type(email, "sam@localhost");
      expect((email as HTMLInputElement).validity.valid).toBe(true);
      const submit = screen.getByRole("button", {
        name: mode === "login" ? "Log in" : "Send reset link",
      });
      await browser.click(submit);
      expect(email).toHaveAttribute("aria-invalid", "true");
      expect(email).toHaveAccessibleDescription(
        "Enter an email address in the format name@example.com.",
      );
      expect(email).toHaveFocus();
      expect(mocks.login).not.toHaveBeenCalled();
      expect(mocks.requestPasswordReset).not.toHaveBeenCalled();

      await browser.clear(email);
      await browser.type(email, "sam@example.com");
      expect(email).not.toHaveAttribute("aria-invalid", "true");
      await browser.click(submit);
      if (mode === "recovery") {
        expect(
          await screen.findByText(/Couldn’t confirm whether we could send a password reset link/),
        ).toBeInTheDocument();
        expect(email).toHaveValue("sam@example.com");
        expect(screen.queryByText("private recovery error")).not.toBeInTheDocument();
        await browser.click(submit);
        await findToast(/password-reset link is on its way/);
        expectNoInlineResult(/password-reset link is on its way/);
        expect(mocks.requestPasswordReset).toHaveBeenCalledTimes(2);
      } else {
        await waitFor(() =>
          expect(mocks.login).toHaveBeenCalledWith({
            email: "sam@example.com",
            password: "LocalTestOnly123!",
          }),
        );
      }
    },
  );

  it("corrects registration name and password fields before preserving a failed account creation for retry", async () => {
    mocks.getMe.mockRejectedValueOnce(new Error("unauthorized"));
    mocks.register
      .mockRejectedValueOnce(new Error("private registration error"))
      .mockResolvedValue(user);
    const browser = userEvent.setup();
    setup();
    await browser.click(
      await screen.findByRole("button", { name: "Have an invite? Create an account" }),
    );
    await browser.type(screen.getByLabelText("Invite code"), "ABCD2345");
    const name = screen.getByLabelText("Name");
    await browser.type(name, "   ");
    await screen.findByText("Invitation accepted.");
    await browser.type(screen.getByLabelText("Email"), "sam@example.com");
    const password = screen.getByLabelText("Password");
    const confirmation = screen.getByLabelText("Confirm password");
    await browser.type(password, "weak");
    await browser.type(confirmation, "DifferentStrong123!");
    await browser.click(screen.getByRole("button", { name: "Create account" }));

    expect(name).toHaveAttribute("aria-invalid", "true");
    expect(name).toHaveAccessibleDescription("Enter your name.");
    expect(password).toHaveAttribute("aria-invalid", "true");
    expect(password).toHaveAccessibleDescription("Meet each password requirement shown below.");
    expect(confirmation).toHaveAttribute("aria-invalid", "true");
    expect(confirmation).toHaveAccessibleDescription("Passwords must match.");
    expect(mocks.register).not.toHaveBeenCalled();

    await browser.clear(name);
    await browser.type(name, "Sam Rivera");
    await browser.clear(password);
    await browser.type(password, "LocalTestOnly123!");
    await browser.clear(confirmation);
    await browser.type(confirmation, "LocalTestOnly123!");
    expect(name).not.toHaveAttribute("aria-invalid", "true");
    expect(password).not.toHaveAttribute("aria-invalid", "true");
    expect(confirmation).not.toHaveAttribute("aria-invalid", "true");
    await browser.click(screen.getByRole("button", { name: "Create account" }));
    expect(
      await screen.findByText(/Couldn’t confirm whether we could create your account/),
    ).toBeInTheDocument();
    expect(name).toHaveValue("Sam Rivera");
    expect(password).toHaveValue("LocalTestOnly123!");
    expect(screen.queryByText("private registration error")).not.toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByRole("heading", { name: "up next" })).toBeInTheDocument();
    expect(mocks.register).toHaveBeenCalledTimes(2);
  });

  it("corrects weak and mismatched reset passwords without submitting an invalid reset", async () => {
    window.history.replaceState({}, "", "/?resetPassword=reset-token");
    mocks.getMe.mockRejectedValueOnce(new Error("unauthorized"));
    const browser = userEvent.setup();
    setup("/?resetPassword=reset-token");
    const password = await screen.findByLabelText("New password");
    const confirmation = screen.getByLabelText("Confirm password");
    await browser.type(password, "weak");
    await browser.type(confirmation, "DifferentStrong123!");
    await browser.click(screen.getByRole("button", { name: "Reset password" }));
    expect(password).toHaveAccessibleDescription("Meet each password requirement shown below.");
    expect(confirmation).toHaveAccessibleDescription("Passwords must match.");
    expect(mocks.resetPassword).not.toHaveBeenCalled();

    await browser.clear(password);
    await browser.type(password, "LocalTestOnly123!");
    await browser.clear(confirmation);
    await browser.type(confirmation, "LocalTestOnly123!");
    expect(password).not.toHaveAttribute("aria-invalid", "true");
    expect(confirmation).not.toHaveAttribute("aria-invalid", "true");
    await browser.click(screen.getByRole("button", { name: "Reset password" }));
    await findToast("Password reset");
    expectNoInlineResult(/password has been reset/);
    expect(mocks.resetPassword).toHaveBeenCalledOnce();
    window.history.replaceState({}, "", "/");
  });
});
