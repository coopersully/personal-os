import * as Notifications from "expo-notifications";
import { router } from "expo-router";
import * as SecureStore from "expo-secure-store";
import {
  createContext,
  type PropsWithChildren,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { AppState, Linking } from "react-native";
import { actionToast } from "../../components/action-toast";
import { SectionNote } from "../../components/forms/section-content";
import { ownReason } from "../../lib/plain-reason";
import { useWorkspaceAccess } from "../../navigation/access";
import { workspaceApp } from "../../navigation/workspace-app";
import { useAuth } from "../auth/context";
import { Action, Section, ToggleRow } from "../tasks/ui";
import { showWorkspace } from "./alert-key";
import {
  alertsWanted,
  dueAlertsKey as key,
  onAlertPermissionChange,
  onDueAlertsRefresh,
} from "./events";
import { FinancePushProvider, FinancePushSettings } from "./finance-push-provider";
import { loadAlertItems } from "./load-items";
import { OwnAppRow } from "./own-app-row";
import { OwnAppsProvider, useOwnApps } from "./own-apps";
import { alertTarget, notificationChanges, notificationPrefix, planAlerts } from "./plan";

// No critical/time-sensitive entitlement, badge inflation, or foreground interruption.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: false,
    shouldSetBadge: false,
    shouldShowBanner: false,
    shouldShowList: true,
  }),
});
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(job: () => Promise<T>): Promise<T> {
  const result = queue.then(job, job);
  queue = result.catch(() => {});
  return result;
}
const Context = createContext<{
  enabled: boolean;
  pending: boolean;
  status: string;
  setEnabled: (value: boolean) => void;
  refresh: () => void;
  test: () => void;
} | null>(null);
const permitted = (p: Notifications.NotificationPermissionsStatus) =>
  p.granted || p.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL;
async function clearOwned(exceptOwner?: string) {
  for (const request of await Notifications.getAllScheduledNotificationsAsync())
    if (
      request.identifier.startsWith(notificationPrefix) &&
      request.content.data?.owner !== exceptOwner
    )
      await Notifications.cancelScheduledNotificationAsync(request.identifier);
  for (const notification of await Notifications.getPresentedNotificationsAsync())
    if (
      notification.request.identifier.startsWith(notificationPrefix) &&
      notification.request.content.data?.owner !== exceptOwner
    )
      await Notifications.dismissNotificationAsync(notification.request.identifier);
}
/** Quiet retries after a failure wait 1, 2, 4… minutes, never more than half an hour. */
const longestRetryGap = 30;
const report = () =>
  actionToast("Couldn’t refresh device alerts. Open Task preferences to retry.").error({
    id: "due-alert-sync",
  });

export function NotificationProvider({ children }: PropsWithChildren) {
  return (
    <OwnAppsProvider>
      <DueAlertsProvider>{children}</DueAlertsProvider>
    </OwnAppsProvider>
  );
}
function DueAlertsProvider({ children }: PropsWithChildren) {
  const { state, session } = useAuth();
  // Due alerts read Tasks, so an account without it never schedules one. Only nohmi does: Tasks' own
  // app is sent them by the server, and where that one alerts, nohmi leaves them to it.
  const own = useOwnApps();
  const tasks = useWorkspaceAccess().includes("tasks") && !workspaceApp && !own?.includes("tasks");
  const unknown = state.status === "signedIn" && !own;
  const owner = state.status === "signedIn" && tasks ? state.user.id : null;
  const ownerRef = useRef(owner);
  ownerRef.current = owner;
  const enabledRef = useRef(false);
  const [enabled, setEnabledState] = useState(false);
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState("Not enabled");
  const handled = useRef(new Set<string>());

  async function sync(id: string) {
    if (ownerRef.current !== id || !enabledRef.current) return;
    const permission = await Notifications.getPermissionsAsync();
    if (ownerRef.current !== id) return;
    setStatus(permitted(permission) ? "Allowed by iOS" : "Not allowed by iOS");
    setEnabledState(permitted(permission));
    if (!permitted(permission)) {
      await clearOwned();
      return;
    }
    const api = session.api();
    const items = await loadAlertItems(
      (query) => api.listTaskWorkspace(query),
      () => ownerRef.current === id && enabledRef.current,
    );
    if (!items) return;
    const desired = planAlerts(id, items, Date.now());
    const existing = await Notifications.getAllScheduledNotificationsAsync();
    const changes = notificationChanges(
      desired,
      existing.map((request) => ({
        identifier: request.identifier,
        dueAt: request.content.data?.dueAt,
        look: request.content.data?.look,
      })),
      Date.now(),
    );
    for (const identifier of changes.cancel) {
      if (ownerRef.current !== id || !enabledRef.current) return;
      await Notifications.cancelScheduledNotificationAsync(identifier);
    }
    const scheduled: Record<string, number> = {};
    try {
      for (const alert of changes.schedule) {
        if (ownerRef.current !== id || !enabledRef.current) return;
        if (Date.parse(alert.dueAt) <= Date.now()) {
          // Its time came while others were scheduled: don't leave one with an older time behind.
          await Notifications.cancelScheduledNotificationAsync(alert.identifier);
          continue;
        }
        await Notifications.scheduleNotificationAsync({
          identifier: alert.identifier,
          content: {
            title: "Tasks",
            body: alert.kind === "task" ? "A task is due." : "A reminder is due.",
            sound: "default",
            data: { ...alert },
            threadIdentifier: "personal-os-tasks",
          },
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.DATE,
            date: new Date(alert.dueAt),
          },
        });
        scheduled[alert.identifier] = Date.parse(alert.dueAt);
      }
    } finally {
      await showWorkspace(scheduled, "tasks");
    }
  }
  const syncRef = useRef(sync);
  syncRef.current = sync;
  // A lasting failure is one piece of news: it is reported once, then again only after a success.
  const failures = useRef(0);
  const skippedMinutes = useRef(0);
  const failed = () => {
    failures.current += 1;
    skippedMinutes.current = Math.min(2 ** (failures.current - 1), longestRetryGap) - 1;
    if (failures.current === 1) report();
  };
  const succeeded = () => {
    failures.current = 0;
    skippedMinutes.current = 0;
  };
  const outcome = useRef({ failed, succeeded });
  useEffect(() => {
    if (state.status === "checking" || state.status === "unavailable" || unknown) return;
    enabledRef.current = false;
    setEnabledState(false);
    setStatus("Not enabled");
    handled.current.clear();
    outcome.current.succeeded();
    void serial(async () => {
      await clearOwned(owner ?? undefined);
      if (!owner || ownerRef.current !== owner) return;
      const saved = await SecureStore.getItemAsync(key(owner));
      if (ownerRef.current !== owner) return;
      enabledRef.current = alertsWanted(saved);
      if (enabledRef.current) await syncRef.current(owner);
    }).catch(outcome.current.failed);
  }, [owner, state.status, unknown]);
  useEffect(() => {
    const refresh = () => {
      const id = ownerRef.current;
      if (id && enabledRef.current)
        void serial(() => syncRef.current(id)).then(
          outcome.current.succeeded,
          outcome.current.failed,
        );
    };
    const app = AppState.addEventListener("change", (next) => {
      if (next === "active") refresh();
    });
    const stop = onDueAlertsRefresh(refresh);
    const stopPermission = onAlertPermissionChange(refresh);
    const timer = setInterval(() => {
      if (AppState.currentState !== "active") return;
      if (skippedMinutes.current > 0) skippedMinutes.current -= 1;
      else refresh();
    }, 60_000);
    return () => {
      app.remove();
      stop();
      stopPermission();
      clearInterval(timer);
    };
  }, []);
  useEffect(() => {
    if (!owner) return;
    const open = (response: Notifications.NotificationResponse) => {
      const target = alertTarget(
        response.notification.request.content.data ?? {},
        ownerRef.current,
      );
      const requestId = response.notification.request.identifier;
      if (!requestId.startsWith(notificationPrefix)) return;
      void Notifications.clearLastNotificationResponseAsync().catch(outcome.current.failed);
      const identifier = `${requestId}:${response.notification.date}`;
      if (!target || handled.current.has(identifier)) return;
      handled.current.add(identifier);
      router.push({ pathname: "/task-editor", params: target });
    };
    const listener = Notifications.addNotificationResponseReceivedListener(open);
    void Notifications.getLastNotificationResponseAsync()
      .then((response) => {
        if (response && ownerRef.current === owner) open(response);
      })
      .catch(outcome.current.failed);
    return () => listener.remove();
  }, [owner]);
  async function change(value: boolean) {
    if (!owner || pending) return;
    const id = owner;
    setPending(true);
    const toastId = actionToast(
      value ? "Enabling device alerts…" : "Disabling device alerts…",
    ).loading();
    try {
      await serial(async () => {
        if (ownerRef.current !== id) throw new Error("Your account changed. Please try again.");
        if (value) {
          let p = await Notifications.getPermissionsAsync();
          if (!permitted(p) && p.canAskAgain)
            p = await Notifications.requestPermissionsAsync({
              ios: { allowAlert: true, allowSound: true, allowBadge: false },
            });
          if (!permitted(p)) {
            setStatus("Not allowed by iOS");
            throw new Error("Notifications are disabled. Allow them in iOS Settings.");
          }
        }
        if (ownerRef.current !== id) throw new Error("Your account changed. Please try again.");
        await SecureStore.setItemAsync(key(id), value ? "enabled" : "disabled");
        if (ownerRef.current !== id) throw new Error("Your account changed. Please try again.");
        enabledRef.current = value;
        setEnabledState(value);
        if (value) {
          await syncRef.current(id);
          succeeded();
        } else {
          await clearOwned();
          setStatus("Not enabled");
        }
      });
      actionToast(
        value
          ? "Device alert scheduling enabled. iOS controls delivery."
          : "Device alerts disabled.",
      ).success({ id: toastId });
    } catch (error) {
      actionToast("Couldn’t update device alerts").error({
        id: toastId,
        description: ownReason(error),
      });
    } finally {
      setPending(false);
    }
  }
  return (
    <Context.Provider
      value={{
        enabled,
        pending,
        status,
        setEnabled: (value) => void change(value),
        test: () => {
          if (!owner || !enabledRef.current) return;
          const id = actionToast("Scheduling test alert…").loading();
          void serial(async () => {
            if (ownerRef.current !== owner || !enabledRef.current)
              throw new Error("Your notification settings changed.");
            if (!permitted(await Notifications.getPermissionsAsync()))
              throw new Error("Allow notifications in iOS Settings first.");
            const at = Date.now() + 5000;
            await Notifications.scheduleNotificationAsync({
              identifier: `${notificationPrefix}${owner}.test`,
              content: {
                title: "Tasks",
                body: "Your test notification.",
                sound: "default",
                data: { owner },
              },
              trigger: {
                type: Notifications.SchedulableTriggerInputTypes.DATE,
                date: new Date(at),
              },
            });
            await showWorkspace({ [`${notificationPrefix}${owner}.test`]: at }, "tasks");
          })
            .then(() =>
              actionToast(
                "Test scheduled for 5 seconds. Background nohmi to check the banner.",
              ).unseen({
                id,
              }),
            )
            .catch(() => actionToast("Couldn’t schedule a test notification.").error({ id }));
        },
        refresh: () => {
          if (!owner) return;
          const id = actionToast("Refreshing device alerts…").loading();
          void serial(() => syncRef.current(owner))
            .then(() => {
              succeeded();
              actionToast("Device schedule refreshed. iOS controls delivery.").success({ id });
            })
            .catch(() => actionToast("Couldn’t refresh device alerts.").error({ id }));
        },
      }}
    >
      <FinancePushProvider>{children}</FinancePushProvider>
    </Context.Provider>
  );
}
/** Task and reminder alerts on this iPhone, for a page that switches them. */
export function useDueAlerts() {
  return useContext(Context);
}
export function NotificationSettings() {
  const state = useContext(Context);
  const elsewhere = useOwnApps()?.includes("tasks");
  const access = useWorkspaceAccess().includes("tasks");
  const tasks = access && !elsewhere;
  if (!state) return null;
  return (
    <>
      <FinancePushSettings />
      {access && elsewhere && <OwnAppRow title="Tasks" app="tasks" />}
      <Section title="On this iPhone">
        {tasks && (
          <ToggleRow
            label="Tasks and reminders"
            value={state.enabled}
            disabled={state.pending}
            onChange={state.setEnabled}
          />
        )}
        {tasks && state.status === "Not allowed by iOS" && (
          <SectionNote warning>{state.status}</SectionNote>
        )}
        {state.enabled && (
          <Action label="Send test notification" disabled={state.pending} onPress={state.test} />
        )}
        {state.enabled && (
          <Action label="Refresh alerts" disabled={state.pending} onPress={state.refresh} />
        )}
        <Action
          label="Open iPhone settings"
          onPress={() => {
            void Linking.openSettings().catch(() =>
              actionToast("Couldn’t open iOS Settings.").error(),
            );
          }}
        />
      </Section>
    </>
  );
}
