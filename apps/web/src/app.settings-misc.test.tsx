// @vitest-environment jsdom
// Registers the module mocks before any app module loads.
import "./app.test-support.js";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { mocks, readRecovery, setup, user } from "./app.test-support.js";

// Whole-app renders under coverage instrumentation need more than the default five seconds.
vi.setConfig({ testTimeout: 20_000 });

function useGlass() {
  vi.stubGlobal("webkit", { messageHandlers: { nohmiGlass: { postMessage: vi.fn() } } });
  mocks.getTodayGlance.mockResolvedValue({
    timeZone: "UTC",
    verdict: { kind: "clear", count: 0, uncheckedWorkspace: null, lastCheckedAt: null },
  });
}

describe("Settings for invitation managers", () => {
  it("lists Invitations under Security & Access", async () => {
    mocks.getMe.mockResolvedValue({ ...user, canManageInvitations: true });
    setup("/settings?page=security");
    expect(
      await screen.findByRole(
        "heading",
        { name: "Security & Access", level: 1 },
        { timeout: 5_000 },
      ),
    ).toBeInTheDocument();
    expect(screen.getAllByText("Invitations").length).toBeGreaterThan(0);
  });
});

describe("desktop app settings", () => {
  it("shows the desktop panel instead of downloads inside the desktop app", async () => {
    mocks.isTauri.mockReturnValue(true);
    setup("/settings?page=desktop");
    expect(
      await screen.findByRole("heading", { name: "Desktop App", level: 1 }, { timeout: 5_000 }),
    ).toBeInTheDocument();
    // The installed app never offers its own download links.
    expect(screen.queryByRole("link", { name: /Download for/ })).not.toBeInTheDocument();
  });
});

describe("calendar sources", () => {
  it("explains when no calendar sources exist", async () => {
    mocks.listCalendars.mockResolvedValue([]);
    setup("/settings?page=calendar");
    expect(
      await screen.findByText("No calendar sources", {}, { timeout: 5_000 }),
    ).toBeInTheDocument();
  });

  it("offers recovery when calendar sources cannot load", async () => {
    mocks.listCalendars.mockRejectedValue(new Error("Calendars unavailable"));
    setup("/settings?page=calendar");
    expect(await readRecovery()).toBeInTheDocument();
  });

  it("offers recovery when connections cannot load", async () => {
    mocks.listConnectors.mockRejectedValue(new Error("Connections unavailable"));
    setup("/settings?page=connections");
    expect(await readRecovery()).toBeInTheDocument();
  });
});

describe("Mac calendar account filter", () => {
  it("searches calendars and toggles the first match from the keyboard", async () => {
    useGlass();
    const browser = userEvent.setup();
    setup("/calendar");
    await browser.click(
      await screen.findByRole("button", { name: /of 3 calendars/ }, { timeout: 5_000 }),
    );
    const search = await screen.findByLabelText("Search calendars");
    await browser.type(search, "nothing-like-this");
    expect(await screen.findByText("No matching calendars")).toBeInTheDocument();
    await browser.clear(search);
    await browser.type(search, "Personal");
    await browser.keyboard("{ArrowDown}");
    const toggle = screen.getByRole("switch");
    expect(toggle).toHaveFocus();
    search.focus();
    await browser.keyboard("{Enter}");
    await waitFor(() =>
      expect(mocks.setCalendarSelected).toHaveBeenCalledWith(expect.any(String), false),
    );
    await browser.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByLabelText("Search calendars")).not.toBeInTheDocument(),
    );
  });
});
