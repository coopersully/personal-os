// @vitest-environment jsdom
// Registers the module mocks before any app module loads.
import "./app.test-support.js";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { findToast, mocks, setup, user } from "./app.test-support.js";

// Whole-app renders under coverage instrumentation need more than the default five seconds.
vi.setConfig({ testTimeout: 20_000 });

describe("password reset dialog", () => {
  it("shows a pending send and closes when dismissed", async () => {
    mocks.requestPasswordReset.mockReturnValue(new Promise(() => {}));
    const browser = userEvent.setup();
    setup("/settings?page=security");
    await browser.click(
      await screen.findByRole("button", { name: "Edit Password" }, { timeout: 5_000 }),
    );
    const dialog = screen.getByRole("dialog", { name: "Change password" });
    await browser.click(within(dialog).getByRole("button", { name: "Send link" }));
    expect(await within(dialog).findByRole("button", { name: "Sending…" })).toBeDisabled();
    await browser.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "Change password" })).not.toBeInTheDocument(),
    );
  });
});

describe("daily defaults", () => {
  it("rejects a day start after the day end and saves a valid one", async () => {
    mocks.updateUser.mockImplementation(async (input) => ({ ...user, ...input }));
    const browser = userEvent.setup();
    setup("/settings?page=profile");
    const dayStart = await screen.findByRole("combobox", { name: "Day start" }, { timeout: 5_000 });
    await browser.clear(dayStart);
    await browser.type(dayStart, "6:00 PM");
    await browser.click(await screen.findByRole("option", { name: "6:00 PM" }));
    expect(await screen.findByText("Day start must be before day end.")).toBeInTheDocument();
    await findToast("Check the highlighted settings fields.");
    expect(mocks.updateUser).not.toHaveBeenCalled();

    await browser.clear(dayStart);
    await browser.type(dayStart, "8:00 AM");
    await browser.click(await screen.findByRole("option", { name: "8:00 AM" }));
    await waitFor(() =>
      expect(mocks.updateUser).toHaveBeenCalledWith({ workdayStartMinute: 8 * 60 }),
    );
  });
});

describe("home location", () => {
  it("restores the saved place when its name is typed again", async () => {
    mocks.getMe.mockResolvedValue({
      ...user,
      homeLocation: {
        label: "New York",
        coordinates: { latitude: 40.7, longitude: -74 },
        timezone: "America/New_York",
      },
    });
    const browser = userEvent.setup();
    setup("/settings?page=profile");
    const home = await screen.findByLabelText("Home", {}, { timeout: 5_000 });
    fireEvent.change(home, { target: { value: "New Yor" } });
    fireEvent.change(home, { target: { value: "New York" } });
    await browser.tab();
    // The saved place is still valid, so blurring does not clear or replace it.
    expect(mocks.updateUser).not.toHaveBeenCalledWith({ homeLocation: null });
    expect(home).toHaveValue("New York");
  });
});

describe("invitations", () => {
  it("keeps the invitation dialog open while creating and closes it afterwards", async () => {
    mocks.getMe.mockResolvedValue({ ...user, canManageInvitations: true });
    mocks.listInvitations.mockResolvedValue([]);
    let finish: ((value: unknown) => void) | undefined;
    mocks.createInvitation.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const browser = userEvent.setup();
    setup("/settings?page=security&subpage=invitations");
    await browser.click(
      await screen.findByRole("button", { name: "New invitation" }, { timeout: 5_000 }),
    );
    await browser.click(screen.getByRole("button", { name: "Create invitation" }));
    await browser.keyboard("{Escape}");
    expect(screen.getByRole("button", { name: "Creating invitation…" })).toBeInTheDocument();
    finish?.({
      code: "invite-code",
      invitation: {
        createdAt: "2026-07-13T12:00:00.000Z",
        createdBy: user.id,
        email: null,
        expiresAt: "2026-07-27T12:00:00.000Z",
        id: "99999999-9999-4999-8999-999999999999",
        redeemedAt: null,
        redeemedBy: null,
      },
    });
    expect(await screen.findByText("Invitation ready")).toBeInTheDocument();
  });

  it("leaves the code on screen when the clipboard is unavailable", async () => {
    mocks.getMe.mockResolvedValue({ ...user, canManageInvitations: true });
    mocks.listInvitations.mockResolvedValue([]);
    // userEvent installs its own clipboard, so remove it after setting up the session.
    const browser = userEvent.setup();
    const clipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
    try {
      setup("/settings?page=security&subpage=invitations");
      await browser.click(
        await screen.findByRole("button", { name: "New invitation" }, { timeout: 5_000 }),
      );
      await browser.click(screen.getByRole("button", { name: "Create invitation" }));
      expect(await screen.findByText("Invitation ready")).toBeInTheDocument();
      await browser.click(screen.getByRole("button", { name: "Copy code" }));
      expect(screen.queryByText("Invitation copied.")).not.toBeInTheDocument();
    } finally {
      if (clipboard) Object.defineProperty(navigator, "clipboard", clipboard);
      else Reflect.deleteProperty(navigator, "clipboard");
    }
  });
});
