// @vitest-environment jsdom
/** nohmi beside its workspace apps, and one of them on its own: who alerts, and where that is set. */
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AlertTiles } from "../settings/home-tiles";
import {
  FinancePushProvider,
  FinancePushSettings,
  MailPushSettings,
  OwnAlertSettings,
} from "./finance-push-provider.ios";
import { OwnAppsProvider, useOwnApps } from "./own-apps.ios";

vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({
  workspaceApp: null as string | null,
  installed: [] as string[],
  store: new Map<string, string>(),
  slow: null as Promise<void> | null,
  phone: vi.fn(),
  register: vi.fn(async (_device: object) => ({ audience: "audience" })),
  disable: vi.fn(async () => ({ disabled: true })),
  target: vi.fn(),
  navigate: vi.fn(),
  push: vi.fn(),
  openURL: vi.fn(async (_url: string) => true),
  openSettings: vi.fn(async () => {}),
  toast: { loading: vi.fn(() => "id"), success: vi.fn(), error: vi.fn(), dismiss: vi.fn() },
  foreground: [] as ((state: string) => void)[],
  response: undefined as undefined | ((value: unknown) => void),
  ids: 0,
}));
vi.mock("../../navigation/workspace-app", () => ({
  get workspaceApp() {
    return h.workspaceApp;
  },
}));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  AppState: {
    addEventListener: (_name: string, listener: (state: string) => void) => {
      h.foreground.push(listener);
      return { remove: () => {} };
    },
  },
  Linking: {
    canOpenURL: async (url: string) => {
      await h.slow;
      if (url.startsWith("personal-os-notes")) throw new Error("not declared");
      return h.installed.some((app) => url === `personal-os-${app}://`);
    },
    openURL: h.openURL,
    openSettings: h.openSettings,
  },
}));
vi.mock("expo-constants", () => ({
  default: { expoConfig: { extra: { apnsEnvironment: "production" } } },
}));
vi.mock("expo-crypto", () => ({ randomUUID: () => `id-${++h.ids}` }));
vi.mock("expo-secure-store", () => ({
  getItemAsync: async (key: string) => h.store.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => void h.store.set(key, value),
}));
vi.mock("expo-router", () => ({ router: { push: h.push, navigate: h.navigate } }));
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
const session = {
  epoch: () => 1,
  api: () => ({
    updateNativePushPhone: h.phone,
    registerNativePushDevice: h.register,
    disableNativePushDevice: h.disable,
    getNativePushEvent: h.target,
  }),
};
vi.mock("../auth/context", () => ({
  mobileApiOrigin: "https://test.nohmi.example",
  useAuth: () => ({ state: { status: "signedIn", user: { id: "owner" } }, session }),
  useOptionalAuth: () => null,
}));
// Vitest resolves the browser files; these are the iPhone's.
vi.mock("./own-apps", () => import("./own-apps.ios"));
vi.mock("./finance-push-provider", () => import("./finance-push-provider.ios"));
vi.mock("./provider", () => ({ useDueAlerts: () => null }));
vi.mock("./alert-key", () => ({ alertKey: async () => null, forgetAlertKey: async () => {} }));
vi.mock("expo-notifications", () => ({
  IosAuthorizationStatus: { PROVISIONAL: 3 },
  getPermissionsAsync: async () => ({ granted: true }),
  getDevicePushTokenAsync: async () => ({ type: "ios", data: "apple-token" }),
  getPresentedNotificationsAsync: async () => [],
  getLastNotificationResponseAsync: async () => null,
  clearLastNotificationResponseAsync: async () => {},
  addNotificationResponseReceivedListener: (listener: (value: unknown) => void) => {
    h.response = listener;
    return { remove: () => {} };
  },
  addPushTokenListener: () => ({ remove: () => {} }),
}));
const saved = "personal-os.own-apps.v1.owner";
function Known() {
  const own = useOwnApps();
  return <output>{own ? own.join(",") || "none" : "unknown"}</output>;
}
const nohmi = () => (
  <OwnAppsProvider>
    <Known />
    <FinancePushProvider>
      <MailPushSettings />
      <FinancePushSettings />
      <AlertTiles tasks={false} />
    </FinancePushProvider>
  </OwnAppsProvider>
);
const own = () => (
  <FinancePushProvider>
    <OwnAlertSettings />
  </FinancePushProvider>
);
beforeEach(() => {
  vi.clearAllMocks();
  h.workspaceApp = null;
  h.installed = [];
  h.slow = null;
  h.store.clear();
  h.foreground = [];
  h.phone.mockReset().mockResolvedValue({ apps: [] });
  h.openURL.mockResolvedValue(true);
});
afterEach(async () => {
  cleanup();
  await act(async () => {});
});

it("reports an iPhone without workspace apps, so a deleted one is forgotten", async () => {
  render(nohmi());
  await screen.findByText("none");
  expect(h.phone).toHaveBeenCalledWith(expect.any(String), { installed: [] });
  expect(screen.getAllByRole("switch", { name: "Mail alerts" })).toHaveLength(2);
});

it("leaves a workspace's alerts to its own app, and opens that app's settings", async () => {
  h.installed = ["mail", "finances"];
  h.phone.mockResolvedValue({ apps: ["mail"] });
  render(nohmi());
  await screen.findByText("These alerts come from noMail.");
  expect(h.phone).toHaveBeenCalledWith(expect.any(String), { installed: ["mail", "finances"] });
  expect(h.store.get(saved)).toBe("mail");
  // noFinances is here but may not alert, so nohmi still does.
  expect(screen.queryByText("These alerts come from noFinances.")).toBeNull();
  expect(screen.queryByRole("switch", { name: "Mail alerts" })).toBeNull();
  fireEvent.click(screen.getByText("Open noMail settings"));
  expect(h.openURL).toHaveBeenLastCalledWith("personal-os-mail://settings/mail");
  h.openURL.mockRejectedValueOnce(new Error("gone"));
  fireEvent.click(screen.getByText("Open noMail settings"));
  await waitFor(() => expect(h.toast.error).toHaveBeenCalled());
});

it("keeps the last answer offline, and drops an app deleted from the iPhone", async () => {
  h.store.set(saved, "mail,finances");
  h.installed = ["finances"];
  h.phone.mockRejectedValue(new Error("offline"));
  render(nohmi());
  await screen.findByText("finances");
  h.installed = [];
  h.phone.mockResolvedValue({ apps: [] });
  act(() => {
    for (const listener of h.foreground) listener("active");
  });
  await screen.findByText("none");
  await waitFor(() =>
    expect(h.phone).toHaveBeenLastCalledWith(expect.any(String), { installed: [] }),
  );
});

it("ignores an answer that a later one overtook", async () => {
  h.installed = ["tasks"];
  let late: (value: object) => void = () => {};
  h.phone.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        late = resolve;
      }),
  );
  h.phone.mockResolvedValue({ apps: ["tasks"] });
  render(nohmi());
  await waitFor(() => expect(h.phone).toHaveBeenCalledTimes(1));
  act(() => {
    for (const listener of h.foreground) listener("active");
  });
  await screen.findByText("tasks");
  await act(async () => late({ apps: [] }));
  expect(screen.getByText("tasks")).toBeVisible();
  expect(h.store.get(saved)).toBe("tasks");
});

it("keeps the answer to what was sent last, even by a refresh that began first", async () => {
  h.installed = ["tasks"];
  let look = () => {};
  h.slow = new Promise((resolve) => {
    look = resolve;
  });
  h.phone.mockResolvedValueOnce({ apps: [] }).mockResolvedValue({ apps: ["tasks"] });
  render(nohmi());
  h.slow = null;
  act(() => {
    for (const listener of h.foreground) listener("active");
  });
  await screen.findByText("none");
  await act(async () => look());
  await screen.findByText("tasks");
  expect(h.phone).toHaveBeenCalledTimes(2);
  expect(h.store.get(saved)).toBe("tasks");
});

it("noTasks shares nohmi's choice, has one switch, and opens what was due", async () => {
  h.workspaceApp = "tasks";
  h.store.set("personal-os.due-alerts.v1.owner", "disabled");
  render(own());
  await waitFor(() => expect(h.register).toHaveBeenCalled());
  const device = h.register.mock.calls[0]?.[0] as { installationId: string; phoneId: string };
  expect(device).toMatchObject({ app: "tasks", financeEnabled: false });
  expect(device.installationId).not.toBe(device.phoneId);
  const toggle = screen.getByRole("switch", { name: "Notifications" });
  await waitFor(() => expect(toggle).not.toBeDisabled());
  fireEvent.click(toggle);
  await waitFor(() => expect(h.store.get("personal-os.due-alerts.v1.owner")).toBe("enabled"));
  expect(h.register).toHaveBeenLastCalledWith(expect.objectContaining({ tasksEnabled: true }));

  const tap = async (eventId: string, target: object) => {
    h.target.mockResolvedValue({ audience: "audience", ...target });
    await act(async () => {
      const data = { version: 1, kind: "task", audience: "audience", eventId };
      h.response?.({ notification: { request: { content: { data } } } });
    });
  };
  const task = { id: "one", kind: "reminder" };
  await tap("a", { destination: "task", task });
  await waitFor(() =>
    expect(h.push).toHaveBeenCalledWith({ pathname: "/task-editor", params: task }),
  );
  await tap("b", { destination: "tasks" });
  await waitFor(() => expect(h.navigate).toHaveBeenCalledWith("/tasks"));
});

it("noCalendar and noNotes leave the whole app to iOS's switch, and both take alerts", async () => {
  h.workspaceApp = "calendar";
  const { unmount } = render(own());
  await waitFor(() => expect(h.register).toHaveBeenCalled());
  expect(screen.queryByRole("switch")).toBeNull();
  fireEvent.click(screen.getByText("Notifications in iPhone settings"));
  expect(h.openSettings).toHaveBeenCalled();
  unmount();
  h.register.mockClear();
  h.workspaceApp = "notes";
  render(own());
  await waitFor(() =>
    expect(h.register).toHaveBeenCalledWith(expect.objectContaining({ app: "notes" })),
  );
  expect(screen.queryByRole("switch")).toBeNull();
  expect(screen.getByText("Notifications in iPhone settings")).toBeVisible();
});
