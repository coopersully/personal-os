/** Order a presentation list by its visible name without changing the source records. */
export function byDisplayName<T>(
  records: readonly T[] | undefined,
  name: (record: T) => string,
): T[] {
  const identity = (row: T) =>
    typeof row === "string"
      ? row
      : row && typeof row === "object" && "id" in row
        ? String(row.id)
        : "";
  const order = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });
  return [...(records ?? [])].sort(
    (a, b) => order.compare(name(a), name(b)) || identity(a).localeCompare(identity(b)),
  );
}
