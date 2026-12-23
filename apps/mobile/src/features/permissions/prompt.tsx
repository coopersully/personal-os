import { router, useRootNavigationState } from "expo-router";
import * as SecureStore from "expo-secure-store";
import { useEffect } from "react";
import { useWorkspaceAccess } from "../../navigation/access";
import { type PendingPermissions, pendingPermissions } from "./device";

const askedKey = "personal-os.device-permissions.v1";
export const rememberAsked = () => SecureStore.setItemAsync(askedKey, "asked");

/** Location serves the weather on Today, so an account without Today is never asked for it. */
export async function permissionsToAsk(today: boolean): Promise<PendingPermissions> {
  const pending = await pendingPermissions();
  return { ...pending, location: today && pending.location };
}

/**
 * Opens the permissions page once for a signed-in person iOS has not asked yet. Notifications are
 * asked again after a reinstall, which clears iOS's answer. Location is not: "Allow Once" clears
 * it at every launch, and the page must not come back each time.
 */
export function PermissionPrompt() {
  const ready = !!useRootNavigationState()?.key;
  const today = useWorkspaceAccess().full;
  useEffect(() => {
    if (!ready) return;
    let live = true;
    void Promise.all([permissionsToAsk(today), SecureStore.getItemAsync(askedKey)])
      .then(([pending, asked]) => {
        if (live && (pending.notifications || (pending.location && !asked)))
          router.push("/permissions");
      })
      // Nothing was asked for, so there is nothing to report; the next launch checks again.
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [ready, today]);
  return null;
}
