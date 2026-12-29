/** setParams merges keys. Include cleared ones explicitly, preserving unrelated route state.
 * Use only with a canonical href where each owned key has at most one value. */
export function queryParams(
  href: string,
  keys: Iterable<string>,
): Record<string, string | undefined> {
  const params = new URL(href, "https://nohmi.invalid").searchParams;
  return Object.fromEntries(Array.from(keys, (key) => [key, params.get(key) ?? undefined]));
}
