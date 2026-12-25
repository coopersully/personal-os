const listeners = new Set<() => void>();
export function refreshDueAlerts() {
  for (const listener of listeners) listener();
}
export function onDueAlertsRefresh(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Every alert channel rereads iOS permission, for the moment the person answers its prompt. */
const permissionListeners = new Set<() => void>();
export function alertPermissionChanged() {
  for (const listener of permissionListeners) listener();
}
export function onAlertPermissionChange(listener: () => void) {
  permissionListeners.add(listener);
  return () => {
    permissionListeners.delete(listener);
  };
}

/** Alerts are on unless this person turned them off; iOS permission still decides delivery. */
export const alertsWanted = (saved: string | null) => saved !== "disabled";

/** A push failure that lasts is one piece of news, so each launch says it at most once. */
export const syncNotice = { shown: false };
