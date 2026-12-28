import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { shareSessionWithWidgets } from "../widgets/mail-widget-session";
import { originStorageScope } from "./origin";
import type { SessionStorage } from "./session";

export function sessionStorage(origin: string): SessionStorage {
  const key = `personal-os.session.v1.${originStorageScope(origin)}`;
  // The web preview intentionally keeps its token in memory, never localStorage.
  let memory: string | null = null;
  return {
    read: async () => {
      if (Platform.OS === "web") return memory;
      const token = await SecureStore.getItemAsync(key);
      // Sessions saved before widgets existed reach them on the next launch; with no token for
      // this origin, a session another origin left with the widgets is withdrawn. Handoffs run in
      // order, so a later sign-out still wins.
      await shareSessionWithWidgets(origin, token);
      return token;
    },
    write: async (token) => {
      if (Platform.OS === "web") {
        memory = token;
        return;
      }
      if (token) {
        await SecureStore.setItemAsync(key, token, {
          keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
        });
        await shareSessionWithWidgets(origin, token);
        return;
      }
      // Widgets lose access at sign-out even when deleting the app's own token fails; that
      // failure is still reported.
      try {
        await SecureStore.deleteItemAsync(key);
      } finally {
        await shareSessionWithWidgets(origin, null);
      }
    },
  };
}
