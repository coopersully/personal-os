// @vitest-environment jsdom
import { workspaceAccess } from "@personal-os/client-features/navigation";
import "@testing-library/jest-dom/vitest";
import type { User } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { WorkspaceAccessProvider } from "@/navigation/access";
import { SetupPage } from "./page.js";

const api = vi.hoisted(() => ({
  connectICloud: vi.fn(),
  getFinanceOverview: vi.fn(),
  getGoogleAuthorizationUrl: vi.fn(),
  getMe: vi.fn(),
  listConnectors: vi.fn(),
  resendEmailVerification: vi.fn(),
  updateAccountSetup: vi.fn(),
}));
vi.mock("../../api.js", () => ({ api, errorMessage: (error: Error) => error.message }));
vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => false }));
vi.mock("sonner", () => ({
  toast: { dismiss: vi.fn(), error: vi.fn(), loading: vi.fn(), success: vi.fn() },
}));

const now = "2026-10-01T12:00:00.000Z";
const id = "11111111-1111-4111-8111-111111111111";
function makeUser(setup: Partial<User["setup"]>, overrides: Partial<User> = {}): User {
  return {
    accentColor: "#c7d23c",
    emailVerified: true,
    id,
    setup: {
      completedAt: null,
      currentStep: "welcome",
      dismissedAt: null,
      selectedWorkspaces: ["mail"],
      startedAt: now,
      status: "in_progress",
      ...setup,
    },
    displayName: "Test User",
    email: "test@example.com",
    theme: "system",
    planningTimezone: "UTC",
    homeLocation: null,
    workdayStartMinute: 540,
    workdayEndMinute: 1020,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  } as User;
}
const account = (
  provider: "google" | "icloud",
  idValue: string,
  calendarEnabled: boolean,
  mailEnabled: boolean,
  email: string | null,
) => ({
  id: idValue,
  provider,
  label: `${provider} label`,
  email,
  calendarEnabled,
  mailEnabled,
  syncStatus: "idle",
  syncError: null,
  lastSyncedAt: now,
});

function Where() {
  const location = useLocation();
  return <output aria-label="location">{`${location.pathname}${location.search}`}</output>;
}

function renderSetup(user: User, path = "/setup") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(["me"], user);
  const view = render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route
            path="/setup"
            element={
              <WorkspaceAccessProvider value={workspaceAccess(user)}>
                <SetupPage user={user} />
              </WorkspaceAccessProvider>
            }
          />
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { browser: userEvent.setup(), client, view };
}

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  api.listConnectors.mockResolvedValue([]);
});

describe("SetupPage", () => {
  it("takes a Finances-only account past the workspace choice and into Finances", async () => {
    const limited = (currentStep: User["setup"]["currentStep"]) =>
      makeUser({ currentStep, selectedWorkspaces: ["finances"] }, { workspaces: ["finances"] });
    api.updateAccountSetup.mockResolvedValue(limited("finances"));
    const { browser, view } = renderSetup(limited("welcome"));
    await browser.click(await screen.findByRole("button", { name: /continue|get started/i }));
    await waitFor(() =>
      expect(api.updateAccountSetup).toHaveBeenCalledWith(
        {
          action: "progress",
          currentStep: "finances",
          selectedWorkspaces: ["finances"],
        },
        expect.anything(),
      ),
    );
    view.unmount();
    renderSetup(limited("ready"));
    expect(await screen.findByRole("button", { name: "open finances" })).toBeInTheDocument();
    expect(api.listConnectors).not.toHaveBeenCalled();
  });

  it("starts a Finances-only account over when an older app saved another workspace's step", async () => {
    renderSetup(
      makeUser(
        { currentStep: "google", selectedWorkspaces: ["mail", "finances"] },
        { workspaces: ["finances"] },
      ),
    );
    expect(await screen.findByRole("heading", { name: /^hi, /i })).toBeInTheDocument();
    expect(api.listConnectors).not.toHaveBeenCalled();
  });

  it("describes each Google account by its enabled services or as connected", async () => {
    api.listConnectors.mockResolvedValue([
      account("google", "g1", false, true, null),
      account("google", "g2", false, false, "plain@example.com"),
      account("icloud", "a1", true, false, "apple@example.com"),
    ]);
    renderSetup(makeUser({ currentStep: "google" }));
    expect(await screen.findByText("Mail")).toBeInTheDocument();
    expect(screen.getByText("Connected")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add another Google account" })).toBeInTheDocument();
  });

  it("requests Google authorization for Mail only when Calendar is not selected", async () => {
    api.getGoogleAuthorizationUrl.mockRejectedValue(new Error("Google offline"));
    const { browser } = renderSetup(makeUser({ currentStep: "google" }));
    await browser.click(await screen.findByRole("button", { name: "Add a Google account" }));
    await browser.click(screen.getByRole("button", { name: "Connect Google" }));
    await waitFor(() =>
      expect(api.getGoogleAuthorizationUrl).toHaveBeenCalledWith({
        returnTo: "/setup",
        services: ["mail"],
      }),
    );
  });

  it("describes each Apple account by its enabled services or as connected", async () => {
    api.listConnectors.mockResolvedValue([
      account("icloud", "a1", false, true, null),
      account("icloud", "a2", false, false, "apple@example.com"),
    ]);
    renderSetup(makeUser({ currentStep: "icloud" }));
    expect(await screen.findByText("Mail")).toBeInTheDocument();
    expect(screen.getByText("Connected")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add another Apple account" })).toBeInTheDocument();
  });

  it("summarises a setup with no workspaces as the local workspace", () => {
    renderSetup(makeUser({ currentStep: "ready", selectedWorkspaces: [] }));
    expect(screen.getByText("Local workspace")).toBeInTheDocument();
    expect(screen.getByText("None yet—you can connect them later")).toBeInTheDocument();
  });

  it("shows a pending resend and returns from email verification to workspaces", async () => {
    api.resendEmailVerification.mockReturnValue(new Promise(() => {}));
    api.updateAccountSetup.mockResolvedValue(makeUser({ currentStep: "workspaces" }));
    const { browser } = renderSetup(
      makeUser({ currentStep: "verify_email" }, { emailVerified: false }),
    );
    await browser.click(screen.getByRole("button", { name: "Send another email" }));
    expect(await screen.findByRole("button", { name: "Sending" })).toBeDisabled();
    await browser.click(screen.getByRole("button", { name: "Back" }));
    await waitFor(() =>
      expect(api.updateAccountSetup).toHaveBeenCalledWith(
        expect.objectContaining({ action: "progress", currentStep: "workspaces" }),
        expect.anything(),
      ),
    );
  });

  it("resumes a saved replay step and exits back to setup settings without dismissing", async () => {
    sessionStorage.setItem(`nohmi.setup-replay.${id}`, "workspaces");
    const { browser } = renderSetup(
      makeUser({ currentStep: "ready", status: "complete", completedAt: now }),
    );
    expect(
      await screen.findByRole("heading", { name: "What should nohmi help with?" }),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "exit setup" }));
    expect(await screen.findByLabelText("location")).toHaveTextContent(
      "/settings?page=profile&subpage=setup",
    );
    expect(api.updateAccountSetup).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(`nohmi.setup-replay.${id}`)).toBeNull();
  });

  it("restarts a replay at welcome when the saved step no longer applies", async () => {
    sessionStorage.setItem(`nohmi.setup-replay.${id}`, "finances");
    renderSetup(makeUser({ currentStep: "ready", status: "dismissed", dismissedAt: now }));
    expect(await screen.findByRole("heading", { name: "Hi, Test." })).toBeInTheDocument();
  });

  it("saves replayed preferences when finishing and returns to setup settings", async () => {
    sessionStorage.setItem(`nohmi.setup-replay.${id}`, "ready");
    const user = makeUser({
      currentStep: "ready",
      status: "complete",
      completedAt: now,
      selectedWorkspaces: ["tasks"],
    });
    api.updateAccountSetup.mockResolvedValue(user);
    const { browser } = renderSetup(user);
    await browser.click(await screen.findByRole("button", { name: "open today" }));
    await waitFor(() =>
      expect(api.updateAccountSetup).toHaveBeenCalledWith(
        { action: "preferences", selectedWorkspaces: ["tasks"] },
        expect.anything(),
      ),
    );
    expect(await screen.findByLabelText("location")).toHaveTextContent(
      "/settings?page=profile&subpage=setup",
    );
  });

  it("requests Google Calendar only and describes Apple calendar accounts", async () => {
    api.getGoogleAuthorizationUrl.mockRejectedValue(new Error("Google offline"));
    api.listConnectors.mockResolvedValue([
      account("icloud", "a1", true, true, "apple@example.com"),
    ]);
    const { browser, view } = renderSetup(
      makeUser({ currentStep: "google", selectedWorkspaces: ["calendar"] }),
    );
    await browser.click(await screen.findByRole("button", { name: "Add a Google account" }));
    await browser.click(screen.getByRole("button", { name: "Connect Google" }));
    await waitFor(() =>
      expect(api.getGoogleAuthorizationUrl).toHaveBeenCalledWith({
        returnTo: "/setup",
        services: ["calendar"],
      }),
    );
    view.unmount();
    renderSetup(makeUser({ currentStep: "icloud", selectedWorkspaces: ["calendar"] }));
    expect(await screen.findByText("Calendar · Mail")).toBeInTheDocument();
  });

  it("scrolls back to the top when a step opens below the fold", () => {
    const scrollTo = vi.fn();
    vi.stubGlobal("scrollTo", scrollTo);
    window.scrollY = 120;
    try {
      renderSetup(makeUser({ currentStep: "welcome" }));
      expect(scrollTo).toHaveBeenCalledWith({ behavior: "auto", left: 0, top: 0 });
    } finally {
      window.scrollY = 0;
      vi.unstubAllGlobals();
    }
  });
});
