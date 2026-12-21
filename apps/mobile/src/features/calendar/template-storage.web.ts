/** Only owner-bound safe preferences: opaque destination ID, duration and numeric offsets. */
export async function read(key: string) {
  return localStorage.getItem(key);
}
export async function write(key: string, value: string) {
  localStorage.setItem(key, value);
}
