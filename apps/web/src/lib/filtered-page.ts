/** The existing endpoints accept one value per key. Preserve server sort and cursors
 * when combining several values, and bound work for sparse matches. */
export async function filteredPage<P extends { items: unknown[]; nextCursor: string | null }>(
  cursor: string | null,
  read: (cursor: string | null) => Promise<P>,
  matches: ((item: P["items"][number]) => boolean) | null,
  signal: AbortSignal,
): Promise<P> {
  if (!matches) return read(cursor);
  let current = cursor;
  const seen = new Set<string | null>();
  for (;;) {
    signal.throwIfAborted();
    seen.add(current);
    const page = await read(current);
    const items = page.items.filter(matches);
    if (page.nextCursor && seen.has(page.nextCursor))
      throw new Error("This page could not advance. Refresh and try again.");
    if (items.length || !page.nextCursor || seen.size >= 4) return { ...page, items };
    current = page.nextCursor;
  }
}
export function repeatedValues(params: URLSearchParams, key: string) {
  const values = [...new Set(params.getAll(key).filter(Boolean))];
  return values.length > 1 ? values : null;
}
