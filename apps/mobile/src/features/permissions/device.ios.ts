import * as Notifications from "expo-notifications";
import type { PendingPermissions } from "./device";

export type { PendingPermissions } from "./device";

/** Loaded on use, like the weather read, so the location module never delays launch. */
const location = () => import("expo-location");

export async function pendingPermissions(): Promise<PendingPermissions> {
  const Location = await location();
  const [alerts, place] = await Promise.all([
    Notifications.getPermissionsAsync(),
    Location.getForegroundPermissionsAsync(),
  ]);
  // After an answer iOS never shows its prompt again; only Settings can change it.
  return {
    notifications: alerts.ios?.status === Notifications.IosAuthorizationStatus.NOT_DETERMINED,
    location: place.status === Location.PermissionStatus.UNDETERMINED,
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
