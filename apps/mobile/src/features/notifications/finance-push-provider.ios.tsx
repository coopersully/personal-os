import type { WorkspaceAppId } from "@personal-os/domain";
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { type Href, router } from "expo-router";
import * as SecureStore from "expo-secure-store";
import { createContext, type PropsWithChildren, useContext, useEffect, useState } from "react";
import { AppState, Linking } from "react-native";
import { actionToast, dismissToast } from "../../components/action-toast";
import { connectionRepair } from "../../components/connection-repair";
import { ownReason } from "../../lib/plain-reason";
import { workspaceApp } from "../../navigation/workspace-app";
import { mobileApiOrigin, useAuth } from "../auth/context";
import { originStorageScope } from "../auth/origin";
import { Action, Section, ToggleRow } from "../tasks/ui";
import { alertKey, forgetAlertKey } from "./alert-key";
import { alertsWanted, dueAlertsKey, onAlertPermissionChange, syncNotice } from "./events";
import { createFinancePush, financePushPayload } from "./finance-push";
import { installationId, phoneId } from "./installation";
import { OwnAppRow } from "./own-app-row";
import { useOwnApps } from "./own-apps";
import { useAppBadge } from "./use-app-badge";

const Context = createContext<{
  enabled: boolean;
  pending: boolean;
  mailEnabled: boolean;
  /** False when this build has no APNs environment, so push can never start. */
  supported: boolean;
  change: (enabled: boolean, channel?: "finance" | "mail") => void;
} | null>(null);
const originScope = originStorageScope(mobileApiOrigin);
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
/** Where each workspace asks everything it has to ask. */
const decisionsPath = {
  mail: "/mail/decisions",
  tasks: "/tasks",
  calendar: "/calendar/decisions",
  finances: "/finances/decisions",
  notes: "/notes",
} as const satisfies Record<WorkspaceAppId, Href>;
const capitalized = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);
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
  useAppBadge(supported ? owner : null, signedOut);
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
    // The Keychain is shared, so a choice made in nohmi or in the workspace's own app is one choice.
    const key =
      workspaceApp === "tasks"
        ? dueAlertsKey(owner)
        : `personal-os.finance-push.enabled.v1.${originScope}.${owner}`;
    const single = !workspaceApp || workspaceApp === "finances" || workspaceApp === "tasks";
    const mailKey = `personal-os.mail-push.enabled.v1.${originScope}.${owner}`;
    let mailConsent = false;
    let consent: boolean | null = null;
    const reportSyncFailure = async () => {
      const silent = () =>
        !current() || (!workspaceApp && consent === false && !mailConsent) || syncNotice.shown;
      if (silent()) return;
      // Without permission there is nothing to sync, whatever else went wrong.
      const allowed = await Notifications.getPermissionsAsync().then(permitted, () => false);
      if (!allowed || silent()) return;
      syncNotice.shown = true;
      actionToast(
        `Couldn’t sync iPhone notifications. Open ${workspaceApp ? "Settings" : "Notifications settings"} to retry.`,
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
      ...(workspaceApp && { app: { id: workspaceApp, phoneId } }),
      mail: {
        read: async () =>
          (!workspaceApp || workspaceApp === "mail") &&
          alertsWanted(await SecureStore.getItemAsync(mailKey)),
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
        return single && alertsWanted(await SecureStore.getItemAsync(key));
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
            ios: { allowAlert: true, allowSound: true, allowBadge: true },
          });
        // Allowed before nohmi counted on its icon. iOS adds the number without asking again.
        if (permitted(permission) && permission.ios?.allowsBadge === null)
          await Notifications.requestPermissionsAsync({
            ios: { allowAlert: true, allowSound: true, allowBadge: true },
          }).catch(() => {});
        return permitted(permission);
      },
      token: nativeToken,
      open: (destination, event) => {
        if (event.decisions) {
          router.navigate(decisionsPath[event.decisions]);
          return;
        }
        if (destination === "event") {
          router.navigate("/calendar");
          if (event.event)
            router.push({ pathname: "/calendar-event", params: { id: event.event.id } });
          return;
        }
        if (destination === "today") {
          router.navigate("/");
          if (event.connection) router.push(connectionRepair(event.connection));
          return;
        }
        if (destination === "tasks" || (destination === "task" && !event.task)) {
          router.navigate("/tasks");
          return;
        }
        if (event.task) {
          router.push({ pathname: "/task-editor", params: event.task });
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
      // Read again: the other app on this iPhone may have changed the choice.
      void next.restore().then(replayResponse).catch(reportSyncFailure);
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
    const name = workspaceApp ? "" : channel === "mail" ? "Mail " : "Finance ";
    const what = `${name}notifications`;
    if (!controller || pending) return;
    setPending(true);
    const id = actionToast(value ? `Enabling ${what}…` : `Disabling ${what}…`).loading();
    void controller
      .change(value, channel)
      .then(() => {
        if (session.epoch() === epoch)
          actionToast(
            value
              ? `${capitalized(what)} enabled. iOS controls delivery.`
              : `${capitalized(what)} disabled.`,
          ).success({ id });
        else dismissToast(id);
      })
      .catch((error: unknown) => {
        if (session.epoch() === epoch)
          actionToast(`Couldn’t update ${what}`).error({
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
  const elsewhere = useOwnApps()?.includes("finances");
  if (!state) return null;
  if (elsewhere) return <OwnAppRow title="Finances" app="finances" />;
  return (
    <Section title="Finances">
      <ToggleRow
        label="Finances alerts"
        value={state.enabled}
        disabled={state.pending}
        onChange={state.change}
      />
    </Section>
  );
}

export function MailPushSettings() {
  const state = useContext(Context);
  const elsewhere = useOwnApps()?.includes("mail");
  if (!state) return null;
  if (elsewhere) return <OwnAppRow title="This iPhone" app="mail" />;
  return (
    <Section title="This iPhone">
      <ToggleRow
        label="Mail alerts"
        value={state.mailEnabled}
        disabled={state.pending}
        onChange={(value) => state.change(value, "mail")}
      />
    </Section>
  );
}

/** In a workspace's own app: whether it may alert this iPhone. */
export function OwnAlertSettings() {
  const state = useContext(Context);
  if (!state?.supported || !workspaceApp) return null;
  const mail = workspaceApp === "mail";
  const single = mail || workspaceApp === "tasks" || workspaceApp === "finances";
  return (
    <Section title="This iPhone">
      {/* Calendar and Notes have a choice for each kind of alert and none for all of them. */}
      {single && (
        <ToggleRow
          label="Notifications"
          value={mail ? state.mailEnabled : state.enabled}
          disabled={state.pending}
          onChange={(value) => state.change(value, mail ? "mail" : "finance")}
        />
      )}
      <Action
        label="Notifications in iPhone settings"
        onPress={() =>
          void Linking.openSettings().catch(() =>
            actionToast("Couldn’t open iOS Settings.").error(),
          )
        }
      />
    </Section>
  );
}
