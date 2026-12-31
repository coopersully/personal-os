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
const motion = vi.hoisted(() => ({ platform: { OS: "web" } }));
vi.mock("../components/motion", () => ({ motionIsStill: () => false }));
vi.mock("../components/page-bar-backdrop", () => ({ PageBarBackdrop: () => null }));
vi.mock("react-native", () => ({
  Platform: motion.platform,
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
vi.mock("react-native-safe-area-context", async () => {
  const { createContext, useContext } = await import("react");
  const SafeAreaInsetsContext = createContext({ top: 0, bottom: 0 });
  return { SafeAreaInsetsContext, useSafeAreaInsets: () => useContext(SafeAreaInsetsContext) };
});
const openSync = vi.hoisted(() => vi.fn());
vi.mock("../features/auth/context", () => ({ useAuth: () => ({ state: { user: null } }) }));
vi.mock("../features/finances/open-sync", () => ({ useFinanceOpenSync: openSync }));
const leaveTo = vi.hoisted(() => vi.fn());
vi.mock("../navigation/leave-to", () => ({ leaveTo }));
vi.mock("../theme", () => ({
  useTheme: () => ({ ink: "black", canvas: "white" }),
  motion: { fade: 180 },
}));
vi.mock("expo-router", () => {
  const Stack = Object.assign(
    ({
      screenOptions,
      children,
    }: {
      screenOptions: ScreenOptions | ((at: object) => ScreenOptions);
      children?: React.ReactNode;
    }) => {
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
        >
          {children}
        </div>
      );
    },
    {
      Screen: ({ name, options }: { name: string; options: ScreenOptions }) => (
        <i data-kept={name} data-animation={options.animation} />
      ),
    },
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
it.each([
  [Tasks, ["index", "projects", "lists"]],
  [Mail, ["overview", "index", "compose"]],
  [Finances, ["index", "spending"]],
])("keeps the pages in the bar and fades the others", (Layout, kept) => {
  render(<Layout />);
  const stack = screen.getByTestId("stack");
  expect(stack).toHaveAttribute("data-header", "false");
  expect(stack).toHaveAttribute("data-animation", "fade");
  const pages = [...stack.querySelectorAll<HTMLElement>("[data-kept]")];
  // A stack opens on its first page.
  expect(pages[0]?.dataset.kept).toBe(kept[0]);
  expect(pages.map((page) => page.dataset.kept)).toEqual(expect.arrayContaining(kept));
  expect(pages.every((page) => page.dataset.animation === "none")).toBe(true);
});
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
