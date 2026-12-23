/** What iOS has not asked this person about yet. */
export type PendingPermissions = { notifications: boolean; location: boolean };

/** Browsers ask when a feature is used, so there is nothing to collect up front. */
export async function pendingPermissions(): Promise<PendingPermissions> {
  return { notifications: false, location: false };
}
export async function requestNotifications() {
  return false;
}
export async function requestLocation() {
  return false;
}
