import { ApiClientError } from "@personal-os/api-client";
import type { CreateFinanceAccountInput, CreateFinanceTransactionInput } from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { CryptoDigestAlgorithm, digestStringAsync, randomUUID } from "expo-crypto";
import { router } from "expo-router";
import { useRef, useState } from "react";
import { actionToast, dismissToast } from "../../components/action-toast";
import { useAuth } from "../auth/context";
import { useCurrentSession } from "./budget-write";
import { useFinance } from "./data";
import { appliedTransaction, confirmedRejection } from "./mutations";

type Creation =
  | { kind: "account"; input: CreateFinanceAccountInput }
  | { kind: "transaction"; input: CreateFinanceTransactionInput };
type Marker = { key: string; digest: string; ambiguous?: boolean };
export type CreationChoice = {
  key: string;
  state: "completed" | "unknown" | "removed";
  toastId: string | number;
};
const busy = new Set<string>();
const digest = (value: string) => digestStringAsync(CryptoDigestAlgorithm.SHA256, value);

function parseMarker(raw: string): Marker {
  const saved: Marker = JSON.parse(raw);
  if (
    typeof saved?.key !== "string" ||
    !/^[a-f\d-]{36}$/i.test(saved.key) ||
    typeof saved.digest !== "string" ||
    !/^[a-f\d]{64}$/i.test(saved.digest) ||
    (saved.ambiguous !== undefined && saved.ambiguous !== true)
  )
    throw new Error("Unreadable creation attempt.");
  return saved;
}

function requireSavedId(record: { id: string } | null) {
  if (typeof record?.id !== "string" || !record.id.trim()) throw new Error("Missing record ID.");
}

/** Keep one unfinished intent per owner and record type. Keys and salted
 * digests survive restarts, while the draft itself stays in the editor. */
export function useFinanceCreation() {
  const { api, owner } = useFinance();
  const { session } = useAuth();
  const epoch = session.epoch();
  const live = useCurrentSession();
  const current = () => live() && epoch === session.epoch();
  const cache = useQueryClient();
  const uncertain = useRef(false);
  // A second tab can resolve and clear the shared marker. This editor must
  // still check its own interrupted request before starting another.
  const interrupted = useRef<{ slot: string; marker: Marker } | null>(null);
  const settled = useRef(false);
  const [submitted, setSubmitted] = useState(false);
  const [previous, setPrevious] = useState<string | null>(null);
  const canStart = (choice?: CreationChoice) => {
    if (current() && owner && !settled.current) return true;
    if (choice) dismissToast(choice.toastId);
    return false;
  };
  async function save(
    request: Creation,
    id: string | number,
    retry: (choice: CreationChoice) => void,
    choice?: CreationChoice,
  ) {
    const { kind } = request;
    if (!owner || !current()) return void dismissToast(id);
    const expectedOwnerId = owner;
    const scope = JSON.stringify([owner, kind]);
    const blocked = () => {
      if (current()) actionToast("Another save is in progress. Check again shortly.").info({ id });
      else dismissToast(id);
    };
    if (busy.has(scope)) return blocked();
    busy.add(scope);
    async function perform(slot: string) {
      const refresh = () => cache.invalidateQueries({ queryKey: ["finances", owner] });
      const storage = await import("./setup-budget-storage");
      const raw = await storage.read(slot);
      const shared = raw === null ? null : parseMarker(raw);
      const local = interrupted.current?.slot === slot ? interrupted.current.marker : null;
      // A different editor can submit a corrected draft under this key.
      // Its clearing the shared receipt removes our evidence of which version won.
      const marker = local && local.key !== shared?.key ? { ...local, ambiguous: true } : shared;
      if (!current()) return void dismissToast(id);
      if (choice && choice.key !== marker?.key) return void dismissToast(id);
      const retryIfCurrent = (key: string, state: CreationChoice["state"]) => {
        if (current()) retry({ key, state, toastId: id });
        else dismissToast(id);
      };
      const hash = (key: string) => digest(JSON.stringify([key, request.input]));
      const recover = (key: string) =>
        api.recoverFinanceCreation({ kind, idempotencyKey: key, expectedOwnerId });
      const finish = async (key: string) => {
        if (interrupted.current?.marker.key === key) interrupted.current = null;
        try {
          const stored = await storage.read(slot);
          if (stored && parseMarker(stored).key === key) await storage.remove(slot);
        } catch {
          // The server result is authoritative. A retained marker is safe to check again.
        }
      };
      let next: Marker | null = null;
      if (marker) {
        interrupted.current = { slot, marker };
        uncertain.current = true;
        const same = !marker.ambiguous && marker.digest === (await hash(marker.key));
        if (!current()) return void dismissToast(id);
        const receipt = await recover(marker.key);
        if ((await storage.read(slot)) !== raw) throw new Error("Creation attempt changed.");
        if (!current()) return void dismissToast(id);
        if (receipt.state === "pending")
          return void actionToast(
            `The earlier ${kind} request is still pending. Check again shortly.`,
          ).info({ id });
        if (receipt.state === "completed") {
          requireSavedId(receipt);
          setPrevious(receipt.id);
          uncertain.current = !!marker.ambiguous;
          await refresh();
          if (!current()) return void dismissToast(id);
          if (same) {
            settled.current = true;
            await finish(marker.key);
            if (!current()) return void dismissToast(id);
            actionToast(`The earlier ${kind} request completed. Nothing was added again.`).info({
              id,
            });
            router.back();
            return;
          }
          if (choice?.state !== "completed") {
            actionToast(
              `The earlier ${kind} request completed. Review it before adding a separate ${kind}. Your draft is still here.`,
            ).info({
              id,
              action: {
                label: "Add separately",
                onClick: () => retryIfCurrent(marker.key, "completed"),
              },
            });
            return;
          }
        } else if (receipt.state === "removed") {
          uncertain.current = false;
          setPrevious(null);
          if (choice?.state !== "removed") {
            actionToast(`The previous ${kind} was removed. Your draft is still here.`).info({
              id,
              action: { label: "Add as new", onClick: () => retryIfCurrent(marker.key, "removed") },
            });
            return;
          }
        } else if (receipt.state === "unknown") {
          if (!same && choice?.state !== "unknown") {
            actionToast(
              `The earlier ${kind} request is unconfirmed. Check this draft before retrying.`,
            ).info({
              id,
              action: {
                label: "Try this version",
                onClick: () => retryIfCurrent(marker.key, "unknown"),
              },
            });
            return;
          }
          // When two versions race on one key, the receipt proves only that
          // one of them committed. Never attribute it to the last version.
          next = same ? marker : { ...marker, ambiguous: true };
        } else if (receipt.state !== "failed") throw new Error("Unknown receipt status.");
      }
      if (shared && shared.key !== marker?.key)
        return void actionToast("Finish the other save before trying again.").info({ id });
      if (!next) {
        const key = randomUUID();
        next = { key, digest: await hash(key) };
      }
      if (!current()) return void dismissToast(id);
      const saved = JSON.stringify(next);
      if ((await storage.read(slot)) !== raw) throw new Error("Creation attempt changed.");
      await storage.write(slot, saved);
      if ((await storage.read(slot)) !== saved) throw new Error("Creation attempt changed.");
      if (!current()) return void dismissToast(id);
      uncertain.current = true;
      setPrevious(null);
      interrupted.current = { slot, marker: next };
      const idempotencyKey = next.key;
      try {
        if (request.kind === "account")
          requireSavedId(
            await api.createFinanceAccount({ ...request.input, idempotencyKey, expectedOwnerId }),
          );
        else {
          const result = await api.createFinanceTransaction({
            ...request.input,
            idempotencyKey,
            expectedOwnerId,
          });
          if (!current()) return void dismissToast(id);
          if (
            "status" in result &&
            (result.status === "pending_review" || result.status === "needs_input")
          ) {
            settled.current = true;
            setSubmitted(true);
            actionToast(
              result.status === "needs_input"
                ? "More input is needed. The transaction has not been added."
                : "Submitted for review. The transaction has not been added.",
            ).info({ id });
            return;
          }
          requireSavedId(appliedTransaction(result));
        }
      } catch (error) {
        if (!current()) return void dismissToast(id);
        if (error instanceof ApiClientError && error.status === 409 && marker?.key === next.key) {
          const receipt = await recover(next.key);
          if (!current()) return void dismissToast(id);
          if (receipt.state === "completed") {
            requireSavedId(receipt);
            setPrevious(receipt.id);
            void refresh();
            actionToast(
              `The earlier ${kind} request completed. Check the saved version before continuing.`,
            ).info({ id });
            return;
          }
        } else if (confirmedRejection(error) && marker?.key !== next.key) {
          await finish(next.key);
          if (!current()) return void dismissToast(id);
          uncertain.current = false;
          actionToast(`Couldn’t add this ${kind}. Your draft is still here.`).error({ id });
          return;
        }
        actionToast(
          `Couldn’t confirm the ${kind} was added. Your draft is still here. Saving again checks the earlier request first.`,
        ).error({ id });
        return;
      }
      if (!current()) return void dismissToast(id);
      settled.current = true;
      uncertain.current = false;
      await refresh();
      if (!current()) return void dismissToast(id);
      await finish(next.key);
      if (!current()) return void dismissToast(id);
      actionToast(kind === "account" ? "Account added" : "Transaction added").success({ id });
      router.back();
    }
    try {
      const slot = `finance-create-v1.${await digest(scope)}`;
      // Native has one runtime. On web, serialize the whole read/write/receipt
      // sequence across tabs sharing local storage, where Web Locks is available.
      const locks = globalThis.navigator?.locks;
      if (locks)
        await locks.request(slot, { ifAvailable: true }, (lock) =>
          lock ? perform(slot) : blocked(),
        );
      else await perform(slot);
    } catch {
      if (current())
        actionToast(`Couldn’t check whether the ${kind} was added. Try again shortly.`).error({
          id,
        });
      else dismissToast(id);
    } finally {
      busy.delete(scope);
    }
  }
  return { save, canStart, uncertain, submitted, previous };
}
