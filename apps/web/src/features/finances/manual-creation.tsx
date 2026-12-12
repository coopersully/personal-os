import { ApiClientError } from "@personal-os/api-client";
import {
  type CreateFinanceAccountInput,
  type CreateFinanceTransactionInput,
  localDateAt,
  localDateToIso,
} from "@personal-os/domain";
import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "@/api";
import { useFeedbackMutation } from "@/lib/use-feedback-mutation";
import {
  type PreferenceSession,
  sameSession,
  usePreferenceSession,
} from "../workspace-settings/account-save-session";

type Draft =
  | { kind: "account"; input: Omit<CreateFinanceAccountInput, "idempotencyKey"> }
  | { kind: "transaction"; input: Omit<CreateFinanceTransactionInput, "date" | "idempotencyKey"> };

type Approval = { key: string; digest: string; action: "retry" | "separate"; savedId?: string };
type Outcome = { message: string; saved?: boolean; approval?: Approval; submitted?: boolean };

async function hash(value: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

// Only an opaque operation key and a digest survive a reload. Never persist form values.
function readAttempt(raw: string | null) {
  if (raw === null) return null;
  const attempt = JSON.parse(raw);
  if (
    typeof attempt?.key !== "string" ||
    !/^\d{13}-[a-f0-9-]{36}$/.test(attempt.key) ||
    typeof attempt.digest !== "string" ||
    !/^(?:[a-f0-9]{64}|ambiguous)$/.test(attempt.digest)
  )
    throw new Error("Invalid creation attempt");
  return { key: attempt.key as string, digest: attempt.digest as string };
}

export async function submitManualCreation(
  client: QueryClient,
  session: PreferenceSession,
  draft: Draft,
  approval?: Approval,
): Promise<Outcome> {
  const slot = `nohmi.finance.create.v1.${await hash(JSON.stringify([session.owner, draft.kind]))}`;
  const submit = () => submitUnderLock(slot, client, session, draft, approval);
  // Storage alone has no atomic compare-and-set across tabs. Never queue a
  // second submit behind a successful one that will clear the attempt.
  if (navigator.locks)
    return navigator.locks.request(slot, { ifAvailable: true }, (lock) =>
      lock
        ? submit()
        : Promise.resolve({ message: "Another save is in progress. Check again shortly." }),
    );
  return submit();
}

async function submitUnderLock(
  slot: string,
  client: QueryClient,
  session: PreferenceSession,
  draft: Draft,
  approval?: Approval,
): Promise<Outcome> {
  const current = () => sameSession(client, session);
  const changed = { message: "Your session changed. Reopen the form before saving." };
  if (!current()) return changed;
  const { kind, input } = draft;
  const hashDraft = (key: string) =>
    hash(key + ":" + JSON.stringify(input, Object.keys(input).sort()));
  const unavailable = {
    message:
      "Couldn’t check the previous save on this device. Check browser storage before trying again.",
  };
  let raw: string | null;
  let prior: ReturnType<typeof readAttempt>;
  try {
    raw = localStorage.getItem(slot);
    prior = readAttempt(raw);
  } catch {
    return unavailable;
  }
  // Another browser tab can change the authenticated owner before this tab's
  // cached session is refreshed. Never send their request with an older key.
  if (!current()) return changed;
  const me = await api.getMe();
  if (!current() || me.id !== session.owner) return changed;
  const checkAgain = {
    message: `Another ${kind} save is in progress. Check again before adding another.`,
  };
  const freshKey = `${Date.now()}-${crypto.randomUUID()}`;
  const digest = await hashDraft(prior?.key ?? freshKey);
  if (!current()) return changed;
  const completed = (key: string, id: string): Outcome => ({
    message: `An earlier ${kind} was saved. Check it before adding these details separately.`,
    approval: { key, digest, action: "separate", savedId: id },
  });
  let reuse = false;
  if (prior) {
    const receipt = await api.recoverFinanceCreation({ kind, idempotencyKey: prior.key });
    if (!current()) return changed;
    if (localStorage.getItem(slot) !== raw) return checkAgain;
    const confirmed = approval?.key === prior.key && approval.digest === digest;
    if (receipt.state === "pending") return checkAgain;
    if (receipt.state === "completed") {
      if (prior.digest === digest && !approval?.savedId) {
        localStorage.removeItem(slot);
        return { saved: true, message: `Your previous ${kind} was saved.` };
      }
      if (!confirmed || approval.action !== "separate" || approval.savedId !== receipt.id)
        return completed(prior.key, receipt.id);
    }
    if (receipt.state === "unknown") {
      if (prior.digest !== digest && (!confirmed || approval.action !== "retry"))
        return {
          message: `The earlier ${kind} is unconfirmed. Retry with your changes to finish just one save.`,
          approval: { key: prior.key, digest, action: "retry" },
        };
      reuse = true;
    }
  } else if (approval) return checkAgain;

  // The timestamp fixes the implicit transaction date across midnight and reloads.
  const key = reuse && prior ? prior.key : freshKey;
  // If two different drafts race under a single key, a receipt alone cannot tell
  // which draft won. Require inspection after any further lost response.
  const ambiguous = reuse && prior?.digest !== digest;
  const pending = JSON.stringify({
    key,
    digest: ambiguous ? "ambiguous" : prior && key !== prior.key ? await hashDraft(key) : digest,
  });
  if (!current()) return changed;
  try {
    if (localStorage.getItem(slot) !== raw) return checkAgain;
    localStorage.setItem(slot, pending);
  } catch {
    return unavailable;
  }
  const clear = () => {
    if (localStorage.getItem(slot) === pending) localStorage.removeItem(slot);
  };
  try {
    if (draft.kind === "account") {
      const account = await api.createFinanceAccount({ ...draft.input, idempotencyKey: key });
      if (!account?.id) throw new Error("Missing account confirmation");
    } else {
      const date = localDateToIso(
        localDateAt(new Date(Number(key.slice(0, 13))), me.planningTimezone),
      );
      const transaction = await api.createFinanceTransaction({
        ...draft.input,
        date,
        idempotencyKey: key,
      });
      if ("status" in transaction && transaction.status !== "applied") {
        if (!current()) return changed;
        clear();
        return {
          submitted: true,
          message:
            transaction.status === "pending_review"
              ? "Transaction submitted for review"
              : "More information is needed to add this transaction.",
        };
      }
      if (!("status" in transaction ? transaction.result : transaction)?.id)
        throw new Error("Missing transaction confirmation");
    }
  } catch (error) {
    if (!current()) return changed;
    if (error instanceof ApiClientError && error.status === 409) {
      const receipt = await api.recoverFinanceCreation({ kind, idempotencyKey: key });
      if (!current()) return changed;
      if (receipt.state === "completed") {
        if (localStorage.getItem(slot) === pending)
          localStorage.setItem(slot, JSON.stringify({ key, digest: "ambiguous" }));
        return completed(key, receipt.id);
      }
      if (receipt.state === "failed") clear();
    }
    throw error;
  }
  if (!current()) return changed;
  clear();
  return { saved: true, message: kind === "account" ? "Account added" : "Transaction added" };
}

export function useManualCreation(draft: Draft, onSaved: () => void, refresh: () => Promise<void>) {
  const client = useQueryClient();
  const session = usePreferenceSession(client);
  const { kind } = draft;
  const [approval, setApproval] = useState<Approval>();
  const mutationKey = ["finance-manual-create", session.owner, kind];
  const mutation = useFeedbackMutation({
    mutationKey,
    feedback: {
      action: `create this ${kind}`,
      form: true,
      safeToRetry: false,
      pending: `Adding ${kind}…`,
    },
    mutationFn: () => submitManualCreation(client, session, draft, approval),
    resultFeedback: (result) => ({ resolved: !!result.saved, message: result.message }),
    onSuccess: async (result) => {
      if (!sameSession(client, session)) return;
      setApproval(result.approval);
      if (result.saved || result.submitted) onSaved();
      if (result.saved || result.submitted || result.approval?.savedId) await refresh();
    },
  });
  const savedId = approval?.savedId;
  return {
    feedback: mutation.feedback,
    isPending: mutation.isPending,
    submit: () => {
      if (!client.isMutating({ mutationKey })) mutation.mutate();
    },
    label:
      approval?.action === "retry"
        ? "Retry with changes"
        : savedId
          ? `Add separate ${kind}`
          : `Add ${kind}`,
    previous: savedId ? (
      <Link
        className="text-sm underline"
        target="_blank"
        rel="noopener noreferrer"
        to={`/finances/${kind}s?${kind}Id=${encodeURIComponent(savedId)}`}
      >
        Check saved {kind}
      </Link>
    ) : null,
  };
}
