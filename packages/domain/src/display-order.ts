const order = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });

/** Order a presentation list by its visible name without changing the source records. */
export function byDisplayName<T>(
  records: readonly T[] | undefined,
  name: (record: T) => string,
  identity: (record: T) => string = recordId,
): T[] {
  return [...(records ?? [])].sort(
    (a, b) => order.compare(name(a), name(b)) || identity(a).localeCompare(identity(b)),
  );
}

function recordId(row: unknown) {
  if (typeof row === "string") return row;
  if (row && typeof row === "object" && "id" in row) return String(row.id);
  return "";
}
