import { ExtensionStorage } from "@bacons/apple-targets";
import Constants from "expo-constants";
import { CryptoDigestAlgorithm, digestStringAsync } from "expo-crypto";
import * as SecureStore from "expo-secure-store";

// The session handoff to the iPhone widgets and Siri. The Swift reader is
// targets/widgets/_shared/MailWidgetSession.swift; keep these names in step with it.
const service = "app.personal-os.widget-session";
const account = "current";
const identityKey = "mailGlanceIdentity";

function groups() {
  const ios = Constants.expoConfig?.ios;
  if (!ios?.bundleIdentifier || !ios.appleTeamId) return null;
  return {
    appGroup: `group.${ios.bundleIdentifier}`,
    keychainGroup: `${ios.appleTeamId}.${ios.bundleIdentifier}`,
  };
}

/**
 * Shares the signed-in session with widgets, or withdraws it at sign-out. The token stays in the
 * Keychain, readable only while the iPhone is unlocked; the App Group holds only an identity
 * marker so a locked widget can show that person's last glance. Failure never affects the app's
 * own session: widgets then ask the person to open nohmi.
 */
export async function shareSessionWithWidgets(origin: string, token: string | null) {
  const ids = groups();
  if (!ids) return;
  const storage = new ExtensionStorage(ids.appGroup);
  const options = {
    keychainService: service,
    accessGroup: ids.keychainGroup,
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  };
  try {
    if (token) {
      const digest = await digestStringAsync(CryptoDigestAlgorithm.SHA256, token);
      await SecureStore.setItemAsync(account, JSON.stringify({ origin, token }), options);
      storage.set(identityKey, `${origin}|${digest}`);
    } else {
      // Withdraw the marker first so a widget refreshing mid-sign-out reads as signed out.
      storage.remove(identityKey);
      await SecureStore.deleteItemAsync(account, options);
    }
  } catch {
    // Without the provisioned groups the widgets show "Open nohmi to sign in".
  } finally {
    ExtensionStorage.reloadWidget();
  }
}
