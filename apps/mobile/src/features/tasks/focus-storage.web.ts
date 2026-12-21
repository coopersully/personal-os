// One focus snapshot per signed-in account. A browser restart must restore the running session.
export async function getItemAsync(key: string) {
  return localStorage.getItem(key);
}
export async function setItemAsync(key: string, value: string) {
  localStorage.setItem(key, value);
}
export async function deleteItemAsync(key: string) {
  localStorage.removeItem(key);
}
