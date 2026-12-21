// @vitest-environment jsdom
import { ApiClientError } from "@personal-os/api-client";
import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { toast } from "sonner";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createAppQueryClient } from "../../lib/query-client.js";
import { SettingsFeedbackContext } from "../../lib/settings-feedback";

vi.mock("sonner", () => ({
  toast: { loading: vi.fn(), error: vi.fn(), dismiss: vi.fn(), success: vi.fn() },
}));
const mocks = vi.hoisted(() => ({ invoke: vi.fn(), desktop: true }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: mocks.invoke }));
vi.mock("./bridge.js", () => ({ isDesktop: () => mocks.desktop }));

import type { UpdateStatus } from "./update-bridge.js";
import { DesktopStartupGate, DesktopUpdates } from "./updates.js";

let status: UpdateStatus;
function mount(
  child: React.ReactNode,
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
) {
  return render(
    <QueryClientProvider client={client}>
      <SettingsFeedbackContext.Provider value={true}>{child}</SettingsFeedbackContext.Provider>
    </QueryClientProvider>,
  );
}
beforeEach(() => {
  vi.mocked(toast.error).mockClear();
  vi.mocked(toast.loading).mockClear();
  vi.mocked(toast.success).mockClear();
  mocks.desktop = true;
  status = {
    installedVersion: "0.1.0",
    availableVersion: null,
    phase: "checking",
    downloadedBytes: 0,
    totalBytes: null,
    checkedAt: null,
    error: null,
    startupBlocking: true,
  };
  mocks.invoke.mockReset().mockImplementation(async (command: string) => {
    if (command === "desktop_update_status") return { ...status };
    if (command === "desktop_update_open") status.startupBlocking = false;
  });
});
afterEach(cleanup);
function restartCalls() {
  return mocks.invoke.mock.calls.filter(([command]) => command === "desktop_update_restart");
}
function expectRestartToast(message: string, outcome: "error" | "success" = "error") {
  expect(toast.loading).toHaveBeenCalledExactlyOnceWith("Preparing to restart…", {
    id: expect.any(String),
  });
  const id = vi.mocked(toast.loading).mock.calls[0]?.[1]?.id;
  expect(toast[outcome]).toHaveBeenCalledExactlyOnceWith(message, expect.objectContaining({ id }));
  expect(screen.queryByText(message)).not.toBeInTheDocument();
  expect(screen.queryByText(/Preparing to restart|Installing update/)).not.toBeInTheDocument();
}
it("never mounts interactive content before startup resolves; escape opens safely", async () => {
  mount(
    <DesktopStartupGate>
      <input aria-label="Your work" />
    </DesktopStartupGate>,
  );
  expect(screen.queryByLabelText("Your work")).not.toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole("button", { name: "Open now" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Open now" }));
  expect(await screen.findByLabelText("Your work")).toBeInTheDocument();
  expect(mocks.invoke).toHaveBeenCalledWith("desktop_update_open");
});
it("blocks escape after installation has begun", async () => {
  status.phase = "installing";
  mount(<DesktopStartupGate>Work</DesktopStartupGate>);
  expect(await screen.findByText("Installing update and restarting")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Open now" })).toBeDisabled();
});
it("lets offline or unsupported builds open without an update", async () => {
  status.phase = "error";
  status.startupBlocking = false;
  mount(<DesktopStartupGate>Offline work</DesktopStartupGate>);
  expect(await screen.findByText("Offline work")).toBeInTheDocument();
});
it("does not invoke native commands on the web", () => {
  mocks.desktop = false;
  mount(<DesktopStartupGate>Web app</DesktopStartupGate>);
  expect(screen.getByText("Web app")).toBeInTheDocument();
  expect(mocks.invoke).not.toHaveBeenCalled();
});
it("shows progress and requires confirmation before restart", async () => {
  status = {
    ...status,
    phase: "ready",
    availableVersion: "0.2.0",
    startupBlocking: false,
    checkedAt: "2026-09-30T12:00:00Z",
  };
  mount(<DesktopUpdates />);
  expect(await screen.findByText("nohmi 0.2.0 is ready to install")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Restart to update" }));
  expect(screen.getByRole("dialog")).toBeInTheDocument();
  expect(restartCalls()).toHaveLength(0);
  fireEvent.click(
    within(screen.getByRole("dialog")).getByRole("button", { name: "Restart to update" }),
  );
  await waitFor(() =>
    expect(restartCalls()).toEqual([["desktop_update_restart", { expectedVersion: "0.2.0" }]]),
  );
});
it("reads local status and restarts offline without replaying confirmation on reconnect", async () => {
  const client = new QueryClient();
  const online = onlineManager.isOnline();
  status = { ...status, phase: "ready", availableVersion: "0.2.0", startupBlocking: false };
  onlineManager.setOnline(false);
  try {
    const view = mount(<DesktopUpdates />, client);
    fireEvent.click(await screen.findByRole("button", { name: "Restart to update" }));
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Restart to update" }),
    );
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expectRestartToast("Restart requested.", "success");
    expect(restartCalls()).toHaveLength(1);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    view.unmount();
    onlineManager.setOnline(true);
    await client.resumePausedMutations();
    expect(restartCalls()).toHaveLength(1);
  } finally {
    onlineManager.setOnline(online);
    client.clear();
  }
});
it("announces a missing ready version on Downloads without the settings provider", async () => {
  const client = new QueryClient();
  status = { ...status, phase: "ready", availableVersion: null, startupBlocking: false };
  render(
    <QueryClientProvider client={client}>
      <DesktopUpdates />
    </QueryClientProvider>,
  );
  await waitFor(() => expect(toast.error).toHaveBeenCalled());
  await act(async () => {
    await client.invalidateQueries({ queryKey: ["desktop-update-status"] });
  });
  expect(toast.error).toHaveBeenCalledExactlyOnceWith(
    "Couldn’t read desktop update status.",
    expect.objectContaining({ action: expect.anything() }),
  );
  expect(screen.queryByRole("button", { name: "Restart to update" })).not.toBeInTheDocument();
  expect(
    screen.queryByText(/Couldn’t read desktop update status|ready to install/),
  ).not.toBeInTheDocument();
});
it.each(["replaced", "unreadable", "missing", "blank", "no longer ready"])(
  "withdraws restart confirmation when the update is %s",
  async (change) => {
    status = { ...status, phase: "ready", availableVersion: "0.2.0", startupBlocking: false };
    const client = new QueryClient();
    mount(<DesktopUpdates />, client);
    fireEvent.click(await screen.findByRole("button", { name: "Restart to update" }));
    expect(screen.getByRole("dialog")).toBeVisible();
    if (change === "replaced") status.availableVersion = "0.3.0";
    else if (change === "missing") status.availableVersion = null;
    else if (change === "blank") status.availableVersion = "  ";
    else if (change === "no longer ready") status.phase = "current";
    else mocks.invoke.mockRejectedValueOnce(new Error("unavailable"));
    await act(async () => {
      await client.invalidateQueries({ queryKey: ["desktop-update-status"] });
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    if (change === "replaced") {
      expect(screen.getByText("nohmi 0.3.0 is ready to install")).toBeVisible();
      expect(screen.getByRole("button", { name: "Restart to update" })).toBeEnabled();
    } else {
      expect(screen.queryByText(/ready to install/)).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Restart to update" })).not.toBeInTheDocument();
      if (change !== "no longer ready") expect(toast.error).toHaveBeenCalled();
    }
    expect(restartCalls()).toHaveLength(0);
  },
);
it.each(["replaced", "missing", "unreadable", "no longer ready", "native mismatch"])(
  "requires fresh confirmation when the update is %s at install time",
  async (change) => {
    status = { ...status, phase: "ready", availableVersion: "0.2.0", startupBlocking: false };
    mount(<DesktopUpdates />);
    fireEvent.click(await screen.findByRole("button", { name: "Restart to update" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("Save your work before restarting to install nohmi 0.2.0");
    if (change === "replaced") status.availableVersion = "0.3.0";
    else if (change === "missing") status.availableVersion = null;
    else if (change === "no longer ready") status.phase = "checking";
    else if (change === "unreadable") mocks.invoke.mockRejectedValue(new Error("unavailable"));
    else mocks.invoke.mockResolvedValueOnce({ ...status }).mockRejectedValueOnce("stale_update");
    fireEvent.click(within(dialog).getByRole("button", { name: "Restart to update" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expectRestartToast("Restart canceled. Check the latest update before restarting.");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByText(/stale_update|unavailable/)).not.toBeInTheDocument();
    if (change === "native mismatch") {
      expect(restartCalls()).toEqual([["desktop_update_restart", { expectedVersion: "0.2.0" }]]);
    } else {
      expect(restartCalls()).toHaveLength(0);
    }
    if (change === "replaced") {
      fireEvent.click(await screen.findByRole("button", { name: "Restart to update" }));
      expect(screen.getByRole("dialog")).toHaveTextContent("install nohmi 0.3.0");
    }
  },
);
it("announces each newer failed check once after installation fails between polls", async () => {
  const client = new QueryClient();
  status = {
    ...status,
    phase: "ready",
    availableVersion: "0.2.0",
    checkedAt: "2026-09-30T12:00:00Z",
    startupBlocking: false,
  };
  let check = 0;
  mocks.invoke.mockImplementation(async (command: string) => {
    if (command === "desktop_update_status") return { ...status };
    if (command === "desktop_update_restart") {
      status.phase = "error";
      status.error =
        "The update could not be installed. Download the latest installer or try again";
      throw new Error("The update could not be installed");
    }
    if (command === "desktop_update_check") {
      // Native checks can finish before polling sees "checking". IPC resolves even on failure.
      status.checkedAt = `2026-09-30T12:0${++check}:00Z`;
      status.availableVersion = null;
      status.error = "The update check timed out. Please try again";
    }
  });
  mount(<DesktopUpdates />, client);
  fireEvent.click(await screen.findByRole("button", { name: "Restart to update" }));
  fireEvent.click(
    within(screen.getByRole("dialog")).getByRole("button", { name: "Restart to update" }),
  );
  const button = await screen.findByRole("button", { name: "Check for updates" });
  const poll = () =>
    act(async () => {
      await client.invalidateQueries({ queryKey: ["desktop-update-status"] });
    });
  await poll();
  expectRestartToast(
    "The update couldn’t be installed. Check for updates or download the latest release.",
  );
  for (const count of [2, 3]) {
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(count));
    expect(toast.error).toHaveBeenLastCalledWith(
      "Couldn’t complete the desktop update. Try checking again or download the latest release.",
      expect.anything(),
    );
    await poll();
    expect(toast.error).toHaveBeenCalledTimes(count);
    expect(
      screen.queryByText(/timed out|Couldn’t complete the desktop update/),
    ).not.toBeInTheDocument();
  }
});
it("offers manual check after a failed request", async () => {
  status.phase = "error";
  status.startupBlocking = false;
  status.error = "Could not check for updates";
  mount(<DesktopUpdates />);
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Check for updates" })).toBeEnabled(),
  );
  fireEvent.click(screen.getByRole("button", { name: "Check for updates" }));
  await waitFor(() => expect(mocks.invoke).toHaveBeenCalledWith("desktop_update_check"));
});
it("shows known byte progress", async () => {
  status.phase = "downloading";
  status.availableVersion = "0.2.0";
  status.totalBytes = 100;
  status.downloadedBytes = 50;
  mount(<DesktopUpdates />);
  expect(await screen.findByRole("progressbar")).toHaveAttribute("aria-valuenow", "50");
});
it("reports current and unavailable builds without offering a false update", async () => {
  status.phase = "current";
  status.startupBlocking = false;
  const first = mount(<DesktopUpdates />);
  expect(await screen.findByText("You’re up to date")).toBeInTheDocument();
  first.unmount();
  status.phase = "unavailable";
  mount(<DesktopUpdates />);
  expect(
    await screen.findByText("Automatic updates are unavailable in this build"),
  ).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Check for updates" })).toBeDisabled();
});
it("recovers from an unavailable native status without mounting forms early", async () => {
  mocks.invoke.mockRejectedValueOnce(new Error("IPC unavailable"));
  mount(<DesktopStartupGate>Work</DesktopStartupGate>);
  fireEvent.click(await screen.findByRole("button", { name: "Retry" }));
  expect(await screen.findByText("Checking for updates")).toBeInTheDocument();
  expect(screen.queryByText("Work")).not.toBeInTheDocument();
});
it("keeps restart confirmation open and reports a ritual restart refusal", async () => {
  status = { ...status, phase: "ready", availableVersion: "0.2.0", startupBlocking: false };
  mocks.invoke.mockImplementation(async (command: string) => {
    if (command === "desktop_update_restart")
      throw new Error("Finish or snooze the ritual before restarting");
    return { ...status };
  });
  mount(<DesktopUpdates />);
  fireEvent.click(await screen.findByRole("button", { name: "Restart to update" }));
  fireEvent.click(
    within(screen.getByRole("dialog")).getByRole("button", { name: "Restart to update" }),
  );
  await waitFor(() => expect(toast.error).toHaveBeenCalled());
  expectRestartToast("Finish or snooze the ritual before restarting.");
  expect(
    screen.queryByText("Finish or snooze the ritual before restarting"),
  ).not.toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Not now" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
});
it("allows canceling restart without invoking installation", async () => {
  status = { ...status, phase: "ready", availableVersion: "0.2.0", startupBlocking: false };
  mount(<DesktopUpdates />);
  fireEvent.click(await screen.findByRole("button", { name: "Restart to update" }));
  fireEvent.click(screen.getByRole("button", { name: "Not now" }));
  expect(restartCalls()).toHaveLength(0);
});
it("supports retrying an unreadable settings status", async () => {
  mocks.invoke.mockRejectedValueOnce(new Error("unavailable"));
  mount(<DesktopUpdates />);
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith(
      "Couldn’t read desktop update status.",
      expect.objectContaining({ action: expect.anything() }),
    ),
  );
  expect(screen.queryByText(/Could not read update status/)).not.toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  const retry = vi.mocked(toast.error).mock.calls.at(-1)?.[1]?.action;
  if (!retry || typeof retry !== "object" || !("onClick" in retry))
    throw new Error("Expected toast retry action");
  retry.onClick({} as React.MouseEvent<HTMLButtonElement>);
  expect(await screen.findByText("Installed version 0.1.0")).toBeInTheDocument();
});

it("keeps sign-in reachable after the server returns an unauthenticated session", async () => {
  status.startupBlocking = false;
  status.phase = "unavailable";
  const client = createAppQueryClient({ queries: { retry: false } });
  render(
    <QueryClientProvider client={client}>
      <DesktopStartupGate>
        <input aria-label="Sign in email" />
      </DesktopStartupGate>
    </QueryClientProvider>,
  );
  await screen.findByRole("textbox", { name: "Sign in email" });
  await expect(
    client.fetchQuery({
      queryKey: ["me"],
      queryFn: async () => {
        throw new ApiClientError({
          status: 401,
          code: "unauthorized",
          message: "Authentication is required.",
        });
      },
    }),
  ).rejects.toMatchObject({ status: 401 });
  expect(screen.getByRole("textbox", { name: "Sign in email" })).toBeInTheDocument();
  expect(client.getQueryState(["desktop-update-status"])?.status).toBe("success");
  client.clear();
});

it("reports a manual check failure through Sonner without an inline action result", async () => {
  status.phase = "current";
  status.startupBlocking = false;
  mocks.invoke.mockImplementation(async (command) => {
    if (command === "desktop_update_check") throw new Error("private failure");
    return { ...status };
  });
  mount(<DesktopUpdates />);
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Check for updates" })).toBeEnabled(),
  );
  fireEvent.click(screen.getByRole("button", { name: "Check for updates" }));
  await waitFor(() => expect(toast.error).toHaveBeenCalled());
  expect(screen.queryByText(/Could not read update status/)).not.toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it.each([
  [null, "Could not check for updates"],
  ["Update server rejected the signature", "Update server rejected the signature"],
])("explains a blocking startup update failure (%s)", async (error, text) => {
  status.phase = "error";
  status.error = error;
  mount(
    <DesktopStartupGate>
      <input aria-label="Your work" />
    </DesktopStartupGate>,
  );
  expect(await screen.findByText(text)).toBeInTheDocument();
  expect(screen.queryByLabelText("Your work")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Open now" })).toBeEnabled();
});
it("renders no update controls outside the desktop app", () => {
  mocks.desktop = false;
  const { container } = mount(<DesktopUpdates />);
  expect(container).toBeEmptyDOMElement();
  expect(mocks.invoke).not.toHaveBeenCalled();
});
it.each(["desktop_update_status", "desktop_update_restart"])(
  "keeps the confirmation open with only Sonner progress while waiting on %s",
  async (pending) => {
    status = { ...status, phase: "ready", availableVersion: "0.2.0", startupBlocking: false };
    mount(<DesktopUpdates />);
    fireEvent.click(await screen.findByRole("button", { name: "Restart to update" }));
    mocks.invoke.mockImplementation(async (command: string) => {
      if (command === pending) return new Promise(() => {});
      return { ...status };
    });
    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Restart to update" }));
    await waitFor(() =>
      expect(within(dialog).getByRole("button", { name: "Restart to update" })).toBeDisabled(),
    );
    expect(toast.loading).toHaveBeenCalledExactlyOnceWith("Preparing to restart…", {
      id: expect.any(String),
    });
    expect(screen.queryByText(/Preparing to restart|Installing update/)).not.toBeInTheDocument();
    expect(restartCalls()).toHaveLength(pending === "desktop_update_status" ? 0 : 1);
    expect(within(dialog).getByRole("button", { name: "Not now" })).toBeDisabled();
    fireEvent.keyDown(dialog, { key: "Escape" });
    fireEvent.pointerDown(document.body);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  },
);
it("dismisses the idle restart confirmation with Escape", async () => {
  status = { ...status, phase: "ready", availableVersion: "0.2.0", startupBlocking: false };
  mount(<DesktopUpdates />);
  fireEvent.click(await screen.findByRole("button", { name: "Restart to update" }));
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(restartCalls()).toHaveLength(0);
});
