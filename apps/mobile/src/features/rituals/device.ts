import { randomUUID } from "expo-crypto";
import * as SecureStore from "expo-secure-store";

let devicePromise: Promise<string> | undefined;

/** This installation's stable ritual device id, shared by ritual settings and the Today card. */
export function ritualDeviceId() {
  if (!devicePromise)
    devicePromise = (async () => {
      const stored = await SecureStore.getItemAsync("ritual-settings-device");
      if (stored) return stored;
      const id = randomUUID();
      await SecureStore.setItemAsync("ritual-settings-device", id);
      return id;
    })().catch((error) => {
      devicePromise = undefined;
      throw error;
    });
  return devicePromise;
}
