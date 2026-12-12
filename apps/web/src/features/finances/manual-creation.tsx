import { ApiClientError } from "@personal-os/api-client";
import {
  type CreateFinanceAccountInput,
  type CreateFinanceTransactionInput,
  localDateAt,
  localDateToIso,
} from "@personal-os/domain";
import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "@/api";
import { Field, FieldLabel } from "@/components/ui/field";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { useFeedbackMutation } from "@/lib/use-feedback-mutation";
import {
  type PreferenceSession,
  sameSession,
  usePreferenceSession,
} from "../workspace-settings/account-save-session";

type RequestFields = "idempotencyKey" | "expectedOwnerId";
type Draft =
  | { kind: "account"; input: Omit<CreateFinanceAccountInput, RequestFields> }
  | { kind: "transaction"; input: Omit<CreateFinanceTransactionInput, "date" | RequestFields> };

const DAY_MS = 86_400_000;
type Attempt = { key: string; digest: string; retryDay?: number };
type Approval = Attempt & {
  action: "retry" | "separate" | "replace";
  savedId?: string;
  dates?: { original: string; previous?: string; today: string; selected: string };
};
type Outcome = { message: string; saved?: boolean; approval?: Approval; submitted?: boolean };
type MountedAttempt = { current: Attempt | null };

async function hash(value: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function serialize(draft: Draft) {
  return JSON.stringify(draft.input, Object.keys(draft.input).sort());
}

// No merchant, amount, account or owner goes into storage. Only a changed
// transaction date needs a day number separate from the original operation key.
function readAttempt(raw: string | null, kind: Draft["kind"]): Attempt | null {
  if (raw === null) return null;
  const attempt = JSON.parse(raw);
  if (
    typeof attempt?.key !== "string" ||
    !/^d?\d{13}-[a-f0-9-]{36}$/.test(attempt.key) ||
    typeof attempt.digest !== "string" ||
    !/^(?:[a-f0-9]{64}|ambiguous)$/.test(attempt.digest)
  )
    throw new Error("Invalid creation attempt");
  const { key, digest, retryDay } = attempt;
  if (retryDay === undefined) return { key, digest };
  if (
    kind !== "transaction" ||
    digest !== "ambiguous" ||
    !Number.isInteger(retryDay) ||
    retryDay < Date.parse("0000-01-01") / DAY_MS ||
    retryDay > Date.parse("9999-12-31") / DAY_MS
  )
    throw new Error("Invalid retry date");
  return { key, digest, retryDay };
}

// A transaction's implicit date is the owner's local calendar day, even if
// they change planning timezones before retrying. Older keys carry an instant.
function originalDay(key: string, timezone: string) {
  return key.startsWith("d")
    ? new Date(Number(key.slice(1, 14))).toISOString().slice(0, 10)
    : localDateToIso(localDateAt(new Date(Number(key.slice(0, 13))), timezone));
}

export async function submitManualCreation(
  client: QueryClient,
  session: PreferenceSession,
  draft: Draft,
  approval?: Approval,
  mounted: MountedAttempt = { current: null },
): Promise<Outcome> {
  const slot = `nohmi.finance.create.v1.${await hash(JSON.stringify([session.owner, draft.kind]))}`;
  const submit = () => submitUnderLock(slot, client, session, draft, approval, mounted);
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
  approval: Approval | undefined,
  mounted: MountedAttempt,
): Promise<Outcome> {
  const current = () => sameSession(client, session);
  const changed = { message: "Your session changed. Reopen the form before saving." };
  if (!current()) return changed;
  const { kind } = draft;
  const hashDraft = (key: string) => hash(`${key}:${serialize(draft)}`);
  const unavailable = {
    message:
      "Couldn’t check the previous save on this device. Check browser storage before trying again.",
  };
  let raw: string | null;
  let stored: Attempt | null;
  try {
    raw = localStorage.getItem(slot);
    stored = readAttempt(raw, kind);
  } catch {
    return unavailable;
  }
  // Another tab may already have recovered our save and cleared or replaced
  // the shared marker. Always check the exact request this form last sent.
  const prior = mounted.current ?? stored;
  const otherAttempt = stored && prior && stored.key !== prior.key;
  mounted.current = prior;
  const me = await api.getMe();
  if (!current() || me.id !== session.owner) return changed;
  const recover = (idempotencyKey: string) =>
    api.recoverFinanceCreation({ kind, idempotencyKey, expectedOwnerId: me.id });
  const checkAgain = {
    message: `Another ${kind} save is in progress. Check again before adding another.`,
  };
  const now = Date.now();
  const today =
    kind === "transaction" ? localDateToIso(localDateAt(new Date(now), me.planningTimezone)) : "";
  let date = today;
  let reuse = false;
  let ambiguous = false;
  let retryDay: number | undefined;
  const inspect = (attempt: Attempt, id?: string): Outcome =>
    id
      ? {
          message: `An earlier ${kind} was saved. Check it before adding these details separately.`,
          approval: { ...attempt, action: "separate", savedId: id },
        }
      : {
          message: `The earlier ${kind} was removed. Confirm before adding a new ${kind}.`,
          approval: { ...attempt, action: "replace" },
        };
  if (prior) {
    const key = prior.key;
    const digest = await hashDraft(key);
    if (!current()) return changed;
    const receipt = await recover(key);
    if (!current()) return changed;
    if (localStorage.getItem(slot) !== raw) return checkAgain;
    const confirmed = approval?.key === key && approval.digest === digest;
    // A second tab might have used this key with different fields. A receipt
    // identifies the record but cannot prove which draft won that race.
    const markerMatches =
      stored?.key === key && stored.digest === prior.digest && stored.retryDay === prior.retryDay;
    if (!markerMatches) mounted.current = { ...prior, digest: "ambiguous" };
    const sameDraft = markerMatches && prior.digest === digest;
    if (receipt.state === "pending")
      return confirmed && approval.action === "retry" ? { ...checkAgain, approval } : checkAgain;
    if (receipt.state === "completed") {
      if (sameDraft && !approval?.savedId) {
        localStorage.removeItem(slot);
        return { saved: true, message: `Your previous ${kind} was saved.` };
      }
      if (!confirmed || approval.action !== "separate" || approval.savedId !== receipt.id)
        return inspect({ key, digest }, receipt.id);
    }
    if (receipt.state === "removed" && (!confirmed || approval.action !== "replace"))
      return inspect({ key, digest });
    if (otherAttempt) return { message: `Check the other ${kind} save before retrying this one.` };
    reuse = receipt.state === "unknown";
    // A delayed failure releases the key, not the user's date choice.
    const failedWithDate =
      receipt.state === "failed" &&
      kind === "transaction" &&
      (approval?.dates || prior.retryDay !== undefined);
    if (reuse || failedWithDate) {
      const original = kind === "transaction" ? originalDay(key, me.planningTimezone) : "";
      date = original;
      if (!sameDraft || approval?.dates) {
        const last =
          prior.retryDay === undefined
            ? undefined
            : new Date(prior.retryDay * DAY_MS).toISOString().slice(0, 10);
        const previous = last !== today && last !== original ? last : undefined;
        const chooseDay = original !== today || !!previous;
        const selected = approval?.dates?.selected;
        const validChoice = chooseDay
          ? approval?.dates?.today === today &&
            approval.dates.original === original &&
            approval.dates.previous === previous &&
            !!selected &&
            (selected === original || selected === today || selected === previous)
          : !approval?.dates;
        if (!confirmed || approval.action !== "retry" || !validChoice)
          return {
            message: reuse
              ? `The earlier ${kind} is unconfirmed. Retry with your changes to finish just one save.`
              : "The earlier transaction wasn’t saved. Confirm the date before trying again.",
            approval: {
              key,
              digest,
              action: "retry",
              ...(chooseDay
                ? { dates: { original, today, selected: "", ...(previous ? { previous } : {}) } }
                : {}),
            },
          };
        if (selected) date = selected;
        // Reusing a key with different fields or a new day makes a later
        // completion receipt insufficient to identify which request won.
        ambiguous = reuse && (!sameDraft || date !== original);
        if (reuse && date !== original) retryDay = Date.parse(date) / DAY_MS;
      }
    }
  } else if (approval) return checkAgain;

  const key =
    reuse && prior ? prior.key : `${date ? `d${Date.parse(date)}` : now}-${crypto.randomUUID()}`;
  const digest = await hashDraft(key);
  const attempt = {
    key,
    digest: ambiguous ? "ambiguous" : digest,
    ...(retryDay !== undefined ? { retryDay } : {}),
  };
  const pending = JSON.stringify(attempt);
  if (!current()) return changed;
  try {
    if (localStorage.getItem(slot) !== raw) return checkAgain;
    localStorage.setItem(slot, pending);
    mounted.current = attempt;
  } catch {
    return unavailable;
  }
  const clear = () => {
    if (localStorage.getItem(slot) === pending) localStorage.removeItem(slot);
  };
  const request = { expectedOwnerId: me.id, idempotencyKey: key };
  try {
    if (draft.kind === "account") {
      const account = await api.createFinanceAccount({ ...draft.input, ...request });
      if (!account?.id) throw new Error("Missing account confirmation");
    } else {
      const transaction = await api.createFinanceTransaction({
        ...draft.input,
        date,
        ...request,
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
    // A rejected replay says nothing about whether the original reached the server.
    if (
      !reuse &&
      error instanceof ApiClientError &&
      error.status === 400 &&
      error.code === "invalid_request"
    ) {
      clear();
      mounted.current = null;
    }
    if (error instanceof ApiClientError && error.status === 409) {
      const receipt = await recover(key);
      if (!current()) return changed;
      if (receipt.state === "completed") {
        mounted.current = { ...attempt, digest: "ambiguous" };
        if (localStorage.getItem(slot) === pending)
          localStorage.setItem(slot, JSON.stringify(mounted.current));
        return inspect({ key, digest }, receipt.id);
      }
      if (receipt.state === "removed") return inspect({ key, digest });
      if (receipt.state === "failed") {
        clear();
        mounted.current = null;
      }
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
  const mounted = useRef<Attempt | null>(null);
  const latest = useRef(draft);
  useLayoutEffect(() => {
    latest.current = draft;
  }, [draft]);
  const mutationKey = ["finance-manual-create", session.owner, kind];
  const mutation = useFeedbackMutation({
    mutationKey,
    feedback: {
      action: `create this ${kind}`,
      form: true,
      safeToRetry: false,
      pending: `Adding ${kind}…`,
    },
    mutationFn: async (sent: Draft) => {
      const outcome = await submitManualCreation(client, session, sent, approval, mounted);
      const keepDraft = serialize(sent) !== serialize(latest.current);
      return { ...outcome, keepDraft };
    },
    resultFeedback: (result) => ({
      resolved: !!result.saved,
      message:
        result.keepDraft && (result.saved || result.submitted)
          ? `${result.message} Your newer edits are still in the form.`
          : result.message,
    }),
    onError: () => {
      if (!mounted.current) setApproval(undefined);
    },
    onSuccess: async (result) => {
      if (!sameSession(client, session)) return;
      setApproval(result.approval);
      if ((result.saved || result.submitted) && !result.keepDraft) {
        mounted.current = null;
        onSaved();
      }
      if (result.saved || result.submitted || result.approval?.savedId) await refresh();
    },
  });
  const savedId = approval?.savedId;
  const dates = approval?.dates;
  return {
    feedback: mutation.feedback,
    isPending: mutation.isPending,
    submit: () => {
      if (!client.isMutating({ mutationKey })) mutation.mutate(draft);
    },
    label:
      approval?.action === "retry"
        ? "Retry with changes"
        : approval?.action === "replace"
          ? `Add new ${kind}`
          : savedId
            ? `Add separate ${kind}`
            : `Add ${kind}`,
    previous:
      dates && approval ? (
        <Field>
          <FieldLabel htmlFor="finance-retry-date">Transaction date</FieldLabel>
          <NativeSelect
            id="finance-retry-date"
            required
            value={dates.selected}
            onChange={(event) =>
              setApproval({ ...approval, dates: { ...dates, selected: event.target.value } })
            }
          >
            <NativeSelectOption value="">Choose a date</NativeSelectOption>
            <NativeSelectOption value={dates.original}>
              Original · {dates.original}
            </NativeSelectOption>
            {dates.previous ? (
              <NativeSelectOption value={dates.previous}>
                Last attempt · {dates.previous}
              </NativeSelectOption>
            ) : null}
            {dates.today !== dates.original ? (
              <NativeSelectOption value={dates.today}>Today · {dates.today}</NativeSelectOption>
            ) : null}
          </NativeSelect>
        </Field>
      ) : savedId ? (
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
