import { ApiClientError } from "@personal-os/api-client";
import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  type PreferenceSession,
  registerSessionCleanup,
  sameSession,
} from "../workspace-settings/account-save-session";

export const memoryKey = ["memory"] as const;
const registered = new WeakSet<QueryClient>();

export function registerMemoryCleanup(client: QueryClient) {
  if (registered.has(client)) return;
  registered.add(client);
  registerSessionCleanup(client, () => client.removeQueries({ queryKey: memoryKey }));
}

type Outcome = {
  message: string;
  tone?: "success" | "info" | "error";
  description?: string;
  persistent?: boolean;
};
type RunOptions<T> = {
  pending: string;
  failure: string;
  request: (isCurrent: () => boolean) => Promise<T>;
  complete: (result: T, toastId: string) => Outcome | undefined;
  recover?: (error: unknown) => string | undefined;
};

export function memoryErrorStatus(error: unknown) {
  return error instanceof ApiClientError ? error.status : undefined;
}

// Keep private command inputs out of the mutation cache and Sonner messages.
// Every callback that can publish content, write a file or show a toast is fenced.
export function useMemoryActions({ owner, epoch }: PreferenceSession) {
  const client = useQueryClient();
  const mounted = useRef(false);
  const pending = useRef(false);
  const toastIds = useRef(new Set<string>());
  const [busy, setBusy] = useState(false);
  const isCurrent = useCallback(
    () => mounted.current && sameSession(client, { owner, epoch }),
    [client, owner, epoch],
  );
  useLayoutEffect(() => {
    mounted.current = true;
    const ids = toastIds.current;
    return () => {
      mounted.current = false;
      for (const id of ids) toast.dismiss(id);
      ids.clear();
    };
  }, []);

  function notifyError(message: string) {
    if (!isCurrent()) return;
    const id = crypto.randomUUID();
    toastIds.current.add(id);
    toast.error(message, { id, onAutoClose: () => toastIds.current.delete(id) });
  }

  const finishToast = useCallback(
    (id: string, outcome: Outcome) => {
      if (!isCurrent()) return;
      toastIds.current.add(id);
      const onClose = () => toastIds.current.delete(id);
      toast[outcome.tone ?? "success"](outcome.message, {
        id,
        onAutoClose: onClose,
        onDismiss: onClose,
        description: outcome.description,
        duration: outcome.persistent ? Number.POSITIVE_INFINITY : 4000,
      });
    },
    [isCurrent],
  );

  async function run<T>({ pending: loading, failure, request, complete, recover }: RunOptions<T>) {
    if (pending.current || !isCurrent()) return;
    pending.current = true;
    setBusy(true);
    const id = crypto.randomUUID();
    const onClose = () => toastIds.current.delete(id);
    toastIds.current.add(id);
    toast.loading(loading, { id, onDismiss: onClose });
    try {
      const result = await request(isCurrent);
      if (!isCurrent()) return;
      const outcome = complete(result, id);
      if (outcome) {
        finishToast(id, outcome);
      } else {
        toast.dismiss(id);
      }
    } catch (error) {
      if (!isCurrent()) return;
      const message = recover?.(error) ?? failure;
      finishToast(id, { message, tone: "error" });
    } finally {
      pending.current = false;
      if (isCurrent()) setBusy(false);
    }
  }

  return { busy, finishToast, isCurrent, notifyError, run };
}

export type MemoryActions = ReturnType<typeof useMemoryActions>;

/** Exact retries reuse the receipt key; changing content or revision creates a new command. */
export function useMemoryWriteKey() {
  const previous = useRef<{ payload: string; mutationKey: string } | null>(null);
  return function retryableInput<T extends { mutationKey: string }>(input: T): T {
    const { mutationKey, ...body } = input;
    const payload = JSON.stringify(body);
    if (previous.current?.payload !== payload) previous.current = { payload, mutationKey };
    return { ...input, mutationKey: previous.current.mutationKey };
  };
}
