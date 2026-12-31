import { requireOptionalNativeModule } from "expo";
import Constants from "expo-constants";
import { getRandomBytesAsync } from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { workspaceApp } from "../../navigation/workspace-app";

// The Swift reader is targets/notifications/AlertSender.swift; keep these names in step with it.
const service = "app.personal-os.alert-key";
const account = "current";

/** modules/workspace-alerts. Missing in a build made before it existed. */
const native = requireOptionalNativeModule<{
  dress(fireTimes: Record<string, number>, workspace: string): Promise<void>;
}>("WorkspaceAlerts");

function options(): SecureStore.SecureStoreOptions | null {
  const ios = Constants.expoConfig?.ios;
  // Mail's alerts arrive in nohmi or in Mail's own app, so only those keep the key, and share it.
  if ((workspaceApp && workspaceApp !== "mail") || !ios?.bundleIdentifier || !ios.appleTeamId)
    return null;
  return {
    keychainService: service,
    accessGroup: `${ios.appleTeamId}.${ios.bundleIdentifier}`,
    // Most notifications arrive while the iPhone is locked. The key opens a sender's name only.
    keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
  };
}

/**
 * The key the server encrypts a sender's name with, so Apple carries it without reading it. Without
 * one, alerts still arrive and name only the workspace.
 */
export async function alertKey(): Promise<string | undefined> {
  const store = options();
  if (!store || !native) return undefined;
  try {
    const saved = await SecureStore.getItemAsync(account, store);
    if (saved) return saved;
    const key = Array.from(await getRandomBytesAsync(32), (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("");
    await SecureStore.setItemAsync(account, key, store);
    return key;
  } catch {
    return undefined;
  }
}

/** At sign-out: an alert still on its way can no longer name who wrote. */
export async function forgetAlertKey(): Promise<void> {
  const store = options();
  if (!store) return;
  // One more try, because a key left behind would keep naming who wrote.
  await SecureStore.deleteItemAsync(account, store)
    .catch(() => SecureStore.deleteItemAsync(account, store))
    .catch(() => undefined);
}

/**
 * Shows the workspace's icon on notifications this iPhone has scheduled, given when each is due in
 * milliseconds. Without the module they stay plain.
 */
export async function showWorkspace(
  fireTimes: Record<string, number>,
  workspace: "tasks",
): Promise<void> {
  if (Object.keys(fireTimes).length)
    await native?.dress(fireTimes, workspace).catch(() => undefined);
}
