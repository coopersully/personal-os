import { useQuery } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { useState } from "react";
import { QueryFeedback } from "../../components/async-state.js";
import { Alert, AlertDescription, AlertTitle } from "../../components/ui/alert.js";
import { Button } from "../../components/ui/button.js";
import { classifyMutationError } from "../../lib/feedback.js";
import { useSettingsError } from "../../lib/settings-feedback.js";
export function RitualLocal({ recoveryOnly = false }: { recoveryOnly?: boolean } = {}) {
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState("");
  const local = useQuery({
    queryKey: ["ritual-local"],
    queryFn: () =>
      invoke<{
        storageWarning?: boolean;
        alternateStorage?: {
          queue: unknown[];
          localHistory: unknown[];
          storageWarning: boolean;
        } | null;
        queue: unknown[];
        enabled: boolean;
        localHistory: unknown[];
        deliveryHealth?: { stage: string; failedAt: string; nextRetryAt: string } | null;
      }>("ritual_local", {
        discard: false,
      }),
    refetchInterval: 10000,
  });
  const alternate = local.data?.alternateStorage;
  const storageConflict = alternate != null;
  useSettingsError(error, error);
  useSettingsError(storageConflict, "Two saved routine records need review.");
  useSettingsError(
    !storageConflict && local.data?.storageWarning,
    "Routine storage needs attention. Export pending changes before resetting local data.",
  );
  useSettingsError(
    !storageConflict && local.data?.deliveryHealth,
    "Routine changes have not synced. Check your connection; nohmi will retry.",
  );
  async function discard() {
    setError("");
    try {
      await invoke("ritual_local", { discard: true });
      setConfirm(false);
      await local.refetch();
    } catch (e) {
      setError(
        classifyMutationError(e, {
          action: "update automatic rituals",
          form: true,
          safeToRetry: false,
        }).message,
      );
    }
  }
  function exportPending() {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(local.data, null, 2)], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "nohmi-pending-ritual-changes.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const health = local.isError || storageConflict ? null : local.data?.deliveryHealth;
  const stageMessages: Record<string, string> = {
    identity: "Unable to confirm the account for this Mac",
    store_read: "Unable to read saved ritual changes on this Mac",
    sync: "Unable to sync rituals with your account",
    store_write: "Unable to save ritual changes on this Mac",
    presentation: "Unable to show the ritual on this Mac",
  };
  const retryAt = health ? new Date(health.nextRetryAt) : null;
  const pendingCount = (local.data?.queue?.length ?? 0) + (alternate?.queue.length ?? 0);
  const hasPending = Boolean(
    pendingCount || local.data?.localHistory?.length || alternate?.localHistory?.length,
  );
  const storageWarning = local.data?.storageWarning === true || alternate?.storageWarning === true;
  if (recoveryOnly && !hasPending && !storageConflict && !storageWarning) return null;
  return (
    <div className="flex flex-col gap-2">
      {storageWarning ? (
        <Alert variant="warning">
          <AlertTitle>Saved ritual data needs recovery</AlertTitle>
          <AlertDescription>
            This Mac could not read its saved ritual data. The encrypted original was preserved
            separately. Discarding local data permanently removes that recovery copy.
          </AlertDescription>
        </Alert>
      ) : null}
      {storageConflict ? (
        <p>
          Two local routine records were preserved.
          {storageWarning
            ? " The export includes only readable changes. Encrypted recovery copies stay on this Mac until discard."
            : " Export any pending changes you want to keep before discarding the records."}
        </p>
      ) : null}
      {recoveryOnly && hasPending && !storageConflict ? (
        <p>
          Unsynced ritual changes remain on this Mac from your previous session. Sign back into the
          same account to sync them, or export and discard them before switching accounts.
        </p>
      ) : !recoveryOnly ? (
        <p className="text-muted-foreground">
          Automatic rituals on this Mac:{" "}
          {local.isError
            ? "unavailable"
            : local.isPending
              ? "loading"
              : local.data?.enabled
                ? "on"
                : "off"}
        </p>
      ) : null}
      {!recoveryOnly ? (
        <QueryFeedback query={local} title="Couldn’t load local routine status." toastOnly />
      ) : null}
      {!recoveryOnly && health ? (
        <Alert variant="warning">
          <AlertTitle>
            {stageMessages[health.stage] ?? "Ritual delivery needs attention"}
          </AlertTitle>
          <AlertDescription>
            Retrying automatically
            {retryAt && Number.isFinite(retryAt.getTime())
              ? ` at ${retryAt.toLocaleTimeString()}`
              : " shortly"}
          </AlertDescription>
        </Alert>
      ) : null}
      {hasPending || storageConflict || storageWarning ? (
        <>
          <p role="status">{pendingCount} ritual changes are waiting to sync or need review.</p>
          <div className="flex gap-2">
            {hasPending ? (
              <Button variant="outline" onClick={exportPending}>
                Export pending changes
              </Button>
            ) : null}
            <Button variant="ghost" onClick={() => setConfirm(true)}>
              Discard pending changes
            </Button>
          </div>
          {!recoveryOnly && hasPending ? (
            <details>
              <summary>Inspect pending changes</summary>
              <pre className="max-h-64 overflow-auto whitespace-pre-wrap text-xs">
                {JSON.stringify(local.data, null, 2)}
              </pre>
            </details>
          ) : null}
        </>
      ) : null}
      {confirm ? (
        <div role="alert">
          <p>
            {storageConflict
              ? "Permanently discard both saved routine records on this Mac?"
              : storageWarning
                ? "Permanently discard the unreadable recovery copy and any unsynced changes on this Mac?"
                : "Discard the unsynced changes on this Mac? Export them first if you want to keep a copy."}
          </p>
          <Button variant="destructive" onClick={() => void discard()}>
            Discard changes
          </Button>
          <Button variant="ghost" onClick={() => setConfirm(false)}>
            Keep changes
          </Button>
        </div>
      ) : null}
    </div>
  );
}
