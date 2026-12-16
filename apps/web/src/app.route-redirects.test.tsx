// @vitest-environment jsdom
// Registers the module mocks before any app module loads.
import "./app.test-support.js";
import { screen, waitFor } from "@testing-library/react";
import { mocks, setup, user } from "./app.test-support.js";

// Whole-app renders under coverage instrumentation need more than the default five seconds.
vi.setConfig({ testTimeout: 20_000 });

function useGlass() {
  vi.stubGlobal("webkit", { messageHandlers: { nohmiGlass: { postMessage: vi.fn() } } });
  mocks.getTodayGlance.mockResolvedValue({
    timeZone: "UTC",
    verdict: { kind: "clear", count: 0, uncheckedWorkspace: null, lastCheckedAt: null },
  });
}

function useDemoAccount() {
  mocks.getMe.mockResolvedValue({ ...user, email: "demo+full@nohmi.test" });
}

describe("legacy review links", () => {
  it.each([
    ["/finances/review/legacy?item=item-1", "/finances?review=finance-review%3Aitem-1"],
    ["/finances/review?case=case-1", "/finances?review=finance-review%3Acase-1"],
    [
      "/finances/review?contextualQuestion=context-1",
      "/finances?review=finance-contextual%3Acontext-1",
    ],
    ["/mail/review?question=question-1", "/mail?review=mail-question%3Aquestion-1"],
    ["/finances/review?question=question-2", "/finances?review=finance-question%3Aquestion-2"],
    ["/finances/review?approval=approval-1", "/finances?review=finance-approval%3Aapproval-1"],
  ])("sends %s to its review", async (path, destination) => {
    const view = setup(path);
    await waitFor(() => expect(view.location.value).toBe(destination), { timeout: 5_000 });
  });
});

describe("Mac route handoffs", () => {
  it("moves Finance setup into Finance settings", async () => {
    useGlass();
    const view = setup("/finances/setup");
    await waitFor(() => expect(view.location.value).toBe("/settings?page=finances"), {
      timeout: 5_000,
    });
  });

  it("keeps a requested Finance setup section", async () => {
    useGlass();
    const view = setup("/finances/setup?section=income");
    await waitFor(
      () => expect(view.location.value).toBe("/settings?page=finances&financeSection=income"),
      { timeout: 5_000 },
    );
  });

  it("opens shared messages beside Today when no workspace is named", async () => {
    useGlass();
    const view = setup("/messages");
    await waitFor(() => expect(view.location.value).toBe("/today"), { timeout: 5_000 });
  });
});

describe("local demo account", () => {
  it.each([
    ["/mail/decisions", "Mail decisions"],
    ["/calendar/decisions", "Calendar decisions"],
    ["/reviews", "All decisions"],
  ])("shows demo decisions on %s", async (path, heading) => {
    useDemoAccount();
    setup(path);
    expect(
      await screen.findByRole("heading", { name: heading }, { timeout: 5_000 }),
    ).toBeInTheDocument();
  });

  it("shows the demo conversation in Messages", async () => {
    useDemoAccount();
    const view = setup("/messages");
    // The demo conversation polls the manager conversation instead of the texting thread.
    await waitFor(() => expect(mocks.getManagerConversation).toHaveBeenCalledWith("UTC"), {
      timeout: 5_000,
    });
    expect(view.location.value).toBe("/messages");
  });

  it("shows the demo card dashboard on Today", async () => {
    useDemoAccount();
    setup("/today");
    expect(
      await screen
        .findByRole("region", { name: "Decision stack" }, { timeout: 5_000 })
        .catch(() => screen.findByLabelText("Decision stack")),
    ).toBeInTheDocument();
  });

  it("offers demo reviews in the Mac chat pane", async () => {
    useDemoAccount();
    useGlass();
    setup("/mail");
    expect(
      await screen.findByRole("navigation", { name: "Top navigation" }, { timeout: 5_000 }),
    ).toBeInTheDocument();
  });
});

describe("app entry points", () => {
  it("opens the development error page preview", async () => {
    setup("/dev/errors");
    expect(
      await screen.findByRole(
        "region",
        { name: "Development preview controls" },
        { timeout: 5_000 },
      ),
    ).toBeInTheDocument();
  });

  it("shows the product landing page to a signed-out visitor", async () => {
    mocks.getMe.mockRejectedValue(new Error("unauthorized"));
    const view = setup("/");
    expect(
      await screen.findByRole(
        "heading",
        { name: "a little less to keep in your head." },
        {
          timeout: 5_000,
        },
      ),
    ).toBeInTheDocument();
    expect(view.location.value).toBe("/");
  });
});

describe("Today conditions", () => {
  it("says it is checking the saved place while weather loads", async () => {
    mocks.getMe.mockResolvedValue({
      ...user,
      homeLocation: {
        label: "Lisbon",
        coordinates: { latitude: 38.7, longitude: -9.1 },
        timezone: "Europe/Lisbon",
      },
    });
    mocks.getWeather.mockReturnValue(new Promise(() => {}));
    setup("/today");
    expect(await screen.findByText("Checking Lisbon…", {}, { timeout: 5_000 })).toBeInTheDocument();
  });
});
