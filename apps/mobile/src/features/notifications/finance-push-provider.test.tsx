// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { noteAnswer } from "../decisions/decision-finish";
import { syncNotice } from "./events";
import {
  FinancePushProvider,
  FinancePushSettings,
  MailPushSettings,
  useFinancePush,
} from "./finance-push-provider.ios";

vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({
  owner: "owner",
  extra: { apnsEnvironment: "production" as string | undefined },
  epoch: 1,
  enabled: false,
  mailEnabled: false,
  readFails: false,
  register: vi.fn(async () => ({ audience: "audience" })),
  disable: vi.fn(async () => ({ disabled: true })),
  target: vi.fn(
    async (): Promise<Record<string, unknown>> => ({
      audience: "audience",
      destination: "finance_chat",
    }),
  ),
  token: vi.fn(async () => ({ type: "ios", data: "apple-token" })),
  permission: vi.fn(async () => ({ granted: true, canAskAgain: true })),
  request: vi.fn(async (_options?: unknown) => ({})),
  badge: vi.fn(async (_input: unknown) => ({ badge: 4 })),
  setBadge: vi.fn(async (_count: number) => true),
  dismiss: vi.fn(),
  clearLast: vi.fn(),
  lastResponse: vi.fn(async (): Promise<unknown> => null),
  push: vi.fn(),
  navigate: vi.fn(),
  loading: vi.fn(() => "finance-toast"),
  success: vi.fn(),
  error: vi.fn(),
  toastDismiss: vi.fn(),
  removes: [] as ReturnType<typeof vi.fn>[],
  app: undefined as undefined | ((value: string) => void),
  apps: [] as ((value: string) => void)[],
  response: undefined as undefined | ((value: unknown) => void),
  rotate: undefined as undefined | ((value: unknown) => void),
}));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  AppState: {
    addEventListener: (_name: string, listener: (value: string) => void) => {
      h.app = listener;
      h.apps.push(listener);
      const remove = vi.fn();
      h.removes.push(remove);
      return { remove };
    },
  },
}));
vi.mock("expo-constants", () => ({
  default: { expoConfig: { extra: h.extra } },
}));
vi.mock("expo-crypto", () => ({ randomUUID: () => "installation" }));
vi.mock("expo-secure-store", () => ({
  getItemAsync: async (key: string) => {
    if (h.readFails) throw new Error("Keychain unavailable");
    return key.includes("installation")
      ? "installation"
      : (key.includes("finance-push") && h.enabled) || (key.includes("mail-push") && h.mailEnabled)
        ? "enabled"
        : "disabled";
  },
  setItemAsync: vi.fn(async () => {}),
}));
vi.mock("expo-router", () => ({ router: { push: h.push, navigate: h.navigate } }));
vi.mock("sonner-native", () => ({
  toast: { loading: h.loading, success: h.success, error: h.error, dismiss: h.toastDismiss },
}));
const session = {
  epoch: () => h.epoch,
  api: () => ({
    registerNativePushDevice: h.register,
    disableNativePushDevice: h.disable,
    getNativePushEvent: h.target,
    refreshAppBadge: h.badge,
  }),
};
vi.mock("../auth/context", () => ({
  mobileApiOrigin: "https://test.nohmi.example",
  useAuth: () => ({
    state: h.owner
      ? { status: "signedIn", user: { id: h.owner } }
      : { status: "signedOut", user: null },
    session,
  }),
  useOptionalAuth: () => null,
}));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("expo-notifications", () => ({
  IosAuthorizationStatus: { PROVISIONAL: 3 },
  getPermissionsAsync: h.permission,
  requestPermissionsAsync: h.request,
  setBadgeCountAsync: h.setBadge,
  getDevicePushTokenAsync: h.token,
  getPresentedNotificationsAsync: async () => [
    {
      request: {
        identifier: "finance",
        content: { data: { version: 1, kind: "finance", audience: "audience", eventId: "event" } },
      },
    },
    { request: { identifier: "task", content: { data: { owner: "owner" } } } },
  ],
  dismissNotificationAsync: h.dismiss,
  clearLastNotificationResponseAsync: h.clearLast,
  getLastNotificationResponseAsync: h.lastResponse,
  addNotificationResponseReceivedListener: (listener: (value: unknown) => void) => {
    h.response = listener;
    const remove = vi.fn();
    h.removes.push(remove);
    return { remove };
  },
  addPushTokenListener: (listener: (value: unknown) => void) => {
    h.rotate = listener;
    const remove = vi.fn();
    h.removes.push(remove);
    return { remove };
  },
}));
function Settings() {
  return (
    <FinancePushProvider>
      <FinancePushSettings />
    </FinancePushProvider>
  );
}
beforeEach(() => {
  vi.clearAllMocks();
  syncNotice.shown = false;
  h.readFails = false;
  h.owner = "owner";
  h.extra.apnsEnvironment = "production";
  h.disable.mockResolvedValue({ disabled: true });
  h.target.mockResolvedValue({ audience: "audience", destination: "finance_chat" });
  h.token.mockResolvedValue({ type: "ios", data: "apple-token" });
  h.epoch = 1;
  h.enabled = false;
  h.mailEnabled = false;
  h.removes = [];
  h.apps = [];
  h.lastResponse.mockResolvedValue(null);
  h.register.mockResolvedValue({ audience: "audience" });
  h.permission.mockResolvedValue({ granted: true, canAskAgain: true });
});
afterEach(cleanup);
it("shows an explicit Finance toggle and sends action outcomes only through Sonner", async () => {
  render(<Settings />);
  const toggle = await screen.findByRole("switch", { name: "Finances alerts" });
  await waitFor(() => expect(toggle).not.toBeDisabled());
  fireEvent.click(toggle);
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith(
      "Finance notifications enabled. iOS controls delivery.",
      { id: "finance-toast" },
    ),
  );
  expect(h.loading).toHaveBeenCalled();
  expect(screen.queryByText("Finance notifications enabled. iOS controls delivery.")).toBeNull();
});
it("keeps auto-sync silent and uses the rotation event token without another APNs request", async () => {
  h.enabled = true;
  render(<Settings />);
  await waitFor(() => expect(h.register).toHaveBeenCalledTimes(1));
  await act(async () => h.rotate?.({ type: "ios", data: "rotated" }));
  await waitFor(() => expect(h.register).toHaveBeenCalledTimes(2));
  expect(h.token).toHaveBeenCalledTimes(1);
  expect(h.register).toHaveBeenLastCalledWith(expect.objectContaining({ token: "rotated" }));
  expect(h.loading).not.toHaveBeenCalled();
  expect(h.success).not.toHaveBeenCalled();
});
it("clears only presented Finance notifications and removes listeners on logout", async () => {
  const view = render(<Settings />);
  await waitFor(() => expect(h.removes).toHaveLength(4));
  const removes = [...h.removes];
  h.owner = "";
  h.epoch += 1;
  view.rerender(<Settings />);
  await waitFor(() => expect(removes.every((remove) => remove.mock.calls.length === 1)).toBe(true));
  expect(h.dismiss).toHaveBeenCalledWith("finance");
  expect(h.dismiss).not.toHaveBeenCalledWith("task");
  expect(h.setBadge).toHaveBeenLastCalledWith(0);
});
it("counts on the icon when opened, after an answer and on leaving with one uncounted", async () => {
  render(<Settings />);
  await waitFor(() => expect(h.setBadge).toHaveBeenLastCalledWith(4));
  expect(h.badge).toHaveBeenCalledExactlyOnceWith({ installationId: "installation" });
  vi.useFakeTimers();
  try {
    h.badge.mockResolvedValue({ badge: 2 });
    act(noteAnswer);
    act(noteAnswer);
    expect(h.badge).toHaveBeenCalledTimes(1);
    await act(async () => vi.advanceTimersByTimeAsync(4_000));
    expect(h.badge).toHaveBeenCalledTimes(2);
    expect(h.setBadge).toHaveBeenLastCalledWith(2);
    // Nothing left to count on leaving, then one answer that is.
    await act(async () => h.apps.forEach((tell) => void tell("background")));
    expect(h.badge).toHaveBeenCalledTimes(2);
    act(noteAnswer);
    await act(async () => h.apps.forEach((tell) => void tell("background")));
    expect(h.badge).toHaveBeenCalledTimes(3);
  } finally {
    vi.useRealTimers();
  }
});
it("adds the number to what iOS already allowed, once it can", async () => {
  h.enabled = true;
  h.permission.mockResolvedValue({
    granted: true,
    canAskAgain: false,
    ios: { status: 2, allowsBadge: null },
  } as never);
  render(<Settings />);
  await waitFor(() =>
    expect(h.request).toHaveBeenCalledWith({
      ios: { allowAlert: true, allowSound: true, allowBadge: true },
    }),
  );
  await waitFor(() => expect(h.register).toHaveBeenCalled());
});
it.each([
  [{ destination: "today", decisions: "mail" }, "/mail/decisions", undefined],
  [{ destination: "today" }, "/", undefined],
  [
    { destination: "event", event: { id: "event-id", startsAt: "2027-01-02T15:00:00.000Z" } },
    "/calendar",
    { pathname: "/calendar-event", params: { id: "event-id" } },
  ],
])("opens what the alert was about: %j", async (target, page, record) => {
  h.enabled = true;
  h.target.mockResolvedValue({ audience: "audience", ...target });
  render(<Settings />);
  await waitFor(() => expect(h.register).toHaveBeenCalled());
  await act(async () =>
    h.response?.({
      notification: {
        request: {
          content: {
            data: { version: 1, kind: "today", eventId: "event", audience: "audience" },
          },
        },
      },
    }),
  );
  await waitFor(() => expect(h.navigate).toHaveBeenCalledWith(page));
  if (record) expect(h.push).toHaveBeenCalledWith(record);
  else expect(h.push).not.toHaveBeenCalled();
});
it("reports permission denial through Sonner without inline action-result copy", async () => {
  h.permission.mockResolvedValue({ granted: false, canAskAgain: false });
  render(<Settings />);
  const toggle = await screen.findByRole("switch", { name: "Finances alerts" });
  await waitFor(() => expect(toggle).not.toBeDisabled());
  fireEvent.click(toggle);
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Couldn’t update Finance notifications", {
      id: "finance-toast",
      description: "Allow notifications in iOS Settings to receive alerts.",
    }),
  );
  expect(screen.queryByText("Allow notifications in iOS Settings to receive alerts.")).toBeNull();
  expect(h.register).not.toHaveBeenCalled();
});
it("routes cold notification responses only after authenticated lookup", async () => {
  h.enabled = true;
  render(<Settings />);
  await waitFor(() => expect(h.register).toHaveBeenCalled());
  await act(async () =>
    h.response?.({
      notification: {
        request: {
          content: {
            data: { version: 1, kind: "finance", eventId: "event", audience: "audience" },
          },
        },
      },
    }),
  );
  await waitFor(() =>
    expect(h.push).toHaveBeenCalledWith({
      pathname: "/(workspaces)/finances/assistant",
      params: { view: "Conversation" },
    }),
  );
  expect(h.target).toHaveBeenCalledWith("event", "installation");
});

it("replays a cold tap after offline registration recovers", async () => {
  h.enabled = true;
  const response = {
    notification: {
      request: {
        content: {
          data: { version: 1, kind: "finance", eventId: "event", audience: "audience" },
        },
      },
    },
  };
  h.lastResponse.mockResolvedValue(response);
  h.register.mockRejectedValueOnce(new Error("offline"));
  render(<Settings />);
  await waitFor(() => expect(h.error).toHaveBeenCalled());
  await act(async () => h.response?.(response));
  expect(h.clearLast).not.toHaveBeenCalled();
  expect(h.push).not.toHaveBeenCalled();
  await act(async () => h.app?.("active"));
  await waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));
  expect(h.clearLast).toHaveBeenCalledTimes(1);
  await act(async () => h.app?.("active"));
  await waitFor(() => expect(h.register).toHaveBeenCalledTimes(3));
  expect(h.push).toHaveBeenCalledTimes(1);
});
it("opens the authenticated per-event detail for an attention notification", async () => {
  h.enabled = true;
  h.target.mockResolvedValue({ audience: "audience", destination: "finance_attention" });
  render(<Settings />);
  await waitFor(() => expect(h.register).toHaveBeenCalled());
  await act(async () =>
    h.response?.({
      notification: {
        request: {
          content: {
            data: { version: 1, kind: "finance", eventId: "event", audience: "audience" },
          },
        },
      },
    }),
  );
  await waitFor(() =>
    expect(h.push).toHaveBeenCalledWith({
      pathname: "/finance-notification",
      params: { eventId: "event", installationId: "installation" },
    }),
  );
});

it("requests permission on opt-in and allows revoking a successful subscription", async () => {
  h.permission.mockResolvedValue({ granted: false, canAskAgain: true });
  h.request.mockResolvedValue({ granted: false, ios: { status: 3 } });
  render(<Settings />);
  const toggle = screen.getByRole("switch", { name: "Finances alerts" });
  await waitFor(() => expect(h.lastResponse).toHaveBeenCalled());
  fireEvent.click(toggle);
  await waitFor(() => expect(toggle).toBeChecked());
  expect(h.request).toHaveBeenCalledOnce();
  expect(h.register).toHaveBeenCalledOnce();
  await waitFor(() => expect(toggle).not.toBeDisabled());
  fireEvent.click(toggle);
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Finance notifications disabled.", {
      id: "finance-toast",
    }),
  );
  expect(h.loading).toHaveBeenLastCalledWith("Disabling Finance notifications…");
  expect(toggle).not.toBeChecked();
});

it("keeps unsupported builds from attempting registration", async () => {
  h.extra.apnsEnvironment = undefined;
  render(<Settings />);
  expect(screen.getByRole("switch", { name: "Finances alerts" })).toBeDisabled();
  expect(h.register).not.toHaveBeenCalled();
  expect(h.removes).toHaveLength(0);
});

it("offers no push to setup flows when the build cannot deliver it", () => {
  function Probe() {
    return <p>{useFinancePush() ? "offered" : "not offered"}</p>;
  }
  const view = render(
    <FinancePushProvider>
      <Probe />
    </FinancePushProvider>,
  );
  expect(screen.getByText("offered")).toBeTruthy();
  view.unmount();
  h.extra.apnsEnvironment = undefined;
  render(
    <FinancePushProvider>
      <Probe />
    </FinancePushProvider>,
  );
  expect(screen.getByText("not offered")).toBeTruthy();
});

it("offers a retry when the native token API returns an unsupported token", async () => {
  h.token.mockResolvedValueOnce({ type: "android", data: "invalid-token" });
  render(<Settings />);
  const toggle = screen.getByRole("switch", { name: "Finances alerts" });
  await waitFor(() => expect(h.lastResponse).toHaveBeenCalled());
  fireEvent.click(toggle);
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Couldn’t update Finance notifications", {
      id: "finance-toast",
      description: "Native iPhone push registration is unavailable.",
    }),
  );
  expect(h.register).not.toHaveBeenCalled();
  expect(toggle).not.toBeChecked();
  await waitFor(() => expect(toggle).not.toBeDisabled());
  fireEvent.click(toggle);
  await waitFor(() => expect(toggle).toBeChecked());
});

it("drops a pending permission result when logout replaces the session", async () => {
  const permission = Promise.withResolvers<{ granted: boolean; canAskAgain: boolean }>();
  h.permission.mockReturnValueOnce(permission.promise);
  const view = render(<Settings />);
  await waitFor(() => expect(h.lastResponse).toHaveBeenCalled());
  fireEvent.click(screen.getByRole("switch", { name: "Finances alerts" }));
  await waitFor(() => expect(h.permission).toHaveBeenCalledOnce());
  h.owner = "";
  h.epoch += 1;
  view.rerender(<Settings />);
  await act(async () => permission.resolve({ granted: false, canAskAgain: true }));
  await waitFor(() => expect(h.toastDismiss).toHaveBeenCalledWith("finance-toast"));
  expect(h.request).not.toHaveBeenCalled();
  expect(h.register).not.toHaveBeenCalled();
  expect(h.error).not.toHaveBeenCalled();
});

it("ignores unrelated taps, retains a failed lookup and opens Activity on retry", async () => {
  h.enabled = true;
  const response = (data: unknown) => ({ notification: { request: { content: { data } } } });
  const event = response({ version: 1, kind: "finance", eventId: "event", audience: "audience" });
  h.target.mockRejectedValueOnce(new Error("offline"));
  h.target.mockResolvedValue({ audience: "audience", destination: "finance_activity" });
  render(<Settings />);
  await waitFor(() => expect(h.lastResponse).toHaveBeenCalled());
  await act(async () => h.response?.(response({ owner: "owner" })));
  expect(h.target).not.toHaveBeenCalled();
  await act(async () => h.response?.(event));
  await waitFor(() => expect(h.error).toHaveBeenCalledWith("Couldn’t open this notification."));
  expect(h.clearLast).not.toHaveBeenCalled();
  await act(async () => h.response?.(event));
  await waitFor(() =>
    expect(h.push).toHaveBeenCalledWith({
      pathname: "/(workspaces)/finances/assistant",
      params: { view: "Activity" },
    }),
  );
});

it("speaks once per launch about a lasting sync failure", async () => {
  h.enabled = true;
  h.register.mockRejectedValue(new Error("offline"));
  render(<Settings />);
  await waitFor(() => expect(h.error).toHaveBeenCalledOnce());
  await act(async () => h.app?.("active"));
  expect(h.register).toHaveBeenCalledTimes(2);
  expect(h.error).toHaveBeenCalledOnce();

  h.register.mockResolvedValueOnce({ audience: "audience" });
  await act(async () => h.app?.("active"));
  expect(h.lastResponse).toHaveBeenCalledOnce();
  expect(h.success).not.toHaveBeenCalled();

  await act(async () => h.app?.("active"));
  expect(h.register).toHaveBeenCalledTimes(4);
  cleanup();
  render(<Settings />);
  await waitFor(() => expect(h.register).toHaveBeenCalledTimes(5));
  await act(async () => {});
  expect(h.error).toHaveBeenCalledOnce();
});

it.each([
  ["the unregister call fails", () => h.disable.mockRejectedValue(new Error("offline"))],
  [
    "this iPhone's saved choice can't be read",
    () => {
      h.readFails = true;
    },
  ],
])("stays silent after notifications are declined, even when %s", async (_case, fail) => {
  h.enabled = true;
  h.permission.mockResolvedValue({ granted: false, canAskAgain: false });
  fail();
  render(<Settings />);
  await act(async () => {});
  for (let page = 0; page < 3; page += 1) await act(async () => h.app?.("active"));
  expect(h.error).not.toHaveBeenCalled();
});

it("does not show a sync error after logout while registration was pending", async () => {
  h.enabled = true;
  const registration = Promise.withResolvers<{ audience: string }>();
  h.register.mockReturnValueOnce(registration.promise);
  const view = render(<Settings />);
  await waitFor(() => expect(h.register).toHaveBeenCalledOnce());
  h.owner = "";
  h.epoch += 1;
  view.rerender(<Settings />);
  await act(async () => registration.reject(new Error("offline")));
  expect(h.error).not.toHaveBeenCalled();
  expect(h.lastResponse).not.toHaveBeenCalled();
});

it.each([
  ["mail_chat", "/mail/chat"],
  ["mail_summary", { pathname: "/mail", params: { summary: "event" } }],
  ["mail_inbox", { pathname: "/mail", params: { mailThread: "thread", notification: "event" } }],
])("opens the authenticated %s notification target", async (destination, route) => {
  h.mailEnabled = true;
  const target = { audience: "audience", destination: String(destination), threadId: "thread" };
  h.target.mockResolvedValue(target);
  render(<Settings />);
  await waitFor(() => expect(h.register).toHaveBeenCalled());
  const data = { version: 1, kind: "mail", eventId: "event", audience: "audience" };
  await act(async () => h.response?.({ notification: { request: { content: { data } } } }));
  await waitFor(() => expect(h.navigate).toHaveBeenCalledWith(route));
  expect(h.target).toHaveBeenCalledWith("event", "installation");
  expect(h.push).not.toHaveBeenCalled();
});

it("opens the repair of a broken connection over Today", async () => {
  h.mailEnabled = true;
  h.target.mockResolvedValue({
    audience: "audience",
    destination: "today",
    connection: { provider: "google", accountId: "account", reconnect: true },
  });
  render(<Settings />);
  await waitFor(() => expect(h.register).toHaveBeenCalled());
  const data = { version: 1, kind: "today", eventId: "event", audience: "audience" };
  await act(async () => h.response?.({ notification: { request: { content: { data } } } }));
  await waitFor(() =>
    expect(h.push).toHaveBeenCalledWith({
      pathname: "/settings/connections/account",
      params: { id: "account", reconnect: "1" },
    }),
  );
  expect(h.navigate).toHaveBeenCalledWith("/");
});
it("toggles Mail alerts independently from Finance and confirms the change with Sonner", async () => {
  render(
    <FinancePushProvider>
      <FinancePushSettings />
      <MailPushSettings />
    </FinancePushProvider>,
  );
  const mail = await screen.findByRole("switch", { name: "Mail alerts" });
  await waitFor(() => expect(mail).toBeEnabled());
  fireEvent.click(mail);
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Mail notifications enabled. iOS controls delivery.", {
      id: "finance-toast",
    }),
  );
  expect(screen.getByRole("switch", { name: "Finances alerts" })).not.toBeChecked();
  expect(screen.queryByText("Mail notifications enabled. iOS controls delivery.")).toBeNull();
  fireEvent.click(mail);
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Mail notifications disabled.", { id: "finance-toast" }),
  );
});
