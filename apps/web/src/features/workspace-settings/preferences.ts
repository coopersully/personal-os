import {
  type WorkspaceSettingsChangedDetail,
  workspaceSettingsChangedEvent,
} from "@personal-os/client-features/query";
import {
  resolveWorkspaceSettings,
  type Workspace,
  type WorkspacePreferences,
  type WorkspaceSettings,
} from "@personal-os/domain";
import {
  type MutateOptions,
  type QueryClient,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useId, useSyncExternalStore } from "react";
import { api } from "@/api";
import { classifyMutationError } from "@/lib/feedback";
import { useFeedbackMutation } from "@/lib/use-feedback-mutation";
import { useWorkspaceAccess } from "@/navigation/access";
import {
  type PreferenceSession,
  preferenceSession,
  registerSessionCleanup,
  sameSession,
  usePreferenceSession,
} from "./account-save-session";

export const workspaceSettingsKey = (workspace: Workspace) =>
  ["workspace-settings", workspace] as const;
/** Expo screens in this window keep their own copy of the settings; tell them to re-read it. */
function announceWorkspaceSettingsChanged(workspace: Workspace) {
  if (typeof window === "undefined") return;
  const detail: WorkspaceSettingsChangedDetail = { workspace };
  window.dispatchEvent(new CustomEvent(workspaceSettingsChangedEvent, { detail }));
}
export function useWorkspacePreferences<W extends Workspace>(workspace: W) {
  const cache = useQueryClient();
  const session = usePreferenceSession(cache);
  const available = useWorkspaceAccess().includes(workspace);
  return useQuery({
    queryKey: workspaceSettingsKey(workspace),
    enabled: !!session.owner,
    queryFn: async () => {
      const started = { ...preferenceSession(cache) };
      if (!started.owner) throw new Error("Load your account before reading preferences.");
      // Finances also reads the week start from Calendar; without Calendar it keeps the default.
      if (!available) return resolveWorkspaceSettings(workspace, undefined);
      const settings = await api.getWorkspaceSettings(workspace);
      if (!sameSession(cache, started))
        throw new Error("Your account session changed. Reload preferences.");
      return settings;
    },
    staleTime: 60_000,
  });
}
export type WorkspacePreferenceChange<W extends Workspace> =
  | Partial<WorkspacePreferences<W>>
  | ((current: WorkspacePreferences<W>) => Partial<WorkspacePreferences<W>>);
type SaveAttempt<W extends Workspace> = {
  toastId?: string | undefined;
  change: WorkspacePreferenceChange<W>;
  observed: WorkspaceSettings<W> | undefined;
  attempted?: Partial<WorkspacePreferences<W>>;
  sequence: number;
  session: PreferenceSession;
  queue: SaveQueue;
  revisionMode?: "reviewed";
};
type SaveQueue = {
  pending: number;
  listeners: Set<() => void>;
  sequence: number;
  refreshSequence: number;
  successfulFields: Map<string, number>;
  advances: Map<number, WorkspaceSettings<Workspace>>;
};
type PreferenceRecovery<W extends Workspace> = {
  toastId?: string | undefined;
  attempted: Partial<WorkspacePreferences<W>>;
  fieldSequences: Record<string, number>;
  fieldOutcomes: Record<string, "conflict" | "uncertain" | "rejected">;
  outcome: "conflict" | "uncertain" | "rejected";
  reviewed?: WorkspaceSettings<W>;
};
function recoveryOutcome(outcomes: Record<string, "conflict" | "uncertain" | "rejected">) {
  const values = Object.values(outcomes);
  return values.includes("uncertain")
    ? "uncertain"
    : values.every((value) => value === "conflict")
      ? "conflict"
      : "rejected";
}
const recoveryPrefix = "workspace-settings-recovery";
function changePending(queue: SaveQueue, change: number) {
  queue.pending += change;
  for (const changed of queue.listeners) changed();
}
const queues = new WeakMap<QueryClient, Map<string, SaveQueue>>();

export function useSaveWorkspacePreferences<W extends Workspace>(workspace: W) {
  const cache = useQueryClient();
  // Bind the intent to what this render observed, not a later server read.
  const query = useWorkspacePreferences(workspace);
  const observed = query.data;
  const session = usePreferenceSession(cache);
  const owner = session.owner;
  const unidentifiedHook = useId();
  const identity = owner ?? `unidentified:${unidentifiedHook}`;
  const recoveryKey = [recoveryPrefix, identity, session.epoch, workspace] as const;
  const recoveryQuery = useQuery<PreferenceRecovery<W> | null>({
    queryKey: recoveryKey,
    queryFn: async () => null,
    initialData: null,
    enabled: false,
    gcTime: Number.POSITIVE_INFINITY,
  });
  const recovery = sameSession(cache, session) ? (recoveryQuery.data ?? undefined) : undefined;
  const currentOwner = () => sameSession(cache, session);
  const setRecovery = (
    update: (previous: PreferenceRecovery<W> | undefined) => PreferenceRecovery<W> | undefined,
  ) => {
    if (!currentOwner()) return;
    cache.setQueryData<PreferenceRecovery<W> | null>(
      recoveryKey,
      (previous) => update(previous ?? undefined) ?? null,
    );
  };
  const queueKey = `${identity}:${session.epoch}:${workspace}`;
  let workspaceQueues = queues.get(cache);
  if (!workspaceQueues) {
    workspaceQueues = new Map();
    queues.set(cache, workspaceQueues);
    registerSessionCleanup(cache, () => queues.get(cache)?.clear());
  }
  let queue = workspaceQueues.get(queueKey);
  if (!queue) {
    queue = {
      pending: 0,
      listeners: new Set(),
      sequence: 0,
      refreshSequence: 0,
      successfulFields: new Map(),
      advances: new Map(),
    };
    workspaceQueues.set(queueKey, queue);
  }
  const saves = queue;
  const sharedPending = useSyncExternalStore(
    (changed) => {
      saves.listeners.add(changed);
      return () => {
        saves.listeners.delete(changed);
      };
    },
    () => saves.pending,
    () => saves.pending,
  );
  const mutation = useFeedbackMutation({
    scope: { id: `workspace-settings:${identity}:${session.epoch}:${workspace}` },
    feedback: {
      action: "save workspace preferences",
      safeToRetry: false,
      errorPosition: "top-center",
    },
    onFeedback: (feedback, attempt) => {
      attempt.toastId = feedback.toastId;
    },
    mutationFn: async (attempt: SaveAttempt<W>) => {
      const { change, observed, queue: saves } = attempt;
      if (!sameSession(cache, attempt.session))
        throw new Error("Load your account before saving preferences.");
      if (!observed) throw new Error("Load workspace preferences before saving.");
      let current = observed;
      // Only our successful queued writes can advance this observed revision.
      // An unseen remote write must reach the API with a stale revision and conflict.
      // Explicit recovery replays the reviewed revision exactly, even if an own queued
      // write succeeds after review. Ordinary queued intent keeps its advancement.
      if (attempt.revisionMode !== "reviewed") {
        let next = saves.advances.get(current.revision);
        while (next) {
          current = next as WorkspaceSettings<W>;
          next = saves.advances.get(current.revision);
        }
      }
      const preferences =
        typeof change === "function"
          ? change(current.preferences as WorkspacePreferences<W>)
          : change;
      attempt.attempted = preferences;
      const data = await api.updateWorkspaceSettings(workspace, {
        expectedRevision: current.revision,
        preferences,
      });
      if (sameSession(cache, attempt.session)) saves.advances.set(current.revision, data);
      return data;
    },
    onSuccess: async (data: WorkspaceSettings<W>, attempt: SaveAttempt<W>) => {
      if (!sameSession(cache, attempt.session)) return;
      const saves = attempt.queue;
      for (const key of Object.keys(attempt.attempted ?? {}))
        saves.successfulFields.set(key, attempt.sequence);
      setRecovery((previous) => {
        if (!previous) return previous;
        const attempted = { ...previous.attempted };
        const fieldSequences = { ...previous.fieldSequences };
        const fieldOutcomes = { ...previous.fieldOutcomes };
        for (const key of Object.keys(attempt.attempted ?? {})) {
          if (attempt.sequence < (fieldSequences[key] ?? 0)) continue;
          if (
            JSON.stringify((attempted as Record<string, unknown>)[key]) !==
            JSON.stringify((data.preferences as Record<string, unknown>)[key])
          )
            continue;
          delete (attempted as Record<string, unknown>)[key];
          delete fieldSequences[key];
          delete fieldOutcomes[key];
        }
        const { reviewed: _reviewed, ...unreviewed } = previous;
        return Object.keys(attempted).length
          ? {
              ...unreviewed,
              attempted,
              fieldSequences,
              fieldOutcomes,
              outcome: recoveryOutcome(fieldOutcomes),
            }
          : undefined;
      });
      if (!sameSession(cache, attempt.session)) return;
      await cache.cancelQueries({ queryKey: workspaceSettingsKey(workspace) });
      if (!sameSession(cache, attempt.session)) return;
      cache.setQueryData<WorkspaceSettings<W>>(workspaceSettingsKey(workspace), data);
      announceWorkspaceSettingsChanged(workspace);
      if (workspace === "finances")
        void cache.invalidateQueries({ queryKey: ["finance-configuration"] });
    },
    onError: (error, attempt) => {
      if (!sameSession(cache, attempt.session)) return;
      const saves = attempt.queue;
      if (attempt.attempted)
        setRecovery((previous) => {
          const attempted = { ...previous?.attempted } as Partial<WorkspacePreferences<W>>;
          const fieldSequences = { ...previous?.fieldSequences };
          const fieldOutcomes = { ...previous?.fieldOutcomes };
          const kind = classifyMutationError(error, {
            action: "save workspace preferences",
            safeToRetry: false,
          }).kind;
          const outcome =
            kind === "conflict" ? "conflict" : kind === "uncertain" ? "uncertain" : "rejected";
          for (const [key, value] of Object.entries(attempt.attempted ?? {})) {
            if (
              (saves.successfulFields.get(key) ?? 0) >= attempt.sequence ||
              (fieldSequences[key] ?? 0) > attempt.sequence
            )
              continue;
            (attempted as Record<string, unknown>)[key] = value;
            fieldSequences[key] = attempt.sequence;
            fieldOutcomes[key] = fieldOutcomes[key] === "uncertain" ? "uncertain" : outcome;
          }
          return Object.keys(attempted).length
            ? {
                toastId: attempt.toastId,
                attempted,
                fieldSequences,
                fieldOutcomes,
                outcome: recoveryOutcome(fieldOutcomes),
              }
            : undefined;
        });
      if (!currentOwner()) return;
      void cache.invalidateQueries({ queryKey: workspaceSettingsKey(workspace) });
      announceWorkspaceSettingsChanged(workspace);
    },
    onSettled: (_data, _error, attempt) => {
      changePending(attempt.queue, -1);
      if (attempt.queue.pending === 0) attempt.queue.advances.clear();
    },
  });
  type Caller = MutateOptions<WorkspaceSettings<W>, Error, WorkspacePreferenceChange<W>, unknown>;
  function callbacks(
    caller?: Caller,
  ): MutateOptions<WorkspaceSettings<W>, Error, SaveAttempt<W>, unknown> | undefined {
    if (!caller) return undefined;
    return {
      onSuccess: (data, attempt, result, context) =>
        sameSession(cache, attempt.session)
          ? caller.onSuccess?.(data, attempt.change, result, context)
          : undefined,
      onError: (error, attempt, result, context) =>
        sameSession(cache, attempt.session)
          ? caller.onError?.(error, attempt.change, result, context)
          : undefined,
      onSettled: (data, error, attempt, result, context) =>
        sameSession(cache, attempt.session)
          ? caller.onSettled?.(data, error, attempt.change, result, context)
          : undefined,
    };
  }
  return {
    ...mutation,
    variables: mutation.variables?.change,
    feedback:
      mutation.variables && sameSession(cache, mutation.variables.session)
        ? mutation.feedback
        : null,
    recovery,
    isWorkspacePending: sharedPending > 0,
    refreshRecovery: async () => {
      if (!currentOwner()) return;
      const sequence = ++saves.refreshSequence;
      setRecovery((current) => {
        if (!current) return current;
        const { reviewed: _reviewed, ...unreviewed } = current;
        return unreviewed;
      });
      const latest = await query.refetch();
      const reviewed = latest.data;
      if (sequence === saves.refreshSequence && currentOwner() && !latest.isError && reviewed)
        setRecovery((current) => (current ? { ...current, reviewed } : current));
    },
    acceptLatest: () => {
      setRecovery(() => undefined);
      mutation.reset();
    },
    reapplyReviewed: () => {
      if (!recovery?.reviewed) return;
      changePending(saves, 1);
      mutation.mutate({
        change: recovery.attempted,
        observed: recovery.reviewed,
        revisionMode: "reviewed",
        sequence: ++saves.sequence,
        session,
        queue: saves,
      });
    },
    mutate: (change: WorkspacePreferenceChange<W>, caller?: Caller) => {
      changePending(saves, 1);
      mutation.mutate(
        { change, observed, sequence: ++saves.sequence, session, queue: saves },
        callbacks(caller),
      );
    },
    mutateAsync: (change: WorkspacePreferenceChange<W>, caller?: Caller) => {
      changePending(saves, 1);
      return mutation.mutateAsync(
        { change, observed, sequence: ++saves.sequence, session, queue: saves },
        callbacks(caller),
      );
    },
  };
}
