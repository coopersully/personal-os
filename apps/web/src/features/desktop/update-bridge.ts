import { invoke } from "@tauri-apps/api/core";
export type UpdateStatus = {
  installedVersion: string;
  availableVersion: string | null;
  phase: "unavailable" | "checking" | "downloading" | "current" | "ready" | "installing" | "error";
  downloadedBytes: number;
  totalBytes: number | null;
  checkedAt: string | null;
  error: string | null;
  startupBlocking: boolean;
};
export const getUpdateStatus = () => invoke<UpdateStatus>("desktop_update_status");
export const checkForUpdate = () => invoke<void>("desktop_update_check");
export const openWithoutUpdate = () => invoke<void>("desktop_update_open");
export function readyVersion(status: UpdateStatus | undefined) {
  const version = status?.availableVersion;
  return status?.phase === "ready" && typeof version === "string" && version.trim()
    ? version
    : null;
}

// The native installer can also reject a change between this read and its locked install.
export const staleUpdate = "stale_update";
export async function restartForUpdate(expectedVersion: string) {
  const latest = await getUpdateStatus().catch(() => undefined);
  if (readyVersion(latest) !== expectedVersion) throw staleUpdate;
  return invoke<void>("desktop_update_restart", { expectedVersion });
}
