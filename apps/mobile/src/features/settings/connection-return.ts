const returnKeys = ["connection_attempt", "connection_result"];

/** The connector callback's result on its return address (D-12), or null when there is none. */
export function connectionReturn(
  search: string,
): { kind: "attempt"; id: string } | { kind: "restart" } | null {
  const params = new URLSearchParams(search);
  const id = params.get("connection_attempt");
  if (id) return { kind: "attempt", id };
  return params.get("connection_result") === "restart_required" ? { kind: "restart" } : null;
}

/**
 * The query without the callback's parameters or setup's replay flag (already kept in the tab's
 * replay cursor), so a reload never repeats either.
 */
export function withoutConnectionReturn(search: string): string {
  const params = new URLSearchParams(search);
  for (const key of [...returnKeys, "replay"]) params.delete(key);
  return params.size ? `?${params}` : "";
}
