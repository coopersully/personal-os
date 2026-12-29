// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SettingsWebAddress, SettingsWebPage, SettingsWebSection } from "./web-page";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const id = "10000000-0000-4000-8000-000000000001";
const h = vi.hoisted(() => ({
  push: vi.fn(),
  params: {} as Record<string, string>,
  path: "/settings",
  width: 1280,
  desktop: false,
  canInvite: true,
}));
vi.mock("expo-router", () => ({
  router: { push: h.push },
  useLocalSearchParams: () => h.params,
  usePathname: () => h.path,
  Stack: { Screen: () => null },
  Redirect: ({ href }: { href: string }) => <a href={href}>redirect</a>,
}));
vi.mock("expo-constants", () => ({ default: {} }));
vi.mock("../../theme", () => ({
  spacing: { xs: 4, md: 12, lg: 16 },
  touchTarget: 44,
  useTheme: () => ({ ink: "black", secondary: "gray", line: "silver" }),
  workspaceColor: () => "#123456",
}));
vi.mock("../../components/icons", () => ({
  Icon: ({ name }: { name: string }) => <span data-testid={`icon-${name}`} />,
}));
vi.mock("../../components/settings-accent", () => ({
  SettingsAccentProvider: ({ workspace, children }: PropsWithChildren<{ workspace: string }>) => (
    <section aria-label={`accent ${workspace ?? "none"}`}>{children}</section>
  ),
  useSettingsAccent: () => "#123456",
}));
vi.mock("../shell/web-page", () => ({
  WebPage: ({ user }: { user: { id: string } }) => <p>{`web page for ${user.id}`}</p>,
}));
vi.mock("../shell/desktop-host", () => ({ isDesktopHost: () => h.desktop }));
vi.mock("../auth/context", () => ({
  useAuth: () => ({ state: { user: { id: "u", canManageInvitations: h.canInvite } } }),
}));
vi.mock("react-native", () => ({
  Platform: { OS: "web" },
  useWindowDimensions: () => ({ width: h.width, height: 900, fontScale: 1, scale: 2 }),
  ScrollView: ({
    children,
    ...props
  }: PropsWithChildren<{ role?: string; "aria-label"?: string }>) => (
    <nav aria-label={props.role === "navigation" ? props["aria-label"] : undefined}>{children}</nav>
  ),
  View: ({ children, ...props }: PropsWithChildren<{ "aria-current"?: "page" }>) => (
    <div aria-current={props["aria-current"]}>{children}</div>
  ),
  Text: ({ children, accessibilityRole }: PropsWithChildren<{ accessibilityRole?: string }>) =>
    accessibilityRole === "header" ? <h2>{children}</h2> : <span>{children}</span>,
  Pressable: ({
    children,
    onPress,
    accessibilityLabel,
  }: PropsWithChildren<{ onPress: () => void; accessibilityLabel: string }>) => (
    <button type="button" aria-label={accessibilityLabel} onClick={onPress}>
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
vi.mock("./home", () => ({ SettingsHome: () => <p>Settings list</p> }));
vi.mock("./settings-screen", () => ({ SettingsScreen: () => <p>Section screen</p> }));
vi.mock("./profile", () => ({ ProfileSettingsScreen: () => <p>Profile content</p> }));
vi.mock("./security", () => ({
  SecuritySettingsScreen: () => <p>Security content</p>,
  SecurityInvitationsScreen: () => <p>Invitations content</p>,
}));
vi.mock("./activity", () => ({ ActivitySettingsScreen: () => <p>Activity content</p> }));
vi.mock("../goals/settings", () => ({
  GoalsSettings: ({ initialTab = "goals" }: { initialTab?: string }) => (
    <p>Goals content {initialTab}</p>
  ),
}));
vi.mock("../rituals/settings", () => ({
  RitualsSettingsScreen: () => <p>Rituals content</p>,
  RitualHistoryScreen: () => <p>Ritual history content</p>,
  RitualTemplateEditor: ({ kind }: { kind: string }) => <p>Ritual editor {kind}</p>,
}));
vi.mock("../knowledge/screen", () => ({ MemoryScreen: () => <p>Memory content</p> }));
vi.mock("./agents-overview", () => ({ AgentsDeskScreen: () => <p>Agents content</p> }));
vi.mock("./agent-reach", () => ({ AgentReachScreen: () => <p>Who can see what content</p> }));
vi.mock("./connections", () => ({ ConnectionsSettingsScreen: () => <p>Connections content</p> }));
vi.mock("./texting", () => ({ TextingSettingsScreen: () => <p>Texting content</p> }));
vi.mock("./workspaces", () => ({
  TaskSettingsScreen: () => <p>Tasks content</p>,
  MailSettingsScreen: () => <p>Mail content</p>,
  MailRuleSettings: ({ id }: { id: string }) => <p>Mail rule {id}</p>,
  CalendarSettingsScreen: () => <p>Calendar content</p>,
  FinanceSettingsScreen: () => <p>Finances content</p>,
}));

beforeEach(() => {
  h.push.mockReset();
  h.params = {};
  h.path = "/settings";
  h.width = 1280;
  h.desktop = false;
  h.canInvite = true;
});
afterEach(cleanup);

const selected = () =>
  document.querySelector("[aria-current='page'] button")?.getAttribute("aria-label");

describe("the browser Settings page", () => {
  it.each([
    [{ page: "profile" }, "Profile content", "Profile", "none"],
    [{ page: "connections" }, "Connections content", "Connections", "none"],
    [{ page: "security" }, "Security content", "Security & Access", "none"],
    [{ page: "security", subpage: "sessions" }, "Security content", "Security & Access", "none"],
    [
      { page: "security", subpage: "invitations" },
      "Invitations content",
      "Security & Access",
      "none",
    ],
    [{ page: "activity" }, "Activity content", "Activity Log", "none"],
    [{ page: "goals" }, "Goals content goals", "Goals & Motives", "none"],
    [
      { page: "goals", subpage: "completed-outcomes" },
      "Goals content completed",
      "Goals & Motives",
      "none",
    ],
    [{ page: "memory" }, "Memory content", "Memory", "none"],
    [{ page: "rituals" }, "Rituals content", "Rituals", "none"],
    [{ page: "rituals", subpage: "ritual-morning" }, "Ritual editor morning", "Rituals", "none"],
    [{ page: "rituals", subpage: "ritual-evening" }, "Ritual editor evening", "Rituals", "none"],
    [{ page: "rituals", subpage: "ritual-history" }, "Ritual history content", "Rituals", "none"],
    [{ page: "calendar" }, "Calendar content", "Calendar", "calendar"],
    [{ page: "tasks" }, "Tasks content", "Tasks", "tasks"],
    [{ page: "mail" }, "Mail content", "Mail", "mail"],
    [{ page: "mail", review: `mail-rule:${id}` }, `Mail rule ${id}`, "Mail", "mail"],
    [{ page: "finances" }, "Finances content", "Finances", "finances"],
    [{ page: "texting" }, "Texting content", "Texting", "none"],
  ])("renders %o with its Expo screen beside the list", (params, content, row, accent) => {
    h.params = params;
    render(<SettingsWebPage />);
    expect(screen.getByText(content)).toBeTruthy();
    expect(screen.getByRole("navigation", { name: "Settings" })).toBeTruthy();
    expect(selected()).toBe(row);
    expect(screen.getByRole("region", { name: `accent ${accent}` })).toBeTruthy();
  });

  it.each([
    [{ page: "connections", subpage: "agent-settings" }, "Agents content"],
    [{ page: "security", subpage: "workspace-access" }, "Who can see what content"],
  ])("gives %o the whole window, without the list", (params, content) => {
    h.params = params;
    render(<SettingsWebPage />);
    expect(screen.getByText(content)).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "Settings" })).toBeNull();
  });

  it("opens Agents for the old list of connected agents", () => {
    h.params = { page: "connections", subpage: "agent-connections" };
    render(<SettingsWebPage />);
    expect(screen.getByRole("link", { name: "redirect" })).toHaveAttribute(
      "href",
      "/settings?page=connections&subpage=agent-settings",
    );
  });

  it("links every row to its canonical address and lists the web pages for this host", () => {
    h.params = { page: "profile" };
    const view = render(<SettingsWebPage />);
    const links: [string, string][] = [
      ["Profile", "/settings?page=profile"],
      ["Connections", "/settings?page=connections"],
      ["Security & Access", "/settings?page=security"],
      ["Friends", "/settings/friends"],
      ["Activity Log", "/settings?page=activity"],
      ["Goals & Motives", "/settings?page=goals"],
      ["Rituals", "/settings?page=rituals"],
      ["Memory", "/settings?page=memory"],
      ["Tasks", "/settings?page=tasks"],
      ["Mail", "/settings?page=mail"],
      ["Calendar", "/settings?page=calendar"],
      ["Finances", "/settings?page=finances"],
      ["Agents", "/settings?page=connections&subpage=agent-settings"],
      ["Texting", "/settings?page=texting"],
      ["Tour nohmi", "/settings/workspace-tour"],
      ["Desktop App", "/settings?page=desktop"],
    ];
    for (const [label, href] of links) {
      fireEvent.click(screen.getByRole("button", { name: label }));
      expect(h.push).toHaveBeenLastCalledWith(href);
    }
    // iPhone-only pages have no browser screen.
    expect(screen.queryByRole("button", { name: "Notifications" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Widgets & Siri" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Desktop Pet" })).toBeNull();
    fireEvent.change(screen.getByLabelText("Search settings"), { target: { value: "desktop" } });
    expect(screen.getByRole("button", { name: "Desktop App" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Profile" })).toBeNull();
    view.unmount();

    h.desktop = true;
    render(<SettingsWebPage />);
    for (const [label, page] of [
      ["Desktop App", "desktop"],
      ["Desktop Notifications", "notifications"],
      ["Desktop Pet", "pet"],
      ["Wallpaper", "wallpaper"],
    ]) {
      fireEvent.click(screen.getByRole("button", { name: label }));
      expect(h.push).toHaveBeenLastCalledWith(`/settings?page=${page}`);
    }
  });

  it("opens bare /settings on Profile when wide and on the list when narrow", () => {
    const wide = render(<SettingsWebPage />);
    expect(screen.getByText("Profile content")).toBeTruthy();
    wide.unmount();
    h.width = 390;
    render(<SettingsWebPage />);
    expect(screen.getByText("Settings list")).toBeTruthy();
    expect(screen.queryByText("Profile content")).toBeNull();
  });

  it("shows a narrow page under a way back to the list", () => {
    h.width = 390;
    h.params = { page: "security" };
    render(<SettingsWebPage />);
    expect(screen.getByText("Security content")).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "Settings" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Back to Settings" }));
    expect(h.push).toHaveBeenLastCalledWith("/settings");
  });

  it("sends an account that cannot invite from Invitations to Profile, as the web page does", () => {
    h.canInvite = false;
    h.params = { page: "security", subpage: "invitations" };
    render(<SettingsWebPage />);
    expect(screen.getByRole("link", { name: "redirect" })).toHaveAttribute(
      "href",
      "/settings?page=profile",
    );
    expect(screen.queryByText("Invitations content")).toBeNull();
  });

  it("opens Profile for Appearance, as the web page does", () => {
    h.params = { page: "appearance" };
    render(<SettingsWebPage />);
    expect(screen.getByRole("link", { name: "redirect" })).toHaveAttribute(
      "href",
      "/settings?page=profile",
    );
    expect(selected()).toBe("Profile");
  });

  it("explains device notifications on a browser and renders the real panel on the Mac", () => {
    h.params = { page: "notifications" };
    const view = render(<SettingsWebPage />);
    expect(screen.getByText(/manage notifications on that device/)).toBeVisible();
    expect(screen.queryByText("web page for u")).toBeNull();
    h.desktop = true;
    view.rerender(<SettingsWebPage />);
    expect(screen.getByText("web page for u")).toBeTruthy();
  });
  it("draws the Mac app's own pages beside the list", () => {
    h.params = { page: "desktop" };
    render(<SettingsWebPage />);
    expect(screen.getByText("web page for u")).toBeTruthy();
    expect(selected()).toBe("Desktop App");
  });
});

describe("Expo Settings addresses in the browser", () => {
  it.each([
    ["/settings/agents/access", {}, "/settings?page=security&subpage=workspace-access"],
    [
      "/settings/rituals/edit",
      { kind: "evening" },
      "/settings?page=rituals&subpage=ritual-evening",
    ],
    ["/settings/mail/rule", { id }, `/settings?page=mail&review=mail-rule%3A${id}`],
    ["/memory", {}, "/settings?page=memory"],
  ])("replaces %s with its canonical address", (path, params, href) => {
    h.path = path;
    h.params = params;
    render(
      <SettingsWebAddress>
        <p>screen</p>
      </SettingsWebAddress>,
    );
    expect(screen.getByRole("link", { name: "redirect" })).toHaveAttribute("href", href);
    expect(screen.queryByText("screen")).toBeNull();
  });

  it("renders an address without a canonical form inside the Settings frame", () => {
    h.path = "/settings/rituals/edit";
    h.params = { kind: "noon" };
    render(
      <SettingsWebAddress selected="rituals">
        <p>screen</p>
      </SettingsWebAddress>,
    );
    expect(screen.getByText("screen")).toBeTruthy();
    expect(selected()).toBe("Rituals");
  });

  it("reads a section route without its dynamic segment", () => {
    h.path = "/settings/profile";
    h.params = { section: "profile" };
    const canonical = render(<SettingsWebSection />);
    expect(screen.getByRole("link", { name: "redirect" })).toHaveAttribute(
      "href",
      "/settings?page=profile",
    );
    canonical.unmount();
    h.path = "/settings/friends";
    h.params = { section: "friends" };
    render(<SettingsWebSection />);
    expect(screen.getByText("Section screen")).toBeTruthy();
    expect(selected()).toBe("Friends");
  });
});
