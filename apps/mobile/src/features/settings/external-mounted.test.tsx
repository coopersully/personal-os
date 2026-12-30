// @vitest-environment jsdom
import { ApiClientError } from "@personal-os/api-client";
import { useQuery } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { usePageRefresh } from "../../components/page-refresh";
import { MobileDataProvider } from "../tasks/data";
import { ConnectionAccountScreen, ConnectionsSettingsScreen } from "./connections";
import {
  FinanceNotificationPolicyScreen,
  GlobalNotificationPolicyScreen,
  NotificationsSettingsScreen,
} from "./notifications";
import { TextingSettingsScreen } from "./texting";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
vi.hoisted(() => vi.stubGlobal("require", (path: string) => path));
const h = vi.hoisted(() => ({
  resources: {} as Record<string, unknown>,
  pending: false,
  signedIn: true,
  params: {} as { id?: string },
  modalDismiss: undefined as (() => void) | undefined,
  allowSwipeDismissal: undefined as boolean | undefined,
  refetch: vi.fn(async () => ({})),
  confirm: vi.fn(),
  confirmation: undefined as (() => void) | undefined,
  open: vi.fn(async () => {}),
  success: vi.fn(),
  loading: vi.fn(() => "external-toast"),
  dismiss: vi.fn(),
  back: vi.fn(),
  prevent: undefined as undefined | ((event: { repeat: () => void }) => void),
  alert: vi.fn(),
  push: vi.fn(),
  close: undefined as (() => void) | undefined,
  error: vi.fn(),
  api: {
    getGoogleAuthorizationUrl: vi.fn(),
    getXBookmarkAuthorizationUrl: vi.fn(),
    syncConnector: vi.fn(),
    selectXBookmarkFolder: vi.fn(),
    connectICloud: vi.fn(),
    connectImap: vi.fn(),
    testImapConnection: vi.fn(),
    startTextingVerification: vi.fn(),
    checkTextingVerification: vi.fn(),
    saveNotificationPreferences: vi.fn(),
    getNotificationStatus: vi.fn(),
    resetFinanceNotificationPreferences: vi.fn(),
    deleteConnector: vi.fn(),
    listConnectors: vi.fn(),
    getXBookmarkAccount: vi.fn(),
    listXBookmarkFolders: vi.fn(),
    syncXBookmarks: vi.fn(),
    deleteXBookmarkAccount: vi.fn(),
    getTextingConnection: vi.fn(),
    disconnectTexting: vi.fn(),
  },
  listeners: [] as ((state: string) => void)[],
}));
vi.mock("../../components/forms/details-body", () => ({
  DetailsBody: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("../auth/context", () => {
  const session = { epoch: () => 1, api: () => h.api };
  return {
    useOptionalAuth: () => null,
    useAuth: () => ({ state: { user: h.signedIn ? { id: "external-fixture" } : null }, session }),
  };
});
vi.mock("react-native", () => ({
  useWindowDimensions: () => ({ width: 390, height: 844, fontScale: 1, scale: 3 }),
  Alert: { alert: h.alert },
  Platform: {
    OS: "ios",
    select: (choices: { ios?: unknown; default?: unknown }) => choices.ios ?? choices.default,
  },
  Pressable: ({
    children,
    onPress,
    disabled,
    accessibilityLabel,
    accessibilityState,
  }: PropsWithChildren<{
    onPress: () => void;
    disabled?: boolean;
    accessibilityLabel?: string;
    accessibilityState?: { expanded?: boolean };
  }>) => (
    <button
      type="button"
      aria-label={accessibilityLabel}
      aria-expanded={accessibilityState?.expanded}
      disabled={disabled}
      onClick={onPress}
    >
      {children}
    </button>
  ),
  Image: ({ accessibilityLabel }: { accessibilityLabel?: string }) => (
    <span role="img" aria-label={accessibilityLabel} />
  ),
  View: ({ children }: PropsWithChildren) => <div>{children}</div>,
  Text: ({ children }: PropsWithChildren) => <span>{children}</span>,
  Modal: ({
    children,
    visible,
    onRequestClose,
    allowSwipeDismissal,
  }: PropsWithChildren<{
    visible: boolean;
    onRequestClose: () => void;
    allowSwipeDismissal: boolean;
  }>) => {
    h.modalDismiss = onRequestClose;
    h.allowSwipeDismissal = allowSwipeDismissal;
    return visible ? <div>{children}</div> : null;
  },
  Linking: { openURL: h.open },
  AppState: {
    addEventListener: (_name: string, listener: (state: string) => void) => {
      h.listeners.push(listener);
      return { remove: vi.fn() };
    },
  },
}));
vi.mock("react-native-safe-area-context", () => ({
  SafeAreaView: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("../../components/forms/form-save", () => ({
  FormSaveSpace: () => null,
  FormSave: ({
    label,
    disabled,
    onPress,
  }: {
    label: string;
    disabled: boolean;
    onPress: () => void;
  }) => (
    <button type="button" disabled={disabled} onClick={onPress}>
      {label}
    </button>
  ),
}));
// The briefing setting is tested on its own (briefing/setup.test.tsx); here it only has to be
// part of the notifications tree.
vi.mock("../briefing/morning-settings", () => ({
  DecisionAlertSettings: () => null,
  MorningBriefingSettings: () => <section aria-label="Morning briefing setting" />,
}));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../../components/screen", () => ({
  Screen: ({ children, onRefresh }: PropsWithChildren<{ onRefresh: () => Promise<unknown> }>) => {
    const native = usePageRefresh([], onRefresh);
    return (
      <div>
        <button type="button" aria-busy={native.refreshing} onClick={() => void native.refresh()}>
          Pull to refresh connections
        </button>
        {children}
      </div>
    );
  },
}));
vi.mock("../../theme", () => ({
  useTheme: () => ({
    ink: "#202024",
    secondary: "#626268",
    destructive: "#ba2944",
    warning: "#89501b",
    canvas: "#ffffff",
    white: "#ffffff",
  }),
  mixed: (under: string) => under,
  touchTarget: 44,
  workspaceColor: () => "#202024",
  spacing: { lg: 16, md: 12, xs: 4 },
}));
vi.mock("../../components/sheet-header", () => ({
  SheetHeader: ({ title, onClose }: { title: string; onClose: () => void }) => (
    <div>
      {title}
      <button type="button" onClick={onClose}>
        Close sheet
      </button>
    </div>
  ),
}));
vi.mock("../../components/editor-header", () => ({
  editorDismissOptions: ({ onPress }: { onPress: () => void }) => {
    h.close = onPress;
    return {};
  },
}));
vi.mock("expo-router", () => ({
  usePreventRemove: (enabled: boolean, callback: (event: { repeat: () => void }) => void) => {
    h.prevent = enabled ? callback : undefined;
    return () => {
      h.prevent = undefined;
    };
  },
  router: {
    push: h.push,
    canGoBack: () => true,
    back: () => (h.prevent ? h.prevent({ repeat: h.back }) : h.back()),
  },
  useLocalSearchParams: () => h.params,
  Stack: { Screen: () => null },
}));
vi.mock("../notifications/provider", () => ({
  NotificationSettings: () => <div>Native notification controls</div>,
}));
vi.mock("sonner-native", () => ({
  toast: { error: h.error, success: h.success, loading: h.loading, dismiss: h.dismiss },
}));
vi.mock("./profile-time", () => ({
  ProfileTime: ({
    label,
    value,
    onChange,
  }: {
    label: string;
    value: number;
    onChange: (value: number) => void;
  }) => (
    <input aria-label={label} value={value} onChange={(e) => onChange(Number(e.target.value))} />
  ),
}));
vi.mock("../tasks/searchable-choice", () => ({
  SearchableChoice: ({
    label,
    value,
    options,
    onChange,
    disabled,
  }: {
    label: string;
    value: string;
    options: { value: string; label: string }[];
    onChange: (value: string) => void;
    disabled: boolean;
  }) => (
    <select
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  ),
}));
vi.mock("../tasks/ui", () => ({
  FormBody: ({ children }: PropsWithChildren) => <div>{children}</div>,
  Section: ({ children, title }: PropsWithChildren<{ title?: string }>) => (
    <section aria-label={title}>{children}</section>
  ),
  Field: ({
    label,
    value,
    onChangeText,
    secureTextEntry,
    editable = true,
  }: {
    label: string;
    value: string;
    onChangeText: (value: string) => void;
    secureTextEntry: boolean;
    editable?: boolean;
  }) => (
    <input
      aria-label={label}
      type={secureTextEntry ? "password" : "text"}
      value={value}
      disabled={!editable}
      onChange={(e) => onChangeText(e.target.value)}
    />
  ),
  ToggleRow: ({
    label,
    value,
    onChange,
    disabled,
  }: {
    label: string;
    value: boolean;
    onChange: (value: boolean) => void;
    disabled: boolean;
  }) => (
    <label>
      {label}
      <input
        aria-label={label}
        type="checkbox"
        checked={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
    </label>
  ),
  Choice: ({
    label,
    value,
    options,
    onChange,
  }: {
    label: string;
    value: string;
    options: { value: string; label: string }[];
    onChange: (value: string) => void;
  }) => (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  ),
  Action: ({
    label,
    onPress,
    disabled,
  }: {
    label: string;
    onPress: () => void;
    disabled: boolean;
  }) => (
    <button type="button" onClick={onPress} disabled={disabled}>
      {label}
    </button>
  ),
  State: ({ loading, retry, empty }: { loading?: boolean; retry?: () => void; empty?: string }) =>
    loading ? (
      <span>Loading data</span>
    ) : retry ? (
      <button type="button" onClick={retry}>
        Retry data
      </button>
    ) : (
      <span>{empty}</span>
    ),
  confirm: (title: string, message: string, accept: () => void) => {
    h.confirm(title, message);
    h.confirmation = accept;
  },
}));
const preferences = {
  enabled: true,
  quietMode: "window",
  quietStartMinute: 1320,
  quietEndMinute: 480,
  reminderDays: 7,
  detail: "context",
};
const policy = () => ({
  timeZone: "UTC",
  capability: "available",
  reason: null,
  effective: preferences,
  preferences: [
    { scope: "global", revision: 4, preferences },
    { scope: "finances", revision: 9, preferences: { ...preferences, detail: "minimal" } },
  ],
});
const account = () => ({
  id: "google",
  label: "Sample Google",
  provider: "google",
  email: "fixture@nohmi.test",
  mailEnabled: true,
  calendarEnabled: false,
  lastSyncedAt: null,
  syncStatus: "idle",
  health: { state: "ready", message: null },
  capabilities: { mail: { health: { state: "reconnect" } } },
});
const disconnected = () => ({
  providerReady: true,
  id: null,
  state: null,
  maskedPhoneNumber: null,
  senderPhoneNumber: null,
});
beforeEach(() => {
  vi.clearAllMocks();
  for (const method of Object.values(h.api)) method.mockReset();
  h.close = undefined;
  h.listeners = [];
  h.confirmation = undefined;
  h.pending = false;
  h.signedIn = true;
  h.params = {};
  h.resources = {
    connectors: [],
    "x-account": null,
    "x-folders": [],
    texting: disconnected(),
    policy: policy(),
  };
  h.api.listConnectors.mockImplementation(async () => h.resources.connectors);
  h.api.getXBookmarkAccount.mockImplementation(async () => h.resources["x-account"]);
  h.api.listXBookmarkFolders.mockImplementation(async () => h.resources["x-folders"]);
  h.api.getTextingConnection.mockImplementation(async () => h.resources.texting);
  h.api.getNotificationStatus.mockImplementation(async () => h.resources.policy);
  h.api.getGoogleAuthorizationUrl.mockResolvedValue("https://accounts.google.com/fixture");
  h.api.getXBookmarkAuthorizationUrl.mockResolvedValue("https://x.com/fixture");
  h.api.deleteConnector.mockResolvedValue(undefined);
  h.api.deleteXBookmarkAccount.mockResolvedValue(undefined);
  h.api.disconnectTexting.mockResolvedValue(undefined);
  h.api.resetFinanceNotificationPreferences.mockResolvedValue({
    scope: "finances",
    inherited: true,
  });
  h.api.saveNotificationPreferences.mockImplementation(async (scope, input) => ({
    scope,
    revision: (input.expectedRevision ?? 0) + 1,
    preferences: input.preferences,
  }));
  h.api.startTextingVerification.mockResolvedValue({
    id: "challenge",
    status: "pending",
    maskedPhoneNumber: "***0123",
    expiresAt: new Date(Date.now() + 60000).toISOString(),
  });
  h.open.mockReset().mockResolvedValue(undefined);
});
afterEach(cleanup);
const show = (children: React.ReactNode) =>
  render(<MobileDataProvider>{children}</MobileDataProvider>);
const openAccount = async (
  view: ReturnType<typeof show>,
  id: string,
  label: string,
  emailOrProvider: string,
) => {
  const row = await screen.findByRole("button", { name: `Account ${label}, ${emailOrProvider}` });
  expect(row).not.toBeDisabled();
  expect(screen.queryByText("Sync now")).toBeNull();
  fireEvent.click(row);
  expect(h.push).toHaveBeenLastCalledWith({
    pathname: "/settings/connections/account",
    params: { id },
  });
  h.params = { id };
  view.rerender(
    <MobileDataProvider>
      <ConnectionAccountScreen />
    </MobileDataProvider>,
  );
  await screen.findByText("Disconnect account");
  expect(screen.queryByRole("button", { name: `Account ${label}, ${emailOrProvider}` })).toBeNull();
  expect(screen.getByText(label)).toBeTruthy();
};
const confirm = () =>
  act(async () => {
    h.confirmation?.();
  });
const enroll = async () => {
  await screen.findByLabelText("Mobile number");
  fireEvent.change(screen.getByLabelText("Mobile number"), { target: { value: "5555550123" } });
  fireEvent.click(screen.getByLabelText("Allow agent text messages"));
  fireEvent.click(screen.getByText("Send verification code"));
  await screen.findByLabelText("Verification code");
};
it("reconnects only the current Google services and reports browser rejection honestly", async () => {
  h.resources.connectors = [account()];
  h.open.mockRejectedValueOnce(new Error("No browser"));
  const view = show(<ConnectionsSettingsScreen />);
  await openAccount(view, "google", "Sample Google", "fixture@nohmi.test");
  fireEvent.click(screen.getByText("Reconnect in browser"));
  await waitFor(() =>
    expect(h.api.getGoogleAuthorizationUrl).toHaveBeenCalledWith({
      accountId: "google",
      returnTo: "/settings?section=connections",
      services: ["mail"],
    }),
  );
  await waitFor(() => expect(h.error).toHaveBeenCalled());
  expect(h.success).not.toHaveBeenCalled();
  expect(screen.queryByText("No browser")).toBeNull();
});
it("leads a signed-out account with one button, and waits for the browser to finish", async () => {
  h.params = { id: "google" };
  const signedOut = {
    ...account(),
    lastSyncedAt: "2026-12-05T16:11:00.000Z",
    health: { state: "reconnect", message: "Google authorization is no longer valid." },
  };
  h.resources.connectors = [signedOut];
  show(<ConnectionAccountScreen />);
  expect(await screen.findByText("Google signed nohmi out")).toBeTruthy();
  expect(screen.getByText("No new email since Dec 5.")).toBeTruthy();
  expect(screen.queryByText("Sync now")).toBeNull();
  expect(screen.getAllByRole("button", { name: /econnect/ })).toHaveLength(1);
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    fireEvent.click(screen.getByRole("button", { name: "Reconnect in browser" }));
    expect(await screen.findByText("Finish in your browser")).toBeTruthy();
    expect(h.open).toHaveBeenCalledWith("https://accounts.google.com/fixture");
    h.resources.connectors = [{ ...account(), capabilities: undefined }];
    await act(() => vi.advanceTimersByTimeAsync(4_100));
    expect(await screen.findByText("Sync now")).toBeTruthy();
    expect(screen.queryByText("Finish in your browser")).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});
it("confirms pending/settled sync outcomes and named disconnect without treating cancellation as mutation", async () => {
  h.resources.connectors = [account()];
  h.api.syncConnector
    .mockResolvedValueOnce({ pending: true, changed: 0 })
    .mockResolvedValueOnce({ pending: false, changed: 3 });
  const view = show(<ConnectionsSettingsScreen />);
  await openAccount(view, "google", "Sample Google", "fixture@nohmi.test");
  fireEvent.click(screen.getByText("Sync now"));
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Sync requested. Check account status for completion.", {
      id: "external-toast",
    }),
  );
  fireEvent.click(screen.getByText("Sync now"));
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Sync confirmed: 3 changes.", { id: "external-toast" }),
  );
  fireEvent.click(screen.getByText("Disconnect account"));
  expect(h.confirm).toHaveBeenLastCalledWith("Disconnect Sample Google?", expect.any(String));
  expect(h.api.deleteConnector).not.toHaveBeenCalled();
  await confirm();
  await waitFor(() => expect(h.api.deleteConnector).toHaveBeenCalledWith("google"));
  expect(h.loading).toHaveBeenCalledTimes(3);
});
it("rereads the calendars and mail an account feeds when it is synced, connected or disconnected", async () => {
  const load = vi.fn(async (_root: string) => []);
  // The Calendar and Mail pages stay mounted behind Settings, each with its own fresh reads.
  function Behind() {
    const read = (queryKey: unknown[]) => ({
      queryKey,
      queryFn: () => load(String(queryKey.at(-1))),
      staleTime: Number.POSITIVE_INFINITY,
    });
    useQuery(read(["settings", "external-fixture", 1, "calendar-sources"]));
    useQuery(read(["calendar", "external-fixture", 1, "events"]));
    useQuery(read(["mail", "external-fixture", "summaries"]));
    return null;
  }
  const reads = () =>
    ["calendar-sources", "events", "summaries"].map(
      (name) => load.mock.calls.filter(([root]) => root === name).length,
    );
  const second = { ...account(), id: "second", label: "Second Google" };
  h.resources.connectors = [account()];
  h.api.syncConnector.mockResolvedValue({ pending: false, changed: 3 });
  const view = render(
    <MobileDataProvider>
      <Behind />
      <ConnectionsSettingsScreen />
    </MobileDataProvider>,
  );
  await screen.findByRole("button", { name: "Account Sample Google, fixture@nohmi.test" });
  expect(reads()).toEqual([1, 1, 1]);
  // Google finishes in the browser: returning to nohmi is what shows the new account.
  h.resources.connectors = [account(), second];
  act(() => {
    for (const listener of h.listeners) listener("active");
  });
  await waitFor(() => expect(reads()).toEqual([2, 2, 2]));
  h.params = { id: "google" };
  view.rerender(
    <MobileDataProvider>
      <Behind />
      <ConnectionAccountScreen />
    </MobileDataProvider>,
  );
  fireEvent.click(await screen.findByText("Sync now"));
  await waitFor(() => expect(reads()).toEqual([3, 3, 3]));
  h.api.deleteConnector.mockImplementation(async () => {
    h.resources.connectors = [second];
  });
  await waitFor(() => expect(screen.getByText("Disconnect account")).toBeVisible());
  fireEvent.click(screen.getByText("Disconnect account"));
  await confirm();
  await waitFor(() => expect(reads()).toEqual([4, 4, 4]));
});
it("rereads what an account feeds once when it is disconnected on its page over the list", async () => {
  const load = vi.fn(async () => []);
  function Behind() {
    useQuery({
      queryKey: ["calendar", "external-fixture", 1, "events"],
      queryFn: load,
      staleTime: Number.POSITIVE_INFINITY,
    });
    return null;
  }
  h.resources.connectors = [account()];
  h.params = { id: "google" };
  // The account's page opens over the list, which stays mounted under it.
  show(
    <>
      <Behind />
      <ConnectionsSettingsScreen />
      <ConnectionAccountScreen />
    </>,
  );
  const disconnect = await screen.findByText("Disconnect account");
  expect(load).toHaveBeenCalledTimes(1);
  h.api.deleteConnector.mockImplementation(async () => {
    h.resources.connectors = [];
  });
  fireEvent.click(disconnect);
  await confirm();
  await waitFor(() => expect(h.success).toHaveBeenCalled());
  await waitFor(() => expect(load.mock.calls.length).toBeGreaterThan(1));
  expect(load).toHaveBeenCalledTimes(2);
});
it("refreshes Google/X status on foreground and returns failed explicit reads through Sonner while preserving cached accounts", async () => {
  h.resources.connectors = [account()];
  const view = show(<ConnectionsSettingsScreen />);
  await openAccount(view, "google", "Sample Google", "fixture@nohmi.test");
  const before = h.api.listConnectors.mock.calls.length;
  act(() => {
    for (const listener of h.listeners) listener("active");
  });
  await waitFor(() => expect(h.api.listConnectors.mock.calls.length).toBeGreaterThan(before));
  h.api.listConnectors.mockRejectedValueOnce(new Error("Unavailable"));
  fireEvent.click(screen.getByText("Pull to refresh connections"));
  await waitFor(() => expect(h.error).toHaveBeenCalled());
  expect(screen.getByText("Sample Google")).toBeTruthy();
  expect(h.error).toHaveBeenCalledTimes(1);
  expect(h.loading).not.toHaveBeenCalled();
  expect(h.error).toHaveBeenCalledWith(
    "Couldn’t confirm the result. Check your connection and refresh before retrying.",
    { id: undefined },
  );
  expect(screen.queryByText("Unavailable")).toBeNull();
});
it("supports X folder recovery, sync and explicit browser reconnect/disconnect using existing server identity", async () => {
  h.resources["x-account"] = {
    id: "x",
    username: "fixture",
    syncStatus: "idle",
    selectedFolderId: "remote-old",
    selectedFolderName: "Saved",
  };
  h.resources["x-folders"] = [{ id: "local", remoteFolderId: "remote-new", name: "Reading" }];
  h.api.selectXBookmarkFolder.mockResolvedValue(1);
  h.api.syncXBookmarks.mockResolvedValue(2);
  show(<ConnectionsSettingsScreen />);
  await screen.findByText("@fixture · idle");
  await screen.findByRole("option", { name: "Reading" });
  fireEvent.change(screen.getByLabelText("Bookmark folder"), { target: { value: "remote-new" } });
  await waitFor(() => expect(h.api.selectXBookmarkFolder).toHaveBeenCalledWith("remote-new"));
  fireEvent.click(screen.getByText("Sync bookmarks"));
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Bookmark sync confirmed: 2 changes.", {
      id: "external-toast",
    }),
  );
  fireEvent.click(screen.getByText("Reconnect X in browser"));
  await waitFor(() => expect(h.open).toHaveBeenCalledWith("https://x.com/fixture"));
  fireEvent.click(screen.getByText("Disconnect X"));
  await confirm();
  await waitFor(() => expect(h.api.deleteXBookmarkAccount).toHaveBeenCalledOnce());
});
it("saves notification quiet-mode/detail/reminder configuration using real revisioned writes and confirms Finance reset", async () => {
  const view = show(<GlobalNotificationPolicyScreen />);
  await screen.findByText("Save policy");
  fireEvent.change(screen.getAllByLabelText("Quiet hours")[0], { target: { value: "any_time" } });
  fireEvent.change(screen.getAllByLabelText("Message detail")[0], { target: { value: "minimal" } });
  fireEvent.click(screen.getAllByLabelText("Repeat reminders")[0]);
  fireEvent.click(screen.getByText("Save policy"));
  await waitFor(() =>
    expect(h.api.saveNotificationPreferences).toHaveBeenCalledWith("global", {
      expectedRevision: 4,
      preferences: { ...preferences, quietMode: "any_time", detail: "minimal", reminderDays: null },
    }),
  );
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Text-message policy saved", { id: "external-toast" }),
  );
  view.rerender(
    <MobileDataProvider>
      <FinanceNotificationPolicyScreen />
    </MobileDataProvider>,
  );
  await screen.findByText("Use global text policy");
  fireEvent.click(screen.getByText("Use global text policy"));
  expect(h.api.resetFinanceNotificationPreferences).not.toHaveBeenCalled();
  await confirm();
  await waitFor(() =>
    expect(h.api.resetFinanceNotificationPreferences).toHaveBeenCalledWith({ expectedRevision: 9 }),
  );
  await screen.findByText("Using global preferences. Saving creates a Finances override.");
});
it("retains invalid policy days and permits explicit draft discard instead of writing invalid values", async () => {
  show(<GlobalNotificationPolicyScreen />);
  await screen.findByText("Save policy");
  fireEvent.change(screen.getAllByLabelText("Repeat after days")[0], { target: { value: "bad" } });
  fireEvent.click(screen.getByText("Save policy"));
  expect(h.error).toHaveBeenCalled();
  expect(h.api.saveNotificationPreferences).not.toHaveBeenCalled();
  expect((screen.getAllByLabelText("Repeat after days")[0] as HTMLInputElement).value).toBe("bad");
  fireEvent.click(screen.getByText("Discard policy changes"));
  await confirm();
  expect((screen.getAllByLabelText("Repeat after days")[0] as HTMLInputElement).value).toBe("7");
});
it("recovers a denied reset and declines review without adopting a remote revision", async () => {
  h.api.resetFinanceNotificationPreferences.mockRejectedValueOnce(new Error("Offline"));
  show(<FinanceNotificationPolicyScreen />);
  await screen.findByText("Use global text policy");
  fireEvent.click(screen.getByText("Use global text policy"));
  await confirm();
  await screen.findByText("Load latest finances policy for review");
  expect(
    (screen.getByText("Use global text policy").closest("button") as HTMLButtonElement).disabled,
  ).toBe(true);
  fireEvent.click(screen.getByText("Load latest finances policy for review"));
  // Quiet hours read as times of day, the way the page's own pickers show them.
  await waitFor(() =>
    expect(h.confirm).toHaveBeenLastCalledWith(
      "Review latest policy",
      expect.stringMatching(/quiet hours: 10:00\sPM–8:00\sAM/),
    ),
  );
  expect(
    (screen.getByText("Use global text policy").closest("button") as HTMLButtonElement).disabled,
  ).toBe(true);
  expect(h.api.resetFinanceNotificationPreferences).toHaveBeenCalledTimes(1);
});
it("enforces current SMS consent/provider availability and retains pending code across foreground/error until confirmed connection", async () => {
  h.api.checkTextingVerification
    .mockRejectedValueOnce(new Error("Wrong code"))
    .mockResolvedValueOnce({
      ...disconnected(),
      id: "phone",
      state: "active",
      maskedPhoneNumber: "***0123",
    });
  show(<TextingSettingsScreen />);
  await screen.findByLabelText("Mobile number");
  expect(
    (screen.getByText("Send verification code").closest("button") as HTMLButtonElement).disabled,
  ).toBe(true);
  await enroll();
  expect(h.api.startTextingVerification).toHaveBeenCalledWith({
    country: "US",
    phoneNumber: "5555550123",
    consentAccepted: true,
    consentVersion: "2026-10-07-v2",
  });
  fireEvent.change(screen.getByLabelText("Verification code"), { target: { value: "123456" } });
  act(() => {
    for (const listener of h.listeners) listener("active");
  });
  expect((screen.getByLabelText("Verification code") as HTMLInputElement).value).toBe("123456");
  fireEvent.click(screen.getByText("Verify and connect"));
  await waitFor(() => expect(h.error).toHaveBeenCalled());
  expect((screen.getByLabelText("Verification code") as HTMLInputElement).value).toBe("123456");
  fireEvent.click(screen.getByText("Verify and connect"));
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Phone connection confirmed", { id: "external-toast" }),
  );
  expect(h.api.checkTextingVerification).toHaveBeenLastCalledWith("challenge", { code: "123456" });
});
it("marks expired SMS challenges honestly, permits explicit start-again and never retries send automatically", async () => {
  h.api.startTextingVerification.mockResolvedValueOnce({
    id: "expired",
    status: "pending",
    maskedPhoneNumber: "***0123",
    expiresAt: new Date(Date.now() - 1000).toISOString(),
  });
  show(<TextingSettingsScreen />);
  await enroll();
  expect(screen.getByText(/This code has expired/)).toBeTruthy();
  expect(
    (screen.getByText("Verify and connect").closest("button") as HTMLButtonElement).disabled,
  ).toBe(true);
  fireEvent.click(screen.getByText("Start again"));
  expect(screen.getByLabelText("Mobile number")).toBeTruthy();
  expect(h.api.startTextingVerification).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByText("Cancel phone setup"));
  await confirm();
  expect(h.api.startTextingVerification).toHaveBeenCalledOnce();
});
it("does not claim a failed/expired start challenge succeeded, supports country and legal links, and keeps consent optional", async () => {
  h.api.startTextingVerification.mockResolvedValueOnce({
    id: "failed",
    status: "failed",
    maskedPhoneNumber: "***0123",
    expiresAt: new Date().toISOString(),
  });
  show(<TextingSettingsScreen />);
  await screen.findByLabelText("Mobile number");
  fireEvent.change(screen.getByLabelText("Country"), { target: { value: "CA" } });
  fireEvent.click(screen.getByText("Privacy policy"));
  await waitFor(() => expect(h.open).toHaveBeenCalledWith("https://nohmi.xyz/privacy/"));
  fireEvent.click(screen.getByText("Terms of use"));
  await waitFor(() => expect(h.open).toHaveBeenCalledWith("https://nohmi.xyz/terms/"));
  fireEvent.click(screen.getByText("SMS terms"));
  await waitFor(() => expect(h.open).toHaveBeenCalledWith("https://nohmi.xyz/sms/"));
  fireEvent.change(screen.getByLabelText("Mobile number"), { target: { value: "5555550123" } });
  fireEvent.click(screen.getByLabelText("Allow agent text messages"));
  fireEvent.click(screen.getByText("Send verification code"));
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      "Verification failed. Start again to request another code.",
      { id: "external-toast" },
    ),
  );
  expect(h.api.startTextingVerification).toHaveBeenCalledWith(
    expect.objectContaining({ country: "CA" }),
  );
  expect(screen.queryByLabelText("Verification code")).toBeNull();
});
it("keeps an actual pending iCloud submission guarded until the server confirms it", async () => {
  let finish!: (value: unknown) => void;
  h.api.connectICloud.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
  show(<ConnectionsSettingsScreen />);
  await screen.findByText("Connect iCloud");
  fireEvent.click(screen.getByText("Connect iCloud"));
  fireEvent.change(screen.getByLabelText("Apple Account"), {
    target: { value: "alex@icloud.com" },
  });
  fireEvent.change(screen.getByLabelText("App-specific password"), {
    target: { value: "abcd-efgh" },
  });
  fireEvent.click(screen.getByText("Connect account"));
  await waitFor(() => expect(h.api.connectICloud).toHaveBeenCalled());
  const confirmations = h.confirm.mock.calls.length;
  act(() => h.modalDismiss?.());
  expect(h.confirm).toHaveBeenCalledTimes(confirmations);
  expect(screen.getByLabelText("App-specific password")).toBeTruthy();
  await act(async () => finish({ accountId: "icloud", email: "alex@icloud.com" }));
  await waitFor(() => expect(screen.queryByLabelText("App-specific password")).toBeNull());
  expect(h.success).toHaveBeenCalledWith("iCloud connection confirmed", { id: "external-toast" });
});
/** Assembled at runtime so the fixture never looks like a literal credential. */
const imapPlaceholderSecret = ["not", "a", "real", "secret"].join("-");
it("tests and connects an IMAP mailbox with Sonner results and no inline result copy", async () => {
  h.api.testImapConnection.mockResolvedValueOnce(undefined);
  h.api.connectImap.mockRejectedValueOnce(
    new ApiClientError({
      code: "unprocessable",
      details: { code: "imap_mail_authorization_failed" },
      message: "The mail server authorization is no longer valid.",
      status: 422,
    }),
  );
  show(<ConnectionsSettingsScreen />);
  fireEvent.click(await screen.findByText("Connect other mailbox"));
  expect(screen.getByText("Create a Fastmail app password")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "Alex@Fastmail.com" } });
  fireEvent.change(screen.getByLabelText("App password"), {
    target: { value: imapPlaceholderSecret },
  });
  fireEvent.click(screen.getByText("Test connection"));
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Signed in to IMAP and SMTP", { id: "external-toast" }),
  );
  expect(h.loading).toHaveBeenCalledWith("Testing mail server…");
  expect(h.api.testImapConnection).toHaveBeenCalledWith({
    appPassword: imapPlaceholderSecret,
    email: "alex@fastmail.com",
    imap: { host: "imap.fastmail.com", port: 993, security: "tls" },
    preset: "fastmail",
    smtp: { host: "smtp.fastmail.com", port: 465, security: "tls" },
  });
  fireEvent.click(screen.getByText("Connect mailbox"));
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("The mail server authorization is no longer valid.", {
      id: "external-toast",
    }),
  );
  expect(screen.queryByText("Signed in to IMAP and SMTP")).toBeNull();
  expect(screen.queryByText("The mail server authorization is no longer valid.")).toBeNull();
  expect(screen.getByLabelText("App password")).toBeTruthy();
});
it("connects a custom IMAP server after correcting it, and confirms before discarding a draft", async () => {
  h.api.connectImap.mockResolvedValueOnce({ id: "custom" });
  show(<ConnectionsSettingsScreen />);
  fireEvent.click(await screen.findByText("Connect other mailbox"));
  fireEvent.click(screen.getByText("Create a Fastmail app password"));
  expect(h.open).toHaveBeenCalledWith(expect.stringContaining("fastmail"));
  fireEvent.change(screen.getByLabelText("Provider"), { target: { value: "custom" } });
  expect(screen.queryByText("Create a Fastmail app password")).toBeNull();
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "me@example.com" } });
  fireEvent.change(screen.getByLabelText("Username"), { target: { value: " me " } });
  fireEvent.change(screen.getByLabelText("App password"), {
    target: { value: imapPlaceholderSecret },
  });
  // Without servers the input is refused locally, as a Sonner error.
  fireEvent.click(screen.getByText("Connect mailbox"));
  expect(h.error).toHaveBeenCalledTimes(1);
  expect(h.api.connectImap).not.toHaveBeenCalled();
  const [imapHost, smtpHost] = screen.getAllByLabelText("Server");
  const [imapPort, smtpPort] = screen.getAllByLabelText("Port");
  const [, smtpSecurity] = screen.getAllByLabelText("Security");
  fireEvent.change(imapHost as HTMLElement, { target: { value: " IMAP.Example.com " } });
  fireEvent.change(imapPort as HTMLElement, { target: { value: "x" } });
  fireEvent.change(imapPort as HTMLElement, { target: { value: "993" } });
  fireEvent.change(smtpHost as HTMLElement, { target: { value: "smtp.example.com" } });
  fireEvent.change(smtpPort as HTMLElement, { target: { value: "587" } });
  fireEvent.change(smtpSecurity as HTMLElement, { target: { value: "starttls" } });
  fireEvent.click(screen.getByText("Connect mailbox"));
  await waitFor(() =>
    expect(h.api.connectImap).toHaveBeenCalledWith({
      appPassword: imapPlaceholderSecret,
      email: "me@example.com",
      imap: { host: "imap.example.com", port: 993, security: "tls" },
      preset: "custom",
      smtp: { host: "smtp.example.com", port: 587, security: "starttls" },
      username: "me",
    }),
  );
  await waitFor(() => expect(screen.queryByLabelText("App password")).toBeNull());
  fireEvent.click(await screen.findByText("Connect other mailbox"));
  fireEvent.click(screen.getByText("Close sheet"));
  expect(screen.queryByLabelText("App password")).toBeNull();
  fireEvent.click(await screen.findByText("Connect other mailbox"));
  fireEvent.change(screen.getByLabelText("App password"), { target: { value: "draft" } });
  fireEvent.click(screen.getByText("Close sheet"));
  expect(h.confirm).toHaveBeenCalledWith(
    "Discard mailbox setup?",
    "Your unsaved credentials will be cleared.",
  );
  act(() => h.confirmation?.());
  await waitFor(() => expect(screen.queryByLabelText("App password")).toBeNull());
});
it("shows provider unavailability without sending and requires named confirmation for active destination disconnect", async () => {
  h.resources.texting = { ...disconnected(), providerReady: false };
  const first = show(<TextingSettingsScreen />);
  await screen.findByText(/Texting is unavailable on this deployment/);
  expect(screen.queryByLabelText("Mobile number")).toBeNull();
  expect(screen.queryByLabelText("Allow agent text messages")).toBeNull();
  expect(screen.queryByText("Send verification code")).toBeNull();
  expect(h.api.startTextingVerification).not.toHaveBeenCalled();
  first.unmount();
  h.resources.texting = {
    ...disconnected(),
    id: "phone",
    state: "active",
    maskedPhoneNumber: "***0123",
    senderPhoneNumber: "+15555550199",
  };
  show(<TextingSettingsScreen />);
  await screen.findByText("Change phone number");
  fireEvent.click(screen.getByText("Change phone number"));
  expect(screen.getByLabelText("Mobile number")).toBeTruthy();
  fireEvent.click(screen.getByText("Cancel phone setup"));
  await confirm();
  expect(screen.queryByLabelText("Mobile number")).toBeNull();
  fireEvent.click(screen.getByText("Disconnect texting"));
  expect(h.api.disconnectTexting).not.toHaveBeenCalled();
  await confirm();
  await waitFor(() => expect(h.api.disconnectTexting).toHaveBeenCalledOnce());
  expect(h.success).toHaveBeenCalledWith("Texting disconnected", { id: "external-toast" });
});
it("treats an approved start and non-active verification as state checks without a false active-connection message", async () => {
  h.api.startTextingVerification.mockResolvedValueOnce({
    id: "approved",
    status: "approved",
    maskedPhoneNumber: "***0123",
    expiresAt: new Date(Date.now() + 60000).toISOString(),
  });
  h.api.checkTextingVerification.mockResolvedValueOnce({
    ...disconnected(),
    id: "phone",
    state: "suspended",
  });
  show(<TextingSettingsScreen />);
  await enroll();
  await waitFor(() => expect(h.api.getTextingConnection.mock.calls.length).toBeGreaterThan(1));
  expect(h.success).toHaveBeenCalledWith("Verification approved. Checking the connection.", {
    id: "external-toast",
  });
  fireEvent.change(screen.getByLabelText("Verification code"), { target: { value: "123456" } });
  fireEvent.click(screen.getByText("Verify and connect"));
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith(
      "Phone verification checked. Review the current state.",
      { id: "external-toast" },
    ),
  );
  expect(screen.getByLabelText("Verification code")).toBeTruthy();
  expect(h.success).not.toHaveBeenCalledWith("Phone connection confirmed", expect.anything());
});

it("recovers failed initial connector, X and folder reads through their actual query retry controls", async () => {
  h.api.listConnectors.mockRejectedValueOnce(new Error("No connectors"));
  h.api.getXBookmarkAccount.mockRejectedValueOnce(new Error("No X status"));
  const first = show(<ConnectionsSettingsScreen />);
  await waitFor(() => expect(screen.getAllByText("Retry data")).toHaveLength(2));
  for (const button of screen.getAllByText("Retry data")) fireEvent.click(button);
  await screen.findByText("No connected accounts.");
  await screen.findByText("No X account connected.");
  expect(h.api.listConnectors).toHaveBeenCalledTimes(2);
  expect(h.api.getXBookmarkAccount).toHaveBeenCalledTimes(2);
  first.unmount();
  h.resources["x-account"] = {
    id: "x",
    username: "fixture",
    syncStatus: "error",
    syncError: "Needs attention",
    selectedFolderId: "old",
    selectedFolderName: "Previous",
  };
  h.resources["x-folders"] = [{ id: "local", remoteFolderId: "next", name: "Next folder" }];
  h.api.listXBookmarkFolders.mockRejectedValueOnce(new Error("Folders unavailable"));
  show(<ConnectionsSettingsScreen />);
  await screen.findByText("Retry loading folders");
  expect((screen.getByLabelText("Bookmark folder") as HTMLSelectElement).disabled).toBe(true);
  fireEvent.click(screen.getByText("Retry loading folders"));
  await screen.findByRole("option", { name: "Next folder" });
  expect((screen.getByLabelText("Bookmark folder") as HTMLSelectElement).disabled).toBe(false);
});
it("prefills iCloud reconnect identity/services and submits only its chosen capabilities", async () => {
  h.resources.connectors = [
    {
      ...account(),
      provider: "icloud",
      email: "alex@icloud.com",
      mailEnabled: false,
      calendarEnabled: true,
    },
  ];
  h.api.connectICloud.mockResolvedValue({ accountId: "icloud", email: "alex@icloud.com" });
  const view = show(<ConnectionsSettingsScreen />);
  expect(screen.queryByText("Update iCloud password")).toBeNull();
  await openAccount(view, "google", "Sample Google", "alex@icloud.com");
  await screen.findByText("Update iCloud password");
  fireEvent.click(screen.getByText("Update iCloud password"));
  expect((screen.getByLabelText("Apple Account") as HTMLInputElement).value).toBe(
    "alex@icloud.com",
  );
  fireEvent.change(screen.getByLabelText("App-specific password"), {
    target: { value: "abcd-efgh" },
  });
  fireEvent.click(screen.getByText("Connect account"));
  await waitFor(() =>
    expect(h.api.connectICloud).toHaveBeenCalledWith({
      email: "alex@icloud.com",
      appSpecificPassword: "abcd-efgh",
      mail: false,
      calendar: true,
    }),
  );
});
it("retries unavailable notification policy, confirms dirty close, navigates Texting and saves disabled quiet-end changes", async () => {
  h.api.getNotificationStatus.mockRejectedValueOnce(new Error("Policy unavailable"));
  const view = show(<NotificationsSettingsScreen />);
  await screen.findByText("Retry data");
  fireEvent.click(screen.getByText("Retry data"));
  await screen.findByText("Texting");
  fireEvent.click(screen.getByText("Texting"));
  expect(h.push).toHaveBeenCalledWith("/settings/texting");
  view.rerender(
    <MobileDataProvider>
      <GlobalNotificationPolicyScreen />
    </MobileDataProvider>,
  );
  await screen.findByText("Save policy");
  act(() => h.close?.());
  expect(h.back).toHaveBeenCalledOnce();
  fireEvent.click(screen.getAllByLabelText("Enabled")[0]);
  fireEvent.change(screen.getAllByLabelText("Quiet hours end")[0], { target: { value: "450" } });
  act(() => h.close?.());
  expect(h.alert).toHaveBeenLastCalledWith(
    "Discard changes?",
    expect.any(String),
    expect.any(Array),
  );
  expect(h.back).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByText("Save policy"));
  await waitFor(() =>
    expect(h.api.saveNotificationPreferences).toHaveBeenCalledWith("global", {
      expectedRevision: 4,
      preferences: { ...preferences, enabled: false, quietEndMinute: 450 },
    }),
  );
});
it("retries unavailable texting status and guards close when the optional phone draft is dirty", async () => {
  h.api.getTextingConnection.mockRejectedValueOnce(new Error("Unavailable"));
  show(<TextingSettingsScreen />);
  await screen.findByText("Retry data");
  fireEvent.click(screen.getByText("Retry data"));
  await screen.findByLabelText("Mobile number");
  act(() => h.close?.());
  expect(h.back).toHaveBeenCalledOnce();
  fireEvent.change(screen.getByLabelText("Mobile number"), { target: { value: "5555550123" } });
  act(() => h.close?.());
  expect(h.confirm).toHaveBeenLastCalledWith("Leave phone setup?", expect.any(String));
  expect(h.api.startTextingVerification).not.toHaveBeenCalled();
  await confirm();
  expect(h.back).toHaveBeenCalledTimes(2);
});

it("does not expose protected account data after sign-out and tolerates unknown provider capability states", async () => {
  h.signedIn = false;
  const first = show(<ConnectionsSettingsScreen />);
  expect(h.api.listConnectors).not.toHaveBeenCalled();
  first.unmount();
  h.signedIn = true;
  h.resources.connectors = [
    {
      ...account(),
      id: "unknown",
      label: "Other provider",
      provider: "future",
      email: null,
      mailEnabled: false,
      calendarEnabled: false,
      capabilities: undefined,
      lastSyncedAt: "2026-11-10T12:00:00Z",
      syncStatus: "syncing",
      health: { state: "reconnect", message: "Reconnect required" },
    },
  ];
  const view = show(<ConnectionsSettingsScreen />);
  await openAccount(view, "unknown", "Other provider", "future");
  expect(screen.getByText("future")).toBeTruthy();
  expect(screen.getByText("No services enabled")).toBeTruthy();
  expect(screen.getByText("Reconnect required")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Sync now" })).toBeNull();
  expect(screen.queryByText("Reconnect in browser")).toBeNull();
});
it("validates iCloud identity and service choices before transport, retaining the entered secure draft", async () => {
  show(<ConnectionsSettingsScreen />);
  await screen.findByText("Connect iCloud");
  fireEvent.click(screen.getByText("Connect iCloud"));
  fireEvent.change(screen.getByLabelText("Apple Account"), { target: { value: "invalid" } });
  fireEvent.change(screen.getByLabelText("App-specific password"), {
    target: { value: "abcd-efgh" },
  });
  fireEvent.click(screen.getByText("Connect account"));
  expect(h.error).toHaveBeenCalled();
  expect(h.api.connectICloud).not.toHaveBeenCalled();
  expect((screen.getByLabelText("App-specific password") as HTMLInputElement).value).toBe(
    "abcd-efgh",
  );
});
it("creates first-time global policy from defaults and propagates accepted global changes to inherited Finances", async () => {
  h.resources.policy = {
    ...policy(),
    capability: "unavailable",
    reason: "producer_not_registered",
    preferences: [],
  };
  h.api.saveNotificationPreferences.mockImplementationOnce(async (scope, input) => {
    const result = { scope, revision: 1, preferences: input.preferences };
    h.resources.policy = { ...policy(), preferences: [result] };
    return result;
  });
  const view = show(<GlobalNotificationPolicyScreen />);
  await screen.findByText("Save policy");
  expect(screen.getByText("Producer not registered")).toBeTruthy();
  fireEvent.click(screen.getAllByLabelText("Repeat reminders")[0]);
  fireEvent.click(screen.getAllByLabelText("Repeat reminders")[0]);
  fireEvent.change(screen.getAllByLabelText("Repeat after days")[0], { target: { value: "12" } });
  fireEvent.click(screen.getByText("Save policy"));
  await waitFor(() =>
    expect(h.api.saveNotificationPreferences).toHaveBeenCalledWith("global", {
      expectedRevision: null,
      preferences: { ...preferences, reminderDays: 12 },
    }),
  );
  view.rerender(
    <MobileDataProvider>
      <FinanceNotificationPolicyScreen />
    </MobileDataProvider>,
  );
  await waitFor(() =>
    expect((screen.getAllByLabelText("Repeat after days")[0] as HTMLInputElement).value).toBe("12"),
  );
  expect(h.api.saveNotificationPreferences).toHaveBeenCalledOnce();
});
it("keeps a denied conflict reload blocked, then separately saves a reviewed draft when the Finance override was removed elsewhere", async () => {
  h.api.saveNotificationPreferences
    .mockRejectedValueOnce(new Error("Conflict"))
    .mockResolvedValueOnce({
      scope: "finances",
      revision: 1,
      preferences: {
        ...preferences,
        enabled: false,
        quietMode: "any_time",
        reminderDays: null,
        detail: "minimal",
        quietStartMinute: 1300,
      },
    });
  show(<FinanceNotificationPolicyScreen />);
  await screen.findByText("Save policy");
  fireEvent.change(screen.getAllByLabelText("Quiet hours start")[0], { target: { value: "1300" } });
  fireEvent.click(screen.getByText("Save policy"));
  await screen.findByText("Load latest finances policy for review");
  h.api.getNotificationStatus.mockRejectedValueOnce(new Error("Read denied"));
  fireEvent.click(screen.getByText("Load latest finances policy for review"));
  await waitFor(() => expect(h.error).toHaveBeenCalled());
  expect((screen.getByText("Save policy").closest("button") as HTMLButtonElement).disabled).toBe(
    true,
  );
  expect((screen.getAllByLabelText("Quiet hours start")[0] as HTMLInputElement).value).toBe("1300");
  h.api.getNotificationStatus.mockResolvedValueOnce({
    ...policy(),
    preferences: [
      {
        scope: "global",
        revision: 6,
        preferences: {
          ...preferences,
          enabled: false,
          quietMode: "any_time",
          reminderDays: null,
          detail: "minimal",
        },
      },
    ],
  });
  fireEvent.click(screen.getByText("Load latest finances policy for review"));
  await waitFor(() =>
    expect(h.confirm).toHaveBeenLastCalledWith(
      "Review latest policy",
      expect.stringContaining("repeat after days: Off"),
    ),
  );
  expect(h.api.saveNotificationPreferences).toHaveBeenCalledOnce();
  await confirm();
  expect((screen.getByText("Save policy").closest("button") as HTMLButtonElement).disabled).toBe(
    false,
  );
  fireEvent.click(screen.getByText("Save policy"));
  await waitFor(() =>
    expect(h.api.saveNotificationPreferences).toHaveBeenLastCalledWith("finances", {
      expectedRevision: null,
      preferences: {
        ...preferences,
        enabled: false,
        quietMode: "any_time",
        reminderDays: null,
        detail: "minimal",
        quietStartMinute: 1300,
      },
    }),
  );
});
it("uses actual selected Google services and does not attempt connection when no services are selected", async () => {
  show(<ConnectionsSettingsScreen />);
  await screen.findByText("No connected accounts.");
  expect(screen.queryByLabelText("Mail")).toBeNull();
  fireEvent.click(screen.getByText("Connect Google"));
  fireEvent.click(screen.getByLabelText("Mail"));
  expect(h.api.getGoogleAuthorizationUrl).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Continue in browser"));
  await waitFor(() =>
    expect(h.api.getGoogleAuthorizationUrl).toHaveBeenCalledWith({
      returnTo: "/settings?section=connections",
      services: ["calendar"],
    }),
  );
  fireEvent.click(screen.getByLabelText("Calendar"));
  expect(screen.getByRole("button", { name: "Continue in browser" })).toBeDisabled();
  expect(h.api.getGoogleAuthorizationUrl).toHaveBeenCalledOnce();
});

it.each([false, true])(
  "waits for every explicit Connections refresh read before one outcome (failure=%s)",
  async (failure) => {
    h.resources.connectors = [account()];
    show(<ConnectionsSettingsScreen />);
    await screen.findByRole("button", { name: /Account Sample Google/ });
    await waitFor(() => expect(h.api.getXBookmarkAccount).toHaveBeenCalledOnce());
    let finish!: (value: unknown) => void;
    h.api.getXBookmarkAccount.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    if (failure) h.api.listConnectors.mockRejectedValueOnce(new Error("Refresh denied"));
    fireEvent.click(screen.getByText("Pull to refresh connections"));
    await waitFor(() => expect(h.api.getXBookmarkAccount).toHaveBeenCalledTimes(2));
    expect(h.loading).not.toHaveBeenCalled();
    expect(h.success).not.toHaveBeenCalled();
    expect(h.error).not.toHaveBeenCalled();
    expect(screen.getByText("Pull to refresh connections")).toHaveAttribute("aria-busy", "true");
    await act(async () => finish(null));
    await waitFor(() =>
      expect(screen.getByText("Pull to refresh connections")).toHaveAttribute("aria-busy", "false"),
    );
    expect(h.loading).not.toHaveBeenCalled();
    expect(h.success).not.toHaveBeenCalled();
    if (failure)
      expect(h.error).toHaveBeenCalledExactlyOnceWith(
        "Couldn’t confirm the result. Check your connection and refresh before retrying.",
        { id: undefined },
      );
    else expect(h.error).not.toHaveBeenCalled();
    expect(
      screen.queryByText(
        "Couldn’t confirm the result. Check your connection and refresh before retrying.",
      ),
    ).toBeNull();
    expect(screen.queryByText(failure ? "Refresh denied" : "Connections refreshed")).toBeNull();
  },
);

it("closes Google setup through native dismissal and header while preventing either dismissal during authorization", async () => {
  show(<ConnectionsSettingsScreen />);
  await screen.findByText("No connected accounts.");
  fireEvent.click(screen.getByText("Connect Google"));
  act(() => h.modalDismiss?.());
  expect(screen.queryByText("Continue in browser")).toBeNull();
  fireEvent.click(screen.getByText("Connect Google"));
  fireEvent.click(screen.getByText("Close sheet"));
  expect(screen.queryByText("Continue in browser")).toBeNull();
  fireEvent.click(screen.getByText("Connect Google"));
  let finish!: (value: string) => void;
  h.api.getGoogleAuthorizationUrl.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  fireEvent.click(screen.getByText("Continue in browser"));
  await waitFor(() => expect(h.api.getGoogleAuthorizationUrl).toHaveBeenCalledOnce());
  act(() => h.modalDismiss?.());
  fireEvent.click(screen.getByText("Close sheet"));
  expect(screen.getByText("Close sheet")).toBeTruthy();
  await act(async () => finish("https://accounts.google.com/fixture"));
  await waitFor(() => expect(h.open).toHaveBeenCalled());
  act(() => h.modalDismiss?.());
  expect(screen.queryByText("Continue in browser")).toBeNull();
});
it.each([
  ["syncing", "Checking now", false],
  ["retrying", "Trying again", true],
  ["service_attention", "Trying again", true],
])("shows real connector health %s and provider identity fallback", async (state, label, says) => {
  h.params = { id: "google" };
  h.resources.connectors = [
    {
      ...account(),
      label: "",
      email: null,
      capabilities: {},
      health: { state, message: "Provider reports its current health" },
      lastSyncedAt: "2026-11-01T12:00:00Z",
    },
  ];
  show(<ConnectionAccountScreen />);
  await screen.findByText(label);
  expect(screen.getAllByText("google").length).toBeGreaterThan(0);
  // Trouble says what it is; a check under way needs no explaining.
  expect(!!screen.queryByText("Provider reports its current health")).toBe(says);
  expect(screen.queryByText("Never")).toBeNull();
  expect(h.api.syncConnector).not.toHaveBeenCalled();
});
it("keeps ready provider health metadata and handles a removed selected account", async () => {
  h.params = { id: "google" };
  h.resources.connectors = [
    { ...account(), label: "", capabilities: {}, health: { state: "ready", message: null } },
  ];
  const view = show(<ConnectionAccountScreen />);
  await screen.findByText("Up to date");
  expect(screen.getAllByText("fixture@nohmi.test").length).toBeGreaterThan(0);
  h.params = { id: "removed" };
  view.rerender(
    <MobileDataProvider>
      <ConnectionAccountScreen />
    </MobileDataProvider>,
  );
  await screen.findByText("This connection is no longer available.");
  expect(screen.queryByText("Sync now")).toBeNull();
});
it("keeps iCloud invalid credentials local and allows correcting provider validation", async () => {
  show(<ConnectionsSettingsScreen />);
  await screen.findByText("No connected accounts.");
  fireEvent.click(screen.getByText("Connect iCloud"));
  fireEvent.change(screen.getByLabelText("Apple Account"), { target: { value: "invalid-email" } });
  fireEvent.change(screen.getByLabelText("App-specific password"), {
    target: { value: "abcd-efgh-ijkl-mnop" },
  });
  fireEvent.click(screen.getByText("Connect account"));
  expect(h.error).toHaveBeenCalledOnce();
  expect(h.api.connectICloud).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Apple Account")).toHaveValue("invalid-email");
});

it("does not read a signed-out connection detail route", () => {
  h.signedIn = false;
  h.params = { id: "google" };
  show(<ConnectionAccountScreen />);
  expect(h.api.listConnectors).not.toHaveBeenCalled();
  expect(h.api.getXBookmarkAccount).not.toHaveBeenCalled();
});
it("retries an unavailable connector list instead of announcing a false empty state", async () => {
  h.api.listConnectors.mockRejectedValueOnce(new Error("Connector list offline"));
  show(<ConnectionsSettingsScreen />);
  await screen.findByText("Retry data");
  expect(screen.queryByText("No connected accounts.")).toBeNull();
  expect(h.error).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByText("Retry data"));
  await screen.findByText("No connected accounts.");
  expect(h.api.listConnectors).toHaveBeenCalledTimes(2);
  expect(h.api.syncConnector).not.toHaveBeenCalled();
});
it.each([
  [null, null, [], ""],
  ["remote", null, [], "Unavailable folder"],
  [
    "remote",
    "Saved",
    [{ id: "folder", remoteFolderId: "remote", name: "Current folder" }],
    "Current folder",
  ],
])(
  "represents actual X folder selection %s without inventing folder metadata",
  async (selectedFolderId, selectedFolderName, folders, label) => {
    h.resources["x-account"] = {
      id: "x",
      username: "fixture",
      syncStatus: "idle",
      selectedFolderId,
      selectedFolderName,
    };
    h.resources["x-folders"] = folders;
    show(<ConnectionsSettingsScreen />);
    await screen.findByLabelText("Bookmark folder");
    await waitFor(() => expect(h.api.listXBookmarkFolders).toHaveBeenCalledOnce());
    if (label) expect(await screen.findByRole("option", { name: label })).toBeTruthy();
    else
      expect(screen.getByLabelText("Bookmark folder").querySelectorAll("option")).toHaveLength(0);
    expect(h.api.selectXBookmarkFolder).not.toHaveBeenCalled();
  },
);
it("uses the known provider label for an unlabeled iCloud account and preserves actual disabled services", async () => {
  h.resources.connectors = [
    {
      ...account(),
      provider: "icloud",
      label: "",
      email: null,
      mailEnabled: false,
      calendarEnabled: false,
    },
  ];
  show(<ConnectionsSettingsScreen />);
  await screen.findByText("iCloud");
  expect(screen.queryByText("Mail")).toBeNull();
  expect(screen.queryByText("Calendar")).toBeNull();
  expect(h.api.connectICloud).not.toHaveBeenCalled();
});
it.each([
  [false, true, ["calendar"]],
  [true, false, ["mail"]],
])(
  "reconnects a Google account with only its existing services mail=%s calendar=%s",
  async (mailEnabled, calendarEnabled, services) => {
    h.params = { id: "google" };
    h.resources.connectors = [{ ...account(), mailEnabled, calendarEnabled }];
    show(<ConnectionAccountScreen />);
    fireEvent.click(await screen.findByText("Reconnect in browser"));
    await waitFor(() =>
      expect(h.api.getGoogleAuthorizationUrl).toHaveBeenCalledWith({
        accountId: "google",
        returnTo: "/settings?section=connections",
        services,
      }),
    );
  },
);
it("requests only Mail scope when Calendar is deselected during new Google setup", async () => {
  show(<ConnectionsSettingsScreen />);
  await screen.findByText("No connected accounts.");
  fireEvent.click(screen.getByText("Connect Google"));
  fireEvent.click(screen.getByLabelText("Calendar"));
  fireEvent.click(screen.getByText("Continue in browser"));
  await waitFor(() =>
    expect(h.api.getGoogleAuthorizationUrl).toHaveBeenCalledWith({
      returnTo: "/settings?section=connections",
      services: ["mail"],
    }),
  );
});
