import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { shareSessionWithWidgets } from "../widgets/mail-widget-session";
import type { SessionStorage } from "./session";

export function sessionStorage(origin: string): SessionStorage {
  const key = `personal-os.session.v1.${encodeURIComponent(origin).replace(/%/g, "_")}`;
  // The web preview intentionally keeps its token in memory, never localStorage.
  let memory: string | null = null;
  return {
    read: async () => {
      if (Platform.OS === "web") return memory;
      const token = await SecureStore.getItemAsync(key);
      // Sessions saved before widgets existed reach them on the next launch.
      if (token) void shareSessionWithWidgets(origin, token);
      return token;
    },
    write: async (token) => {
      if (Platform.OS === "web") {
        memory = token;
        return;
      }
      if (token)
        await SecureStore.setItemAsync(key, token, {
          keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
        });
      else await SecureStore.deleteItemAsync(key);
      await shareSessionWithWidgets(origin, token);
    },
  };
}
