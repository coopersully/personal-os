// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import Finances from "../app/(workspaces)/finances/_layout";
import Mail from "../app/(workspaces)/mail/_layout";
import Tasks from "../app/(workspaces)/tasks/_layout";
import SettingsRoot, { unstable_settings } from "../app/settings/_layout";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const motion = vi.hoisted(() => ({ platform: { OS: "web" }, region: vi.fn() }));
vi.mock("react-native", () => ({
  Platform: motion.platform,
  Animated: { View: ({ children }: { children: React.ReactNode }) => <>{children}</> },
}));
vi.mock("../navigation/workspace-motion", () => ({
  useWorkspaceMotion: () => ({ pageProgress: "progress" }),
  regionMotion: motion.region,
}));
const first = vi.hoisted(() => ({ options: {} as ScreenOptions }));
type ScreenOptions = {
  headerShown?: boolean;
  animation?: string;
  dismiss?: { label: string; onPress: () => void };
};
vi.mock("../components/editor-header", () => ({
  stackChromeOptions: () => ({}),
  editorDismissOptions: (action: object) => ({ dismiss: action }),
}));
const openSync = vi.hoisted(() => vi.fn());
vi.mock("../features/auth/context", () => ({ useAuth: () => ({ state: { user: null } }) }));
vi.mock("../features/finances/open-sync", () => ({ useFinanceOpenSync: openSync }));
const leaveTo = vi.hoisted(() => vi.fn());
vi.mock("../navigation/leave-to", () => ({ leaveTo }));
vi.mock("../theme", () => ({ useTheme: () => ({ ink: "black", canvas: "white" }) }));
vi.mock("expo-router", () => {
  const Stack = Object.assign(
    ({ screenOptions }: { screenOptions: ScreenOptions | ((at: object) => ScreenOptions) }) => {
      // The second page of a stack reads as an ordinary pushed one.
      const at = (key: string) =>
        typeof screenOptions === "function"
          ? screenOptions({
              navigation: { getState: () => ({ routes: [{ key: "first" }, { key: "second" }] }) },
              route: { key },
            })
          : screenOptions;
      first.options = at("first");
      const options = at("second");
      return (
        <div
          data-testid="stack"
          data-header={String(options.headerShown)}
          data-animation={options.animation}
          data-back={String(!!options.dismiss)}
        />
      );
    },
    { Screen: () => null },
  );
  return {
    Stack,
    usePathname: () => "/settings",
    useGlobalSearchParams: () => ({}),
  };
});
afterEach(() => {
  cleanup();
  motion.platform.OS = "web";
});
it("moves iPhone page content horizontally inside the persistent shell", () => {
  motion.platform.OS = "ios";
  render(<Tasks />);
  expect(motion.region).toHaveBeenCalledWith("progress", 24, "x");
  expect(screen.getByTestId("stack")).toBeVisible();
});
it.each([Tasks, Mail, Finances])(
  "uses shared chrome without nested headers or competing web stack animations",
  (Layout) => {
    render(<Layout />);
    expect(screen.getByTestId("stack")).toHaveAttribute("data-header", "false");
    expect(screen.getByTestId("stack")).toHaveAttribute("data-animation", "none");
  },
);
it("asks for a Finance sync when the Finances workspace opens", () => {
  render(<Finances />);
  expect(openSync).toHaveBeenCalled();
});
it("keeps regular stack navigation for settings subpages", () => {
  render(<SettingsRoot />);
  expect(screen.getByTestId("stack")).toHaveAttribute("data-header", "undefined");
  expect(screen.getByTestId("stack")).not.toHaveAttribute("data-animation");
});

it("gives a settings page opened from elsewhere a way back on iPhone", () => {
  const { rerender } = render(<SettingsRoot />);
  expect(first.options.dismiss).toBeUndefined();
  motion.platform.OS = "ios";
  rerender(<SettingsRoot key="iphone" />);
  // A page pushed inside Settings keeps the system's own Back.
  expect(screen.getByTestId("stack")).toHaveAttribute("data-back", "false");
  first.options.dismiss?.onPress();
  expect(leaveTo).toHaveBeenCalledExactlyOnceWith("/settings");
});

it("gives cold Settings links a root", () => {
  expect(unstable_settings.anchor).toBe("index");
});
