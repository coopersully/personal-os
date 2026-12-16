import * as SecureStore from "expo-secure-store";

export const read = SecureStore.getItemAsync;
export const remove = SecureStore.deleteItemAsync;
export function write(key: string, value: string) {
  return SecureStore.setItemAsync(key, value, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
}
