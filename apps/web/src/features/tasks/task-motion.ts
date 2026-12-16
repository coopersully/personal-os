import type { QueryClient } from "@tanstack/react-query";
import type { WorkspaceAction } from "./workspace-actions";

// Refetch and mutation notifications can render in either order. Keep a short
// receipt for each successful write so an exiting row needn't guess from pending.
type Receipt = { action: WorkspaceAction; time: number };
const receipts = new WeakMap<QueryClient, Map<string, Receipt>>();
const lifetime = 5000;

export function recordTaskMotion(client: QueryClient, key: string, action: WorkspaceAction) {
  const entries = receipts.get(client) ?? new Map<string, Receipt>();
  const time = performance.now();
  for (const [id, entry] of entries) {
    if (time - entry.time > lifetime) entries.delete(id);
  }
  entries.set(key, { action, time });
  receipts.set(client, entries);
}

export function taskMotion(client: QueryClient | undefined, key: string) {
  const entry = client && receipts.get(client)?.get(key);
  return entry && performance.now() - entry.time < lifetime ? entry.action : undefined;
}
