// The browser has no native keychain. Only opaque request IDs go here.
export async function read(key: string) {
  return localStorage.getItem(key);
}
export async function write(key: string, value: string) {
  localStorage.setItem(key, value);
}
export async function remove(key: string) {
  localStorage.removeItem(key);
}
