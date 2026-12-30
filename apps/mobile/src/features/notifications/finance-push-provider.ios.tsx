import Constants from "expo-constants";
import { randomUUID } from "expo-crypto";
import * as Notifications from "expo-notifications";
import { router } from "expo-router";
import * as SecureStore from "expo-secure-store";
import { createContext, type PropsWithChildren, useContext, useEffect, useState } from "react";
import { AppState } from "react-native";
import { actionToast, dismissToast } from "../../components/action-toast";
import { connectionRepair } from "../../components/connection-repair";
import { ownReason } from "../../lib/plain-reason";
import { mobileApiOrigin, useAuth } from "../auth/context";
import { originStorageScope } from "../auth/origin";
import { Section, ToggleRow } from "../tasks/ui";
import { alertKey, forgetAlertKey } from "./alert-key";
import { alertsWanted, onAlertPermissionChange, syncNotice } from "./events";
import { createFinancePush, financePushPayload } from "./finance-push";

const Context = createContext<{
  enabled: boolean;
  pending: boolean;
  mailEnabled: boolean;
  /** False when this build has no APNs environment, so push can never start. */
  supported: boolean;
  change: (enabled: boolean, channel?: "finance" | "mail") => void;
} | null>(null);
const originScope = originStorageScope(mobileApiOrigin);
const installationKey = `personal-os.finance-push.installation.v1.${originScope}`;
let installation: Promise<string> | undefined;
function installationId() {
  if (installation) return installation;
  installation = (async () => {
    const saved = await SecureStore.getItemAsync(installationKey);
    if (saved) return saved;
    const id = randomUUID();
    await SecureStore.setItemAsync(installationKey, id);
    return id;
  })().catch((error: unknown) => {
    installation = undefined;
    throw error;
  });
  return installation;
}
async function clearPresented() {
  for (const notification of await Notifications.getPresentedNotificationsAsync()) {
    if (financePushPayload(notification.request.content.data))
      await Notifications.dismissNotificationAsync(notification.request.identifier);
  }
}
async function nativeToken() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const token = await Promise.race([
      Notifications.getDevicePushTokenAsync(),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(
          () =>
            reject(
              new Error("Couldn’t register this iPhone. Check your connection and try again."),
            ),
          15_000,
        );
      }),
    ]);
    if (token.type !== "ios" || typeof token.data !== "string")
      throw new Error("Native iPhone push registration is unavailable.");
    return token.data;
  } finally {
    clearTimeout(timer);
  }
}
const permitted = (status: Notifications.NotificationPermissionsStatus) =>
  status.granted || status.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL;
export function FinancePushProvider({ children }: PropsWithChildren) {
  const { state, session } = useAuth();
  const owner = state.status === "signedIn" ? state.user.id : null;
  const epoch = session.epoch();
  const apnsEnvironment: unknown = Constants.expoConfig?.extra?.apnsEnvironment;
  const supported =
    owner !== null && (apnsEnvironment === "sandbox" || apnsEnvironment === "production");
  const [mailEnabled, setMailEnabled] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [pending, setPending] = useState(false);
  const [controller, setController] = useState<ReturnType<typeof createFinancePush> | null>(null);
  const signedOut = state.status === "signedOut";
  useEffect(() => {
    if (signedOut) void forgetAlertKey();
  }, [signedOut]);
  useEffect(() => {
    setEnabled(false);
    setMailEnabled(false);
    setPending(false);
    setController(null);
    // Clear private notifications when entering or leaving an account. Tasks use their own cleanup.
    const cleared = clearPresented();
    if (!owner) {
      void cleared.catch(() => {});
      return;
    }
    const environment: unknown = Constants.expoConfig?.extra?.apnsEnvironment;
    if (environment !== "sandbox" && environment !== "production") {
      void cleared.catch(() => {});
      return;
    }
    let live = true;
    const current = () => live && session.epoch() === epoch;
    const key = `personal-os.finance-push.enabled.v1.${originScope}.${owner}`;
    const mailKey = `personal-os.mail-push.enabled.v1.${originScope}.${owner}`;
    let mailConsent = false;
    let consent: boolean | null = null;
    const reportSyncFailure = async () => {
      const silent = () => !current() || (consent === false && !mailConsent) || syncNotice.shown;
      if (silent()) return;
      // Without permission there is nothing to sync, whatever else went wrong.
      const allowed = await Notifications.getPermissionsAsync().then(permitted, () => false);
      if (!allowed || silent()) return;
      syncNotice.shown = true;
      actionToast(
        "Couldn’t sync iPhone notifications. Open Notifications settings to retry.",
      ).error({
        id: "finance-push-sync",
      });
    };
    // API implementation is supplied by the shared typed client, never by an Expo push service.
    const api = session.api();
    const next = createFinancePush({
      api,
      environment,
      current,
      installationId,
      alertKey,
      clearPresented,
      mail: {
        read: async () => alertsWanted(await SecureStore.getItemAsync(mailKey)),
        save: (value) => SecureStore.setItemAsync(mailKey, value ? "enabled" : "disabled"),
        update: (value) => {
          if (current()) {
            mailConsent = value;
            setMailEnabled(value);
          }
        },
      },
      readEnabled: async () => {
        await cleared;
        return alertsWanted(await SecureStore.getItemAsync(key));
      },
      saveEnabled: (value) => SecureStore.setItemAsync(key, value ? "enabled" : "disabled"),
      update: (value) => {
        if (current()) {
          consent = value;
          setEnabled(value);
        }
      },
      permission: async (request) => {
        let permission = await Notifications.getPermissionsAsync();
        if (!current()) return false;
        if (request && !permitted(permission) && permission.canAskAgain)
          permission = await Notifications.requestPermissionsAsync({
            ios: { allowAlert: true, allowSound: true, allowBadge: false },
          });
        return permitted(permission);
      },
      token: nativeToken,
      open: (destination, event) => {
        if (destination === "today") {
          router.navigate("/");
          if (event.connection) router.push(connectionRepair(event.connection));
          return;
        }
        if (destination === "mail_chat") {
          router.navigate("/mail/chat");
          return;
        }
        if (destination === "mail_summary" || destination === "mail_inbox") {
          router.navigate({
            pathname: "/mail",
            params:
              destination === "mail_summary"
                ? { summary: event.eventId }
                : { mailThread: event.threadId, notification: event.eventId },
          });
          return;
        }
        if (destination === "finance_attention") {
          router.push({
            pathname: "/finance-notification",
            params: { eventId: event.eventId, installationId: event.installationId },
          });
          return;
        }
        router.push({
          pathname: "/(workspaces)/finances/assistant",
          params: { view: destination === "finance_chat" ? "Conversation" : "Activity" },
        });
      },
    });
    setController(next);
    // Background success stays silent; a synchronization failure speaks once a launch.
    const refresh = () => {
      void next.refresh().then(replayResponse).catch(reportSyncFailure);
    };
    const response = (value: Notifications.NotificationResponse) => {
      if (!financePushPayload(value.notification.request.content.data)) return;
      void next
        .tap(value.notification.request.content.data)
        .then((consumed) => {
          if (consumed && current())
            void Notifications.clearLastNotificationResponseAsync().catch(() => {});
        })
        .catch(() => {
          if (current()) actionToast("Couldn’t open this notification.").error();
        });
    };
    const replayResponse = async () => {
      if (!current()) return;
      const last = await Notifications.getLastNotificationResponseAsync();
      if (last && current()) response(last);
    };
    void next.restore().then(replayResponse).catch(reportSyncFailure);
    const app = AppState.addEventListener("change", (value) => {
      if (value === "active") refresh();
    });
    const stopPermission = onAlertPermissionChange(refresh);
    const tokens = Notifications.addPushTokenListener((token) => {
      // Asking APNs for another token inside this listener can trigger a token loop.
      if (token.type === "ios" && typeof token.data === "string")
        void next.refresh(token.data).then(replayResponse).catch(reportSyncFailure);
    });
    const responses = Notifications.addNotificationResponseReceivedListener(response);
    return () => {
      live = false;
      next.dispose();
      app.remove();
      stopPermission();
      tokens.remove();
      responses.remove();
      void clearPresented().catch(() => {});
    };
  }, [owner, epoch, session]);
  function change(value: boolean, channel: "finance" | "mail" = "finance") {
    const name = channel === "mail" ? "Mail" : "Finance";
    if (!controller || pending) return;
    setPending(true);
    const id = actionToast(
      value ? `Enabling ${name} notifications…` : `Disabling ${name} notifications…`,
    ).loading();
    void controller
      .change(value, channel)
      .then(() => {
        if (session.epoch() === epoch)
          actionToast(
            value
              ? `${name} notifications enabled. iOS controls delivery.`
              : `${name} notifications disabled.`,
          ).success({ id });
        else dismissToast(id);
      })
      .catch((error: unknown) => {
        if (session.epoch() === epoch)
          actionToast(`Couldn’t update ${name} notifications`).error({
            id,
            description: ownReason(error),
          });
        else dismissToast(id);
      })
      .finally(() => {
        if (session.epoch() === epoch) setPending(false);
      });
  }
  return (
    <Context.Provider
      value={{ enabled, mailEnabled, pending: pending || !controller, supported, change }}
    >
      {children}
    </Context.Provider>
  );
}
/** This iPhone's notification state, for setup flows that offer to turn it on. */
/** Push state for flows that offer it, or null when this build cannot deliver push at all. */
export function useFinancePush() {
  const state = useContext(Context);
  return state?.supported ? state : null;
}
export function FinancePushSettings() {
  const state = useContext(Context);
  if (!state) return null;
  return (
    <Section title="Finance on this iPhone">
      <ToggleRow
        label="Finance notifications"
        value={state.enabled}
        disabled={state.pending}
        onChange={state.change}
      />
    </Section>
  );
}

export function MailPushSettings() {
  const state = useContext(Context);
  if (!state) return null;
  return (
    <Section title="This iPhone">
      <ToggleRow
        label="Allow Mail notifications"
        value={state.mailEnabled}
        disabled={state.pending}
        onChange={(value) => state.change(value, "mail")}
      />
    </Section>
  );
}
