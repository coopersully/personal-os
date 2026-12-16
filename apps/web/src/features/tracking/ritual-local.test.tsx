// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { toast } from "sonner";
import { SettingsFeedbackContext } from "../../lib/settings-feedback";
import { RitualLocal } from "./ritual-local.js";

vi.mock("sonner", () => ({ toast: { error: vi.fn(), dismiss: vi.fn() } }));
const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <SettingsFeedbackContext.Provider value={true}>
        <RitualLocal />
      </SettingsFeedbackContext.Provider>
    </QueryClientProvider>,
  );
  return client;
}
beforeEach(() => vi.resetAllMocks());
afterEach(cleanup);
it("shows unavailable instead of a false disabled status and retries a failed read", async () => {
  invoke
    .mockRejectedValueOnce(new Error("Private diagnostic detail"))
    .mockResolvedValue({ enabled: true, queue: [], localHistory: [], deliveryHealth: null });
  mount();
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith(
      "Couldn’t load local routine status.",
      expect.objectContaining({ action: expect.objectContaining({ label: "Try again" }) }),
    ),
  );
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(screen.getByText("Due rituals on the desktop: unavailable")).toBeInTheDocument();
  expect(screen.queryByText(/Private diagnostic detail/)).not.toBeInTheDocument();
  const retry = vi.mocked(toast.error).mock.calls.at(-1)?.[1]?.action;
  if (!retry || typeof retry !== "object" || !("onClick" in retry))
    throw new Error("Missing read retry");
  retry.onClick({} as never);
  expect(await screen.findByText("Due rituals on the desktop: on")).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});
it.each([
  ["identity", "Unable to confirm the account"],
  ["store_read", "Unable to read saved ritual changes"],
  ["sync", "Unable to sync rituals"],
  ["store_write", "Unable to save ritual changes"],
  ["presentation", "Unable to show the ritual"],
  ["unknown", "Ritual delivery needs attention"],
])("shows redacted %s delivery failure and automatic retry", async (stage, message) => {
  invoke.mockResolvedValue({
    enabled: true,
    queue: [],
    localHistory: [],
    deliveryHealth: {
      stage,
      failedAt: "2026-09-29T12:00:00Z",
      nextRetryAt: "2026-09-29T12:00:05Z",
    },
  });
  const client = mount();
  expect(await screen.findByRole("alert")).toHaveTextContent(message!);
  expect(screen.getByRole("alert")).toHaveTextContent("Retrying automatically at");
  invoke.mockResolvedValue({ enabled: true, queue: [], localHistory: [], deliveryHealth: null });
  await client.invalidateQueries({ queryKey: ["ritual-local"] });
  await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
});
it("does not present stale enabled state as current when refresh fails", async () => {
  invoke.mockResolvedValue({ enabled: true, queue: [], localHistory: [], deliveryHealth: null });
  const client = mount();
  await screen.findByText("Due rituals on the desktop: on");
  invoke.mockRejectedValue(new Error("Unavailable"));
  await client.invalidateQueries({ queryKey: ["ritual-local"] });
  expect(await screen.findByText("Due rituals on the desktop: unavailable")).toBeInTheDocument();
});

it("keeps the signed-out recovery surface empty when no private changes remain", async () => {
  invoke.mockResolvedValue({ enabled: true, queue: [], localHistory: [] });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <RitualLocal recoveryOnly />
    </QueryClientProvider>,
  );
  await waitFor(() => expect(invoke).toHaveBeenCalledWith("ritual_local", { discard: false }));
  expect(view.container).toBeEmptyDOMElement();
});

it("offers signed-out recovery without rendering private answers or delivery status", async () => {
  invoke.mockResolvedValue({
    enabled: true,
    recovery: true,
    queue: [{ value: "Private journal text" }],
    localHistory: [],
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <RitualLocal recoveryOnly />
    </QueryClientProvider>,
  );
  expect(await screen.findByRole("button", { name: "Export pending changes" })).toBeInTheDocument();
  expect(screen.queryByText(/Private journal text/)).not.toBeInTheDocument();
  expect(screen.queryByText(/Due rituals on the desktop/)).not.toBeInTheDocument();
  expect(screen.queryByText("Inspect pending changes")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Discard pending changes" }));
  expect(invoke).not.toHaveBeenCalledWith("ritual_local", { discard: true });
  invoke.mockResolvedValue({ enabled: false, queue: [], localHistory: [] });
  fireEvent.click(screen.getByRole("button", { name: "Discard changes" }));
  await waitFor(() =>
    expect(
      screen.queryByRole("button", { name: "Export pending changes" }),
    ).not.toBeInTheDocument(),
  );
  expect(invoke).toHaveBeenCalledWith("ritual_local", { discard: true });
});

it("shows quarantined-storage recovery while signed out even with an empty queue", async () => {
  invoke.mockResolvedValue({ enabled: false, storageWarning: true, queue: [], localHistory: [] });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <RitualLocal recoveryOnly />
    </QueryClientProvider>,
  );
  expect(await screen.findByRole("alert")).toHaveTextContent("encrypted original was preserved");
  expect(screen.queryByRole("button", { name: "Export pending changes" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Discard pending changes" }));
  expect(screen.getByText(/Permanently discard the unreadable recovery copy/)).toBeInTheDocument();
  expect(invoke).not.toHaveBeenCalledWith("ritual_local", { discard: true });
  invoke.mockResolvedValue({ enabled: false, storageWarning: false, queue: [], localHistory: [] });
  fireEvent.click(screen.getByRole("button", { name: "Discard changes" }));
  await waitFor(() =>
    expect(screen.queryByText("Saved ritual data needs recovery")).not.toBeInTheDocument(),
  );
  expect(invoke).toHaveBeenCalledWith("ritual_local", { discard: true });
});

it("reports a discard failure only through Sonner and retains the recovery controls", async () => {
  invoke.mockImplementation(async (_command, args) => {
    if (args.discard) throw new Error("private failure");
    return { enabled: true, queue: [{}], localHistory: [] };
  });
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "Discard pending changes" }));
  fireEvent.click(screen.getByRole("button", { name: "Discard changes" }));
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith(
      expect.stringContaining("automatic rituals"),
      expect.anything(),
    ),
  );
  expect(screen.queryByText(/Couldn’t update automatic rituals/)).not.toBeInTheDocument();
  expect(screen.queryByText("private failure")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Keep changes" })).toBeEnabled();
});

it("offers signed-out export and discard for both preserved records without promising sync", async () => {
  invoke.mockResolvedValue({
    enabled: true,
    queue: [{ body: { answer: "current copy" } }],
    localHistory: [],
    deliveryHealth: { stage: "sync", nextRetryAt: "2026-10-26T00:15:00Z" },
    alternateStorage: {
      queue: [{ body: { answer: "earlier copy" } }],
      localHistory: [],
      storageWarning: false,
    },
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <SettingsFeedbackContext.Provider value={true}>
        <RitualLocal recoveryOnly />
      </SettingsFeedbackContext.Provider>
    </QueryClientProvider>,
  );
  expect(await screen.findByRole("button", { name: "Export pending changes" })).toBeTruthy();
  expect(screen.getByText("2 ritual changes are waiting to sync or need review.")).toBeTruthy();
  expect(screen.queryByText(/Sign back into the same account to sync/)).toBeNull();
  expect(screen.queryByText("Two saved routine records need review.")).toBeNull();
  expect(toast.error).toHaveBeenCalledWith(
    "Two saved routine records need review.",
    expect.objectContaining({ id: expect.any(String) }),
  );
  expect(toast.error).toHaveBeenCalledTimes(1);
  const createObjectURL = vi.fn<(blob: Blob) => string>().mockReturnValue("blob:recovery");
  const revokeObjectURL = vi.fn();
  vi.stubGlobal("URL", { createObjectURL, revokeObjectURL });
  const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  try {
    fireEvent.click(screen.getByRole("button", { name: "Export pending changes" }));
    const blob = createObjectURL.mock.calls[0]?.[0];
    if (!blob) throw new Error("Expected a downloadable recovery export");
    const contents = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsText(blob);
    });
    expect(JSON.parse(contents)).toMatchObject({
      queue: [{ body: { answer: "current copy" } }],
      alternateStorage: { queue: [{ body: { answer: "earlier copy" } }] },
    });
    await waitFor(() => expect(revokeObjectURL).toHaveBeenCalledWith("blob:recovery"), {
      timeout: 2000,
    });
  } finally {
    anchorClick.mockRestore();
    vi.unstubAllGlobals();
  }
  fireEvent.click(screen.getByRole("button", { name: "Discard pending changes" }));
  expect(
    screen.getByText("Permanently discard both saved routine records on this Mac?"),
  ).toBeTruthy();
});

it("explains that the export excludes unreadable ciphertext before discard", async () => {
  invoke.mockResolvedValue({
    enabled: true,
    storageWarning: true,
    queue: [],
    localHistory: [],
    alternateStorage: { queue: [{ body: { answer: "readable" } }], localHistory: [] },
  });
  mount();
  expect(await screen.findByRole("button", { name: "Export pending changes" })).toBeTruthy();
  expect(screen.getByText(/export includes only readable changes/i)).toBeTruthy();
  expect(screen.getByText(/recovery copies stay on this Mac until discard/)).toBeTruthy();
});
it("says the retry happens shortly when the next attempt time is unreadable", async () => {
  invoke.mockResolvedValue({
    enabled: true,
    queue: [],
    localHistory: [],
    deliveryHealth: { stage: "sync", failedAt: "2026-09-29T12:00:00Z", nextRetryAt: "soon" },
  });
  mount();
  expect(await screen.findByRole("alert")).toHaveTextContent("Retrying automatically shortly");
});
