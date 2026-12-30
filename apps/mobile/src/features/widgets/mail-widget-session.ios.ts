import { ExtensionStorage } from "@bacons/apple-targets";
import Constants from "expo-constants";
import { CryptoDigestAlgorithm, digestStringAsync, randomUUID } from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { workspaceApp } from "../../navigation/workspace-app";
import { clearRitualLiveActivity } from "./ritual-live-activity";

// The session handoff to the iPhone widgets and Siri. The Swift reader is
// targets/widgets/_shared/MailWidgetSession.swift; keep these names in step with it.
const service = "app.personal-os.widget-session";
const account = "current";
const generationKey = "todaySessionGeneration";
const identityKey = "mailGlanceIdentity";

function groups() {
  const ios = Constants.expoConfig?.ios;
  if (!ios?.bundleIdentifier || !ios.appleTeamId) return null;
  return {
    appGroup: `group.${ios.bundleIdentifier}`,
    keychainGroup: `${ios.appleTeamId}.${ios.bundleIdentifier}`,
  };
}

// Every share and withdrawal runs in call order, so an older share still in flight can never
// commit after a later sign-out: the last requested state always wins.
let queue: Promise<void> = Promise.resolve();

/**
 * Shares the signed-in session with widgets, or withdraws it at sign-out. The token stays in the
 * Keychain, readable only while the iPhone is unlocked; the App Group holds only an identity
 * marker so a locked widget can show that person's last glance. Failure never affects the app's
 * own session: widgets then ask the person to open nohmi.
 */
export function shareSessionWithWidgets(origin: string, token: string | null) {
  const next = queue.then(() => handOff(origin, token));
  // A failed handoff never blocks the ones after it.
  queue = next.catch(() => undefined);
  return next;
}

async function handOff(origin: string, token: string | null) {
  const ids = groups();
  if (!ids) return;
  const options = {
    keychainService: service,
    accessGroup: ids.keychainGroup,
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  };
  // The widgets belong to the main app, so only it hands them a session. A sign-out from a
  // workspace's own app still ends theirs.
  if (workspaceApp) {
    if (!token) await SecureStore.deleteItemAsync(account, options).catch(() => undefined);
    return;
  }
  const storage = new ExtensionStorage(ids.appGroup);
  try {
    if (token) {
      const digest = await digestStringAsync(CryptoDigestAlgorithm.SHA256, token);
      const marker = `${origin}|${digest}`;
      // A switch withdraws the previous person before writing the next, so widgets never keep
      // reading them if the write below fails (for instance while the iPhone is locked).
      const same = storage.get(identityKey) === marker;
      if (!same) storage.remove(identityKey);
      // Re-entering the same account must not revive its old requests, timelines or actions.
      const generation = same && storage.get(generationKey);
      const rotate = !generation || storage.get("todayRejectedGeneration") === generation;
      await SecureStore.setItemAsync(account, JSON.stringify({ origin, token }), options);
      if (rotate) storage.set(generationKey, randomUUID());
      storage.set(identityKey, marker);
    } else {
      // Withdraw the marker first so a widget refreshing mid-sign-out reads as signed out.
      storage.remove(identityKey);
      await clearRitualLiveActivity();
      await SecureStore.deleteItemAsync(account, options);
    }
  } catch {
    storage.remove(identityKey);
    if (token) await SecureStore.deleteItemAsync(account, options).catch(() => undefined);
  } finally {
    ExtensionStorage.reloadWidget();
  }
}
