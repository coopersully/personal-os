import * as Notifications from "expo-notifications";
import type { PendingPermissions } from "./device";

export type { PendingPermissions } from "./device";

/** Loaded on use, like the weather read, so the location module never delays launch. */
const location = () => import("expo-location");

/** iOS answers these at once. Past this it is stuck, and the app goes on without the answer. */
export const answerDeadlineMs = 3000;
const unanswered = Symbol("unanswered");
async function inTime<T>(read: Promise<T>): Promise<T | typeof unanswered> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      read,
      new Promise<typeof unanswered>((resolve) => {
        timer = setTimeout(() => resolve(unanswered), answerDeadlineMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Each read has its own deadline, so one that never answers can't hold back the other. A
 * permission without an answer is left for a later launch; with no answer at all this rejects.
 */
export async function pendingPermissions(): Promise<PendingPermissions> {
  const [alerts, place] = await Promise.all([
    inTime(Notifications.getPermissionsAsync()),
    inTime(
      location().then(async (Location) => {
        const { status } = await Location.getForegroundPermissionsAsync();
        return status === Location.PermissionStatus.UNDETERMINED;
      }),
    ),
  ]);
  if (alerts === unanswered && place === unanswered)
    throw new Error("iOS didn’t say which permissions it has asked about.");
  // After an answer iOS never shows its prompt again; only Settings can change it.
  return {
    notifications:
      alerts !== unanswered &&
      alerts.ios?.status === Notifications.IosAuthorizationStatus.NOT_DETERMINED,
    location: place === true,
  };
}
export async function requestNotifications() {
  const answer = await Notifications.requestPermissionsAsync({
    ios: { allowAlert: true, allowSound: true, allowBadge: false },
  });
  return answer.granted;
}
export async function requestLocation() {
  const Location = await location();
  return (await Location.requestForegroundPermissionsAsync()).granted;
}
