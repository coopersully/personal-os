import { Platform } from "react-native";
export async function read(key: string) {
  if (Platform.OS === "web") return localStorage.getItem(key);
  const store = await import("expo-secure-store");
  return store.getItemAsync(key);
}
export async function write(key: string, value: string) {
  if (Platform.OS === "web") {
    localStorage.setItem(key, value);
    return;
  }
  const store = await import("expo-secure-store");
  return store.setItemAsync(key, value, {
    keychainAccessible: store.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
}
