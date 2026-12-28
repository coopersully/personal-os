// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SettingsHome } from "./home";
import { settingsDestinations, settingsPath } from "./navigation";
import { SettingsRow } from "./settings-row";
import { SettingsScreen } from "./settings-screen";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({
  push: vi.fn(),
  section: "profile",
  workspaces: undefined as string[] | undefined,
  platform: { OS: "ios" },
}));
vi.mock("../auth/context", () => ({
  useAuth: () => ({ state: { user: { workspaces: h.workspaces } } }),
}));
vi.mock("expo-router", () => ({
  router: { push: h.push },
  useLocalSearchParams: () => ({ section: h.section }),
  Stack: { Screen: ({ options }: { options: { title: string } }) => <h1>{options.title}</h1> },
  Redirect: ({ href }: { href: string }) => <a href={href}>Return to Settings</a>,
}));
vi.mock("expo-constants", () => ({
  default: { nativeAppVersion: "2.4.1", nativeBuildVersion: "81" },
}));
vi.mock("../../theme", () => ({
  spacing: { xs: 4, md: 12, lg: 16 },
  useTheme: () => ({ ink: "black", secondary: "gray" }),
  workspaceColor: () => "#123456",
}));
vi.mock("../../components/icons", () => ({
  Icon: ({ name }: { name: string }) => <span data-testid={`icon-${name}`} />,
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0 }),
}));
vi.mock("react-native", () => ({
  Platform: h.platform,
  useWindowDimensions: () => ({ width: 390, height: 844, fontScale: 1, scale: 3 }),
  ScrollView: ({ children }: PropsWithChildren) => <div>{children}</div>,
  View: ({ children }: PropsWithChildren) => <div>{children}</div>,
  Text: ({ children, accessibilityRole }: PropsWithChildren<{ accessibilityRole?: string }>) =>
    accessibilityRole === "header" ? <h2>{children}</h2> : <span>{children}</span>,
  Pressable: ({
    children,
    onPress,
    accessibilityLabel,
    style,
  }: PropsWithChildren<{
    onPress: () => void;
    accessibilityLabel: string;
    style: (state: { pressed: boolean }) => object;
  }>) => (
    <button
      type="button"
      aria-label={accessibilityLabel}
      onClick={onPress}
      style={style({ pressed: false })}
    >
      {children}
    </button>
  ),
  TextInput: ({
    accessibilityLabel,
    value,
    onChangeText,
  }: {
    accessibilityLabel: string;
    value: string;
    onChangeText: (value: string) => void;
  }) => (
    <input
      aria-label={accessibilityLabel}
      value={value}
      onChange={(event) => onChangeText(event.target.value)}
    />
  ),
}));
vi.mock("./profile", () => ({ ProfileSettingsScreen: () => <p>Profile content</p> }));
vi.mock("./security", () => ({ SecuritySettingsScreen: () => <p>Security content</p> }));
vi.mock("../sharing/friends", () => ({ FriendsSettingsScreen: () => <p>Friends content</p> }));
vi.mock("./activity", () => ({ ActivitySettingsScreen: () => <p>Activity content</p> }));
vi.mock("../goals/settings", () => ({ GoalsSettingsScreen: () => <p>Goals content</p> }));
vi.mock("../rituals/settings", () => ({ RitualsSettingsScreen: () => <p>Rituals content</p> }));
vi.mock("../knowledge/screen", () => ({ MemoryScreen: () => <p>Memory content</p> }));
vi.mock("./agents-overview", () => ({ AgentsDeskScreen: () => <p>Agents content</p> }));
vi.mock("./devices", () => ({ DevicesScreen: () => <p>Devices content</p> }));
vi.mock("./cloud-storage", () => ({ CloudStorageScreen: () => <p>Cloud storage content</p> }));
vi.mock("./guide", () => ({ GuideScreen: () => <p>Guide content</p> }));
vi.mock("./connections", () => ({ ConnectionsSettingsScreen: () => <p>Connections content</p> }));
vi.mock("./notifications", () => ({
  NotificationsSettingsScreen: () => <p>Notifications content</p>,
}));
vi.mock("./texting", () => ({ TextingSettingsScreen: () => <p>Texting content</p> }));
// The iPhone registry, so every destination is mounted here.
vi.mock("./platform-screens", () => ({
  platformSettingsScreens: { widgets: () => <p>Widgets content</p> },
}));
vi.mock("./workspaces", () => ({
  TaskSettingsScreen: () => <p>Tasks content</p>,
  MailSettingsScreen: () => <p>Mail content</p>,
  CalendarSettingsScreen: () => <p>Calendar content</p>,
  FinanceSettingsScreen: () => <p>Finances content</p>,
}));
beforeEach(() => {
  h.push.mockReset();
  h.section = "profile";
  h.workspaces = undefined;
  h.platform.OS = "ios";
});
afterEach(cleanup);

it("opens every registered destination from the grouped root without a Settings tab bar", () => {
  render(<SettingsHome />);
  expect(screen.getAllByRole("heading").map((heading) => heading.textContent)).toEqual([
    "Account",
    "Personal",
    "Workspaces",
    "Intelligence",
    "App",
  ]);
  for (const destination of settingsDestinations) {
    fireEvent.click(screen.getByRole("button", { name: destination.label }));
    expect(h.push).toHaveBeenLastCalledWith(settingsPath(destination.id));
  }
  fireEvent.click(screen.getByRole("button", { name: "Tour nohmi" }));
  expect(h.push).toHaveBeenLastCalledWith("/settings/workspace-tour");
  expect(screen.queryByRole("tablist")).toBeNull();
  expect(screen.queryByRole("button", { name: "About" })).toBeNull();
  expect(screen.getByText("nohmi 2.4.1 · Build 81")).toBeTruthy();
});

it("labels the build from the bundle's config, or as a development build", async () => {
  const { default: constants } = (await import("expo-constants")) as unknown as {
    default: Record<string, unknown>;
  };
  const installed = { ...constants };
  try {
    Object.assign(constants, {
      nativeAppVersion: null,
      nativeBuildVersion: null,
      expoConfig: { version: "2.5.0", ios: { buildNumber: "90" } },
    });
    const view = render(<SettingsHome />);
    expect(screen.getByText("nohmi 2.5.0 · Build 90")).toBeTruthy();
    view.unmount();
    constants.expoConfig = undefined;
    render(<SettingsHome />);
    expect(screen.getByText("nohmi Development · Build Development")).toBeTruthy();
  } finally {
    for (const key of Object.keys(constants)) delete constants[key];
    Object.assign(constants, installed);
  }
});

it("filters mounted rows by field keywords, reports no results, and restores the root without navigation", () => {
  render(<SettingsHome />);
  const search = screen.getByRole("textbox", { name: "Search settings" });
  fireEvent.change(search, { target: { value: "timezone" } });
  expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual(["Profile"]);
  fireEvent.change(search, { target: { value: "no-matching-setting" } });
  expect(screen.getByText("No settings found")).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
  fireEvent.change(search, { target: { value: "" } });
  expect(screen.getAllByRole("button")).toHaveLength(settingsDestinations.length);
  expect(h.push).not.toHaveBeenCalled();
});

it("finds the tour through the shared all-terms search", () => {
  render(<SettingsHome />);
  const search = screen.getByRole("textbox", { name: "Search settings" });
  for (const query of ["workspace tour", "onboarding tour", "nohmi tour"]) {
    fireEvent.change(search, { target: { value: query } });
    expect(screen.getByRole("button", { name: "Tour nohmi" })).toBeTruthy();
  }
});

it("renders the matching detail screen and redirects unknown sections to the root", () => {
  const mounted = render(<SettingsScreen />);
  expect(screen.getByRole("heading", { name: "Profile" })).toBeTruthy();
  expect(screen.getByText("Profile content")).toBeTruthy();
  h.section = "not-a-setting";
  mounted.rerender(<SettingsScreen />);
  expect(screen.queryByText("Profile content")).toBeNull();
  expect(screen.getByRole("link", { name: "Return to Settings" }).getAttribute("href")).toBe(
    "/settings",
  );
});

it("keeps a current row value in the accessible action name", () => {
  const open = vi.fn();
  render(<SettingsRow label="Timezone" value="America/New York" onPress={open} />);
  fireEvent.click(screen.getByRole("button", { name: "Timezone, America/New York" }));
  expect(open).toHaveBeenCalledOnce();
});

it("lists only the pages a Finances account can open, with no empty groups", () => {
  h.workspaces = ["finances"];
  render(<SettingsHome />);
  expect(screen.getAllByRole("heading").map((heading) => heading.textContent)).toEqual([
    "Account",
    "Workspaces",
    "Intelligence",
    "App",
  ]);
  expect(screen.getAllByRole("button").map((button) => button.getAttribute("aria-label"))).toEqual([
    "Profile",
    "Security & Access",
    "Finances",
    "Agents",
    "Notifications",
    "Widgets & Siri",
    "How nohmi works",
  ]);
});

it("leaves Notifications out of a Finances account's browser list, which covers Mail", () => {
  h.workspaces = ["finances"];
  h.platform.OS = "web";
  render(<SettingsHome />);
  expect(screen.queryByRole("button", { name: "Notifications" })).toBeNull();
  expect(screen.getByRole("button", { name: "Agents" })).toBeInTheDocument();
});
