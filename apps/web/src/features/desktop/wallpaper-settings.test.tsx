// @vitest-environment jsdom
import type { PinterestWallpaperSettings, User } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  desktop: true,
  invoke: vi.fn(),
  api: {
    getMe: vi.fn(),
    listConnectors: vi.fn(),
    listFinanceAccounts: vi.fn(),
    getPinterestWallpaperSettings: vi.fn(),
    updatePinterestWallpaperSettings: vi.fn(),
    listPinterestPins: vi.fn(),
    recordPinterestWallpaperApplied: vi.fn(),
  },
}));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: mocks.invoke,
  isTauri: () => mocks.desktop,
}));
vi.mock("../../api.js", async (original) => ({
  ...(await original<typeof import("../../api.js")>()),
  api: mocks.api,
}));

import { WebPages } from "../../web-pages.js";

const png = "data:image/png;base64,dGVzdA==";
const user = { id: "user-1", displayName: "Alex Morgan", planningTimezone: "UTC" } as User;
const pins = [1, 2, 3, 4].map((index) => ({
  id: `pin-${index}`,
  imageUrl: `https://i.pinimg.com/736x/example-${index}.jpg`,
  title: null,
}));
const initial: PinterestWallpaperSettings = {
  backgroundColor: "#ffffff",
  backgroundMode: "white",
  boardUrl: "https://www.pinterest.com/example/mindset/",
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
const mac = {
  hasNotch: false,
  platform: "macos",
  safeArea: { bottom: 0, end: 0, start: 0, top: 24 },
  screen: { height: 900, width: 1440 },
};
let saved: PinterestWallpaperSettings;
let commands: Record<string, () => unknown>;

function mount() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 15_000 }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/settings?page=wallpaper"]}>
        <WebPages user={user} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
const refreshButton = () =>
  screen.findByRole("button", { name: "Refresh wallpaper", hidden: true }, { timeout: 5_000 });
const invoked = (command: string) =>
  mocks.invoke.mock.calls.filter(([name]) => name === command).map(([, input]) => input);
const preview = () =>
  screen.queryByRole("img", { name: "Wallpaper rendered for your display", hidden: true });

beforeEach(() => {
  vi.resetAllMocks();
  mocks.desktop = true;
  saved = { ...initial };
  commands = {
    preview_pinterest_wallpaper: () => png,
    desktop_preview_environment: () => mac,
  };
  mocks.invoke.mockImplementation(async (command: string) => commands[command]?.());
  mocks.api.getMe.mockResolvedValue(user);
  mocks.api.listConnectors.mockResolvedValue([]);
  mocks.api.listFinanceAccounts.mockResolvedValue({ accounts: [] });
  mocks.api.getPinterestWallpaperSettings.mockImplementation(async () => saved);
  mocks.api.updatePinterestWallpaperSettings.mockImplementation(async (input) => {
    saved = { ...saved, ...input };
    return saved;
  });
  mocks.api.listPinterestPins.mockResolvedValue(pins);
});

describe("wallpaper preview", () => {
  it("names a non-Mac desktop and marks a notched display", async () => {
    commands.desktop_preview_environment = () => ({
      hasNotch: true,
      platform: "windows",
      safeArea: { bottom: 48, end: 0, start: 0, top: 0 },
      screen: { height: 1080, width: 1920 },
    });
    mount();
    expect(
      await screen.findByText(
        "windows menu and dock areas appear over the preview.",
        {},
        { timeout: 5_000 },
      ),
    ).toBeInTheDocument();
    const overlay = await screen.findByRole("img", { name: "windows desktop safe-area overlay" });
    expect(overlay.className).toContain("pinterest-wallpaper-preview__safe-area--notch");
  });

  it("blocks a refresh until a failed render is retried", async () => {
    commands.preview_pinterest_wallpaper = () => Promise.reject("Could not decode an image");
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }, { timeout: 5_000 }));
    expect(await refreshButton()).toBeDisabled();
    expect(preview()).toBeNull();
    commands.preview_pinterest_wallpaper = () => png;
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    await waitFor(async () => expect(await refreshButton()).toBeEnabled());
    expect(preview()).toHaveAttribute("src", png);
  });

  it("refuses a render that is not a PNG image", async () => {
    commands.preview_pinterest_wallpaper = () => "not-an-image";
    mount();
    expect(
      await screen.findByRole("button", { name: "Try again" }, { timeout: 5_000 }),
    ).toBeInTheDocument();
    expect(preview()).toBeNull();
  });

  it("asks for the new day's Pins after midnight", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-11T23:59:59.900"));
    const view = mount();
    try {
      await waitFor(() =>
        expect(mocks.api.listPinterestPins).toHaveBeenCalledWith(12, "2026-10-11"),
      );
      vi.setSystemTime(new Date("2026-10-12T00:00:00"));
      await waitFor(() =>
        expect(mocks.api.listPinterestPins).toHaveBeenCalledWith(12, "2026-10-12"),
      );
    } finally {
      view.unmount();
      vi.useRealTimers();
    }
  });
});

describe("wallpaper choices", () => {
  it("checks a board URL on save, then saves or clears it", async () => {
    const browser = userEvent.setup();
    mount();
    const boardUrl = await screen.findByLabelText("Public board URL");
    await waitFor(() => expect(boardUrl).toHaveValue(initial.boardUrl));
    const save = async (value: string) => {
      fireEvent.change(boardUrl, { target: { value } });
      await browser.click(screen.getByRole("button", { name: "Save board" }));
    };
    await save("not a URL");
    expect(boardUrl).toHaveAttribute("aria-invalid", "true");
    expect(mocks.api.updatePinterestWallpaperSettings).not.toHaveBeenCalled();

    mocks.api.updatePinterestWallpaperSettings.mockRejectedValueOnce(new Error("Offline"));
    await save("https://www.pinterest.com/example/other/");
    expect(
      await screen.findByText(
        "Couldn’t save this board URL. Your changes are still unsaved. Try again.",
      ),
    ).toBeInTheDocument();
    expect(await refreshButton()).toBeDisabled();

    await save("https://www.pinterest.com/example/other/");
    await waitFor(() => expect(saved.boardUrl).toBe("https://www.pinterest.com/example/other/"));
    await save("   ");
    await waitFor(() => expect(saved.boardUrl).toBeNull());
  });

  it("saves layout, fit, backdrop, sliders and the daily refresh", async () => {
    const browser = userEvent.setup();
    mount();
    for (const [name, change] of [
      ["Overlapping stack", { layout: "stack" }],
      ["Tiled grid", { layout: "grid" }],
      ["Fill the rectangular frame", { mosaicFit: "fill" }],
      ["Color-matched backdrop", { backgroundMode: "matched" }],
      ["Daily random backdrop", { backgroundMode: "random" }],
      ["Custom backdrop", { backgroundMode: "custom" }],
    ] as const) {
      await browser.click(await screen.findByRole("radio", { name }));
      await waitFor(() => expect(saved).toMatchObject(change));
    }
    const color = await screen.findByLabelText("Custom backdrop color");
    fireEvent.change(color, { target: { value: "#123456" } });
    fireEvent.blur(color);
    await waitFor(() => expect(saved.backgroundColor).toBe("#123456"));

    await browser.click(screen.getByRole("switch", { name: "Link edge padding" }));
    await waitFor(() => expect(saved.paddingLinked).toBe(false));
    const before = saved;
    for (const slider of screen.getAllByRole("slider")) {
      slider.focus();
      await browser.keyboard("{ArrowRight}");
    }
    await waitFor(() => {
      expect(saved.tileSize).toBeGreaterThan(before.tileSize);
      expect(saved.paddingTop).toBeGreaterThan(before.paddingTop);
      expect(saved.paddingEnd).toBeGreaterThan(before.paddingEnd);
    });
    await browser.click(screen.getByRole("switch", { name: "Refresh every day" }));
    await waitFor(() => expect(saved.enabled).toBe(true));
  }, 15_000);

  it("keeps a failed edit and saves it with the next one", async () => {
    let rejectFirst: ((error: Error) => void) | undefined;
    mocks.api.updatePinterestWallpaperSettings.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectFirst = reject;
        }),
    );
    const browser = userEvent.setup();
    mount();
    await browser.click(await screen.findByRole("radio", { name: "Overlapping stack" }));
    await waitFor(() => expect(rejectFirst).toBeDefined());
    await browser.click(screen.getByRole("radio", { name: "Fill the rectangular frame" }));
    await act(async () => rejectFirst?.(new Error("Offline")));
    await waitFor(() => expect(saved).toMatchObject({ layout: "stack", mosaicFit: "fill" }));
    expect(screen.getByRole("radio", { name: "Overlapping stack" })).toBeChecked();
  });
});

describe("applying a wallpaper", () => {
  it("applies the previewed collage only after confirmation", async () => {
    const browser = userEvent.setup();
    mount();
    await waitFor(async () => expect(await refreshButton()).toBeEnabled(), { timeout: 5_000 });
    await browser.click(await refreshButton());
    await browser.click(screen.getByRole("button", { name: "Cancel" }));
    expect(invoked("apply_pinterest_wallpaper")).toEqual([]);
    await browser.click(await refreshButton());
    await browser.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(mocks.api.recordPinterestWallpaperApplied).toHaveBeenCalledOnce());
    expect(invoked("apply_pinterest_wallpaper")).toEqual([
      expect.objectContaining({
        boardLabel: "Mindset",
        imageUrls: pins.map((pin) => pin.imageUrl),
        layout: "grid",
      }),
    ]);
  });

  it.each([
    ["string", "Desktop wallpaper failed"],
    ["Error", new Error("Desktop wallpaper failed")],
  ])("reports a %s failure without recording the wallpaper", async (_kind, failure) => {
    commands.apply_pinterest_wallpaper = () => Promise.reject(failure);
    const browser = userEvent.setup();
    mount();
    await waitFor(async () => expect(await refreshButton()).toBeEnabled(), { timeout: 5_000 });
    await browser.click(await refreshButton());
    await browser.click(screen.getByRole("button", { name: "Refresh" }));
    expect(await screen.findByText("Couldn’t refresh the wallpaper. Try again.")).toBeVisible();
    expect(mocks.api.recordPinterestWallpaperApplied).not.toHaveBeenCalled();
  });
});

describe("wallpaper edges", () => {
  it("moves one edge at a time once unlinked, then brings them together again", async () => {
    saved = { ...initial, paddingLinked: false, layout: "stack", paddingTop: 40 };
    commands.desktop_preview_environment = () => ({ ...mac, platform: "linux" });
    const browser = userEvent.setup();
    mount();
    for (const [name, key] of [
      ["Top padding", "paddingTop"],
      ["Bottom padding", "paddingBottom"],
      ["Start padding", "paddingStart"],
      ["End padding", "paddingEnd"],
    ] as const) {
      const before = saved[key];
      const slider = await screen.findByRole("slider", { name });
      slider.focus();
      await browser.keyboard("{ArrowRight}");
      await waitFor(() => expect(saved[key]).toBe(before + 4));
    }
    expect(screen.getByText(/^Tile spacing/)).toBeInTheDocument();
    await browser.click(screen.getByRole("switch", { name: "Link edge padding" }));
    await waitFor(() =>
      expect(saved).toMatchObject({
        paddingLinked: true,
        paddingTop: 44,
        paddingBottom: 44,
        paddingStart: 44,
        paddingEnd: 44,
      }),
    );
    const all = screen.getByRole("slider", { name: "Edge padding" });
    all.focus();
    await browser.keyboard("{ArrowRight}");
    await waitFor(() => expect(saved).toMatchObject({ paddingTop: 48, paddingEnd: 48 }));
    const overlay = screen.getByRole("switch", { name: "Show desktop safe areas" });
    await browser.click(overlay);
    expect(overlay).not.toBeChecked();
  }, 15_000);

  it.each([
    ["https://www.pinterest.com/", "Pinterest"],
    ["https://www.pinterest.com/example/slow_sunday-mornings/", "Slow Sunday Mornings"],
  ])("names the board at %s", async (boardUrl, boardLabel) => {
    saved = { ...initial, boardUrl };
    const browser = userEvent.setup();
    mount();
    await waitFor(async () => expect(await refreshButton()).toBeEnabled(), { timeout: 5_000 });
    await browser.click(await refreshButton());
    await browser.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() =>
      expect(invoked("apply_pinterest_wallpaper")).toEqual([
        expect.objectContaining({ boardLabel }),
      ]),
    );
  });

  it("offers no refresh without a board", async () => {
    saved = { ...initial, boardUrl: null };
    mount();
    expect(await refreshButton()).toBeDisabled();
    expect(screen.getByRole("switch", { name: "Refresh every day" })).toBeDisabled();
    expect(mocks.api.listPinterestPins).not.toHaveBeenCalled();
  });
});
