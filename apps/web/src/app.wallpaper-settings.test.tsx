// @vitest-environment jsdom
// Registers the module mocks before any app module loads.
import "./app.test-support.js";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { mocks, readRecovery, setup } from "./app.test-support.js";

// Whole-app renders under coverage instrumentation need more than the default five seconds.
vi.setConfig({ testTimeout: 20_000 });

const pins = [1, 2, 3, 4].map((index) => ({
  id: `pin-${index}`,
  imageUrl: `https://i.pinimg.com/736x/example-${index}.jpg`,
  title: null,
}));

function desktopWallpaper(environment: (() => unknown) | unknown, preview?: () => unknown) {
  mocks.isTauri.mockReturnValue(true);
  mocks.listPinterestPins.mockResolvedValue(pins);
  mocks.invoke.mockImplementation(async (command: string) => {
    if (command === "preview_pinterest_wallpaper")
      return preview ? preview() : "data:image/png;base64,dGVzdA==";
    if (command === "desktop_preview_environment")
      return typeof environment === "function" ? environment() : environment;
    return undefined;
  });
}

describe("Pinterest wallpaper preview", () => {
  it("names a non-Mac desktop and marks a notched display", async () => {
    desktopWallpaper({
      hasNotch: true,
      platform: "windows",
      safeArea: { bottom: 48, end: 0, start: 0, top: 0 },
      screen: { height: 1080, width: 1920 },
    });
    setup("/settings?page=wallpaper");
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

  it("refuses a native preview that is not a PNG image", async () => {
    desktopWallpaper(
      {
        hasNotch: false,
        platform: "macos",
        safeArea: { bottom: 0, end: 0, start: 0, top: 24 },
        screen: { height: 900, width: 1440 },
      },
      () => "not-an-image",
    );
    setup("/settings?page=wallpaper");
    await waitFor(
      () =>
        expect(mocks.invoke).toHaveBeenCalledWith("preview_pinterest_wallpaper", expect.anything()),
      { timeout: 5_000 },
    );
    // The invalid render is handed to global read recovery instead of being shown.
    expect(await readRecovery()).toBeInTheDocument();
    expect(
      screen.queryByRole("img", { name: "Wallpaper rendered for your display" }),
    ).not.toBeInTheDocument();
  });
});

describe("Pinterest wallpaper choices", () => {
  it("clears the board when an empty URL is saved", async () => {
    desktopWallpaper({
      hasNotch: false,
      platform: "macos",
      safeArea: { bottom: 0, end: 0, start: 0, top: 24 },
      screen: { height: 900, width: 1440 },
    });
    const browser = userEvent.setup();
    setup("/settings?page=wallpaper");
    const boardUrl = await screen.findByLabelText("Public board URL", {}, { timeout: 5_000 });
    await waitFor(() => expect(boardUrl).not.toHaveValue(""));
    fireEvent.change(boardUrl, { target: { value: "   " } });
    await browser.click(screen.getByRole("button", { name: "Save board" }));
    await waitFor(() =>
      expect(mocks.updatePinterestWallpaperSettings).toHaveBeenCalledWith(
        { boardUrl: null },
        expect.anything(),
      ),
    );
  });
});
