/** Order a presentation list by its visible name without changing the source records. */
export function byDisplayName<T>(
  records: readonly T[] | undefined,
  name: (record: T) => string,
): T[] {
  return [...(records ?? [])].sort((a, b) =>
    name(a).localeCompare(name(b), undefined, { sensitivity: "base" }),
  );
}
