import { createListeners } from "../../lib/listeners";

const dueAlerts = createListeners();
export const refreshDueAlerts = dueAlerts.notify;
export const onDueAlertsRefresh = dueAlerts.subscribe;

/** Every alert channel rereads iOS permission, for the moment the person answers its prompt. */
const permission = createListeners();
export const alertPermissionChanged = permission.notify;
export const onAlertPermissionChange = permission.subscribe;

/** Where the choice about due tasks is kept, by nohmi and by Tasks' own app. */
export const dueAlertsKey = (owner: string) => `personal-os.due-alerts.v1.${owner}`;

/** Alerts are on unless this person turned them off; iOS permission still decides delivery. */
export const alertsWanted = (saved: string | null) => saved !== "disabled";

/** A push failure that lasts is one piece of news, so each launch says it at most once. */
export const syncNotice = { shown: false };

/** A workspace's alert choices changed, so what its icon counts may have too. */
const choices = createListeners();
export const alertChoicesChanged = choices.notify;
export const onAlertChoices = choices.subscribe;
