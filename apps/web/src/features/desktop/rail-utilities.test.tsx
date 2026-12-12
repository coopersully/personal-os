// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { toast } from "sonner";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useReadRecovery } from "@/lib/read-recovery";
import { DesktopRailUtilities } from "./rail-utilities";

const mocks = vi.hoisted(() => ({
  desktop: true,
  status: vi.fn(),
  settings: vi.fn(),
  install: vi.fn(),
}));
vi.mock("./bridge", () => ({ isDesktop: () => mocks.desktop, getDesktopSettings: mocks.settings }));
vi.mock("./update-bridge", () => ({
  getUpdateStatus: mocks.status,
  restartForUpdate: mocks.install,
}));

vi.mock("sonner", () => ({
  toast: {
    dismiss: vi.fn(),
    loading: vi.fn(() => "install-toast"),
    success: vi.fn(),
    error: vi.fn(),
  },
}));
const ready = { phase: "ready", availableVersion: "0.2.0" };
function RecoveryProbe() {
  const reads = useReadRecovery(true);
  return <span>{reads.length ? "Blocking recovery" : null}</span>;
}
function mount(cache = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  return render(
    <MemoryRouter>
      <QueryClientProvider client={cache}>
        <DesktopRailUtilities />
        <RecoveryProbe />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.desktop = true;
  mocks.status.mockReturnValue(ready);
  mocks.settings.mockResolvedValue({ settings: { petEnabled: true, petColor: "#a988ef" } });
  mocks.install.mockResolvedValue(undefined);
});
afterEach(cleanup);
it("orders the update before the configured pet and opens pet settings", async () => {
  mount();
  const pet = await screen.findByRole("link", { name: "Pet settings" });
  const update = await screen.findByRole("button", { name: "Install nohmi 0.2.0" });
  expect(update.compareDocumentPosition(pet) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(pet).toHaveAttribute("href", "/settings?page=pet");
  expect(pet.querySelector(".pet-portrait")).toHaveStyle("--pet-color: #a988ef");
  fireEvent.click(update);
  expect(await screen.findByRole("dialog")).toHaveTextContent("Save your work");
  expect(mocks.install).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Not now" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(mocks.install).not.toHaveBeenCalled();
  fireEvent.click(update);
  fireEvent.click(await screen.findByRole("button", { name: "Restart to update" }));
  await waitFor(() => expect(mocks.install).toHaveBeenCalledOnce());
});
it("reports an optional pet read failure without blocking the session and recovers", async () => {
  mocks.settings.mockRejectedValueOnce(new Error("pet offline"));
  mount();
  await waitFor(() => expect(toast.error).toHaveBeenCalled());
  expect(screen.queryByText("Blocking recovery")).not.toBeInTheDocument();
  expect(screen.queryByText("Couldn’t load the desktop pet.")).not.toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Pet settings" })).not.toBeInTheDocument();
  const options = vi.mocked(toast.error).mock.calls.at(-1)?.[1];
  if (!options?.action || typeof options.action !== "object" || !("onClick" in options.action))
    throw Error("Missing retry");
  const retry = options.action;
  await act(async () => {
    retry.onClick({} as React.MouseEvent<HTMLButtonElement>);
  });
  expect(await screen.findByRole("link", { name: "Pet settings" })).toBeInTheDocument();
});
it.each(["downloading", "installing"])("disables restart during %s", async (phase) => {
  mocks.status.mockReturnValue({ ...ready, phase });
  mount();
  expect(
    await screen.findByRole("button", { name: /Downloading update|Installing update/ }),
  ).toBeDisabled();
  expect(mocks.install).not.toHaveBeenCalled();
});
it("hides unavailable updates and disabled pets", async () => {
  mocks.status.mockReturnValue({ phase: "current", availableVersion: null });
  mocks.settings.mockResolvedValue({ settings: { petEnabled: false } });
  mount();
  await waitFor(() => expect(mocks.settings).toHaveBeenCalled());
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
  expect(screen.queryByRole("link")).not.toBeInTheDocument();
});
it("never reads desktop settings or displays native controls in a browser", () => {
  mocks.desktop = false;
  mount();
  expect(mocks.settings).not.toHaveBeenCalled();
  expect(screen.queryByRole("link")).not.toBeInTheDocument();
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
});

it.each([
  ["#ffffff", "black"],
  ["#000000", "white"],
])("keeps the native pet face visible on body color %s", async (color, face) => {
  mocks.settings.mockResolvedValue({ settings: { petEnabled: true, petColor: color } });
  mount();
  const pet = await screen.findByRole("link", { name: "Pet settings" });
  expect(pet.querySelector(".pet-portrait")).toHaveStyle(`--pet-face: ${face}`);
});

it("responds immediately to settings saves through the shared desktop cache", async () => {
  mocks.settings.mockResolvedValue({
    accountId: "owner",
    settings: { petEnabled: false, petColor: "#ffffff", notifications: { enabled: true } },
  });
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  mount(cache);
  await waitFor(() =>
    expect(cache.getQueryData(["desktop-settings", "pet-portrait"])).toEqual({
      petColor: "#ffffff",
      petEnabled: false,
    }),
  );
  expect(cache.getQueryData(["desktop-settings"])).toBeUndefined();
  expect(screen.queryByRole("link", { name: "Pet settings" })).not.toBeInTheDocument();
  act(() => {
    cache.setQueryData(["desktop-settings"], {
      settings: { petEnabled: true, petColor: "#ffffff" },
    });
  });
  expect(await screen.findByRole("link", { name: "Pet settings" })).toBeInTheDocument();
  act(() => {
    cache.setQueryData(["desktop-settings"], {
      settings: { petEnabled: false, petColor: "#ffffff" },
    });
  });
  await waitFor(() =>
    expect(screen.queryByRole("link", { name: "Pet settings" })).not.toBeInTheDocument(),
  );
  expect(mocks.settings).toHaveBeenCalledOnce();
});
