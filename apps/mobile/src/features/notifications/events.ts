import { createListeners } from "../../lib/listeners";

const dueAlerts = createListeners();
export const refreshDueAlerts = dueAlerts.notify;
export const onDueAlertsRefresh = dueAlerts.subscribe;

/** Every alert channel rereads iOS permission, for the moment the person answers its prompt. */
const permission = createListeners();
export const alertPermissionChanged = permission.notify;
export const onAlertPermissionChange = permission.subscribe;

/** Alerts are on unless this person turned them off; iOS permission still decides delivery. */
export const alertsWanted = (saved: string | null) => saved !== "disabled";

/** A push failure that lasts is one piece of news, so each launch says it at most once. */
export const syncNotice = { shown: false };
