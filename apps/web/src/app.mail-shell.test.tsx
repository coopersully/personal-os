// @vitest-environment jsdom
// Registers the module mocks before any app module loads.
import "./app.test-support.js";
import { ApiClientError } from "@personal-os/api-client";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { findToast, mocks, now, secondId, setup, thirdId } from "./app.test-support.js";

// Whole-app renders under coverage instrumentation need more than the default five seconds.
vi.setConfig({ testTimeout: 20_000 });

const newsletterListId = "55555555-5555-4555-8555-555555555555";
const receiptsListId = "66666666-6666-4666-8666-666666666666";
const disabledListId = "77777777-7777-4777-8777-777777777777";
const workAccountId = "88888888-8888-4888-8888-888888888888";

function managedList(id: string, title: string, kind: string, enabled: boolean) {
  return {
    id,
    title,
    kind,
    enabled,
    description: "",
    retention: "30_days",
    read: true,
    updatedAt: now,
    expiresAt: null,
    messages: [],
  };
}

function useGlass() {
  vi.stubGlobal("webkit", { messageHandlers: { nohmiGlass: { postMessage: vi.fn() } } });
}

function twoMailAccounts() {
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
    },
    {
      id: workAccountId,
      calendarEnabled: false,
      provider: "imap",
      label: "",
      email: "work@example.com",
      syncStatus: "idle",
      syncError: null,
      lastSyncedAt: now,
      mailEnabled: true,
    },
  ]);
}

describe("Mac Mail filter bubbles", () => {
  it("filters Mail to one managed list and clears back to every inbox", async () => {
    useGlass();
    mocks.getManagedMailState.mockResolvedValue({
      profile: { setupComplete: true },
      decisions: [],
      lists: [
        managedList(newsletterListId, "Newsletters", "custom", false),
        managedList(receiptsListId, "Receipts", "needs_action", true),
        managedList(disabledListId, "Hidden waiting", "waiting", false),
      ],
    });
    const browser = userEvent.setup();
    const view = setup(`/mail?managed=lists&list=${newsletterListId}`);
    const bubble = await screen.findByRole(
      "button",
      { name: "List: Newsletters" },
      {
        timeout: 5_000,
      },
    );
    await browser.click(bubble);
    const options = await screen.findByRole("listbox", { name: "List" });
    // Disabled system lists stay out of the filter; disabled custom lists remain selectable.
    expect(within(options).queryByRole("option", { name: /Hidden waiting/ })).toBeNull();
    await browser.click(within(options).getByRole("option", { name: /Receipts/ }));
    await waitFor(() => expect(view.location.value).toContain(`list=${receiptsListId}`));
    expect(view.location.value).toContain("managed=lists");

    await browser.click(await screen.findByRole("button", { name: "List: Receipts" }));
    await browser.click(
      within(await screen.findByRole("listbox", { name: "List" })).getByRole("option", {
        name: /All/,
      }),
    );
    await waitFor(() => expect(view.location.value).not.toContain("managed=lists"));
    expect(view.location.value).not.toContain("list=");
  });

  it("searches inboxes and restores a hidden account", async () => {
    useGlass();
    twoMailAccounts();
    const browser = userEvent.setup();
    const view = setup(`/mail?account=${secondId}`);
    const inboxes = await screen.findByRole(
      "button",
      { name: /^Inboxes, 1 of 2 mail accounts/ },
      { timeout: 5_000 },
    );
    await browser.click(inboxes);
    const search = await screen
      .findByRole("searchbox", { name: "Search inboxes" })
      .catch(() => screen.findByLabelText("Search inboxes"));
    await browser.type(search, "nobody-matches");
    expect(await screen.findByText("No matching inboxes")).toBeInTheDocument();
    await browser.clear(search);
    await browser.click(await screen.findByRole("switch", { name: "Show work@example.com" }));
    // Showing every inbox again drops the explicit account filter.
    await waitFor(() => expect(view.location.value).not.toContain("account="));
  });

  it("marks the Mac inbox bubble when an account needs attention", async () => {
    useGlass();
    mocks.listConnectors.mockResolvedValue([
      {
        id: thirdId,
        calendarEnabled: false,
        provider: "google",
        label: "Broken Google",
        email: "broken@example.com",
        syncStatus: "error",
        syncError: "Authorization expired",
        lastSyncedAt: null,
        mailEnabled: true,
      },
    ]);
    setup("/mail");
    expect(
      await screen.findByTitle("Inboxes · Check connection", {}, { timeout: 5_000 }),
    ).toBeInTheDocument();
  });
});

describe("Mail sync", () => {
  it("summarizes a sync where every account needs another attempt", async () => {
    twoMailAccounts();
    mocks.syncConnector.mockImplementation(async (accountId: string) => {
      if (accountId === secondId)
        throw new ApiClientError({ status: 401, code: "unauthorized", message: "Sign in again" });
      throw new Error("Provider unavailable");
    });
    const browser = userEvent.setup();
    setup("/mail");
    const appBar = await screen.findByRole("navigation", { name: "Top navigation" });
    const syncButton = await within(appBar).findByRole("button", {
      name: "Sync all mail accounts",
    });
    await waitFor(() => expect(syncButton).toBeEnabled());
    await browser.click(syncButton);
    await findToast(
      "0 of 2 mail accounts synced. 0 will continue automatically. 2 accounts need another attempt.",
    );
    expect(mocks.syncConnector).toHaveBeenCalledWith(secondId);
    expect(mocks.syncConnector).toHaveBeenCalledWith(workAccountId);
    expect(
      await within(appBar).findByRole("button", { name: "Retry failed mail accounts" }),
    ).toBeInTheDocument();
  });

  it("reports when the next automatic mail sync is due", async () => {
    mocks.listConnectors.mockResolvedValue([
      {
        id: secondId,
        calendarEnabled: false,
        provider: "google",
        label: "Google",
        email: "test@example.com",
        syncStatus: "idle",
        syncError: null,
        lastSyncedAt: null,
        nextSyncAt: "2026-07-13T12:30:00.000Z",
        mailEnabled: true,
      },
    ]);
    const browser = userEvent.setup();
    setup("/mail");
    const appBar = await screen.findByRole("navigation", { name: "Top navigation" });
    const syncButton = await within(appBar).findByRole("button", {
      name: "Sync all mail accounts",
    });
    await waitFor(() => expect(syncButton).toBeEnabled());
    await browser.hover(syncButton);
    expect((await screen.findAllByText("Not synced yet")).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/^Next /).length).toBeGreaterThan(0);
  });
});
