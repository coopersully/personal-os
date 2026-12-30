import type { ApiClientError } from "@personal-os/api-client";
import type { CreateMailDraftInput, MailDraft } from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { actionToast, dismissToast } from "../../components/action-toast";
import { useAuth } from "../auth/context";
import { useMail } from "./data";
import { draftStage, sameDraft, sendNotAccepted } from "./draft-logic";
import { mailWriteRejected } from "./logic";
import { mailRuleSummaryKey } from "./rules";

/**
 * nohmi's drafts, including ones an agent prepared. They carry message text, so they are held
 * only while a screen shows them: no cache time, like an open conversation.
 */
export function useMailDrafts() {
  const { api, owner } = useMail();
  return useQuery({
    queryKey: ["mail", owner, "drafts"],
    meta: { scopedReadFeedback: true },
    enabled: !!owner,
    queryFn: () => api.listMailDrafts(),
    gcTime: 0,
    staleTime: 0,
  });
}

/**
 * A save the API never confirmed: what was sent and, for a create, the identity it carried. The
 * API settles a repeated create with the same identity and text to the draft the first request
 * made, so the next save replays that create instead of guessing which draft it was.
 */
export type UnconfirmedSave = { input: CreateMailDraftInput; requestId?: string };

export type SaveResult =
  | { ok: true; draft: MailDraft }
  /**
   * `unconfirmed` is kept so the next save settles that write before writing again. `conflict`
   * is the newer revision another device saved: the typed text is kept, and the next save is
   * made against that revision, so it replaces it only when the person saves again.
   */
  | {
      ok: false;
      unconfirmed?: UnconfirmedSave;
      conflict?: MailDraft;
      /**
       * The draft a replayed create settled to, when saving the newer text onto it failed. The
       * composer edits that draft from then on, so a later save can never create another.
       */
      created?: MailDraft;
    };

/**
 * Drafts with a send this device started and has not seen settled. A draft is marked before
 * its send leaves and unmarked only by a confirmed outcome or a successful check, and the marks
 * are stored on the device, so neither reopening the draft nor restarting the app can skip the
 * check that makes another send safe. Only draft ids are stored, never message text.
 */
const unconfirmedSends = new Set<string>();
const restored = new Set<string>();
const sendKey = (owner: string | undefined, draftId: string) => `${owner}:${draftId}`;
const storeKey = (owner: string) =>
  `personal-os.mail.unconfirmed-sends.v1.${owner.replace(/[^A-Za-z0-9._-]/g, "_")}`;

/** Loaded on first use, so screens that only read a conversation never load device storage. */
const storage = () => import("./send-storage");

/** Whether this person's draft still has a send this device could not confirm. */
export function sendUnconfirmed(owner: string | undefined, draftId: string) {
  return unconfirmedSends.has(sendKey(owner, draftId));
}

/** Puts this person's stored marks back in memory; false when they could not be read. */
async function restoreMarks(owner: string) {
  if (restored.has(owner)) return true;
  try {
    const stored = await (await storage()).getItemAsync(storeKey(owner));
    const ids: unknown = stored ? JSON.parse(stored) : [];
    if (!Array.isArray(ids) || ids.some((id) => typeof id !== "string")) return false;
    for (const id of ids) unconfirmedSends.add(sendKey(owner, id));
    restored.add(owner);
    return true;
  } catch {
    return false;
  }
}

async function writeMarks(owner: string) {
  if (!(await restoreMarks(owner))) return false;
  const ids = [...unconfirmedSends]
    .filter((key) => key.startsWith(`${owner}:`))
    .map((key) => key.slice(owner.length + 1));
  try {
    const store = await storage();
    if (ids.length) await store.setItemAsync(storeKey(owner), JSON.stringify(ids));
    else await store.deleteItemAsync(storeKey(owner));
    return true;
  } catch {
    return false;
  }
}

let writing: Promise<unknown> = Promise.resolve();

/**
 * Writes this person's marks to the device; false when the device could not store them. The
 * stored marks are read back first, so a write never replaces marks this run has not seen, and
 * writes run one after another, so a slow earlier write never lands on top of a later one.
 */
function storeMarks(owner: string) {
  const written = writing.then(() => writeMarks(owner));
  writing = written;
  return written;
}

/**
 * Whether this person's stored marks are back in memory. Drafts are not opened before they
 * are, so a draft marked before a restart opens locked; marks that cannot be read keep drafts
 * closed until `retry` reads them.
 */
export function useUnconfirmedSendsRestored() {
  const { owner } = useMail();
  const [state, setState] = useState<"pending" | "ready" | "failed">(() =>
    owner && restored.has(owner) ? "ready" : "pending",
  );
  const live = useRef(true);
  const read = async () => {
    if (!owner) return false;
    const ok = await restoreMarks(owner);
    if (live.current) setState(ok ? "ready" : "failed");
    return ok;
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: read once per signed-in person.
  useEffect(() => {
    live.current = true;
    void read();
    return () => {
      live.current = false;
    };
  }, [owner]);
  return { state, retry: read };
}

/** For tests: forget what is in memory, as a restart does. Stored marks are kept. */
export function forgetUnconfirmedSends() {
  unconfirmedSends.clear();
  restored.clear();
}

/**
 * What a send came to. `unknown` means delivery is not known: the
 * composer locks, and nothing is sent again until the person has checked.
 */
export type SendResult =
  | { state: "sent" }
  /** The draft no longer exists, so there is nothing left to lock or send. */
  | { state: "gone" }
  | { state: "unsent"; draft: MailDraft }
  | { state: "unknown"; draft?: MailDraft };

const status = (error: unknown) => (error as ApiClientError | undefined)?.status;

const UNCONFIRMED_SEND =
  "Couldn’t confirm whether this message was sent. Check Sent mail before sending again.";

/**
 * Draft and send writes for one composer. One write runs at a time, every outcome is reported
 * through one toast, and a send is only ever called `sent` when the API says so. A send is never
 * repeated here: after any failure the draft is read again and its recorded state decides.
 */
export function useDraftWrites() {
  const { api, owner } = useMail();
  const { session } = useAuth();
  const client = useQueryClient();
  const busy = useRef(false);
  const [pending, setPending] = useState(false);

  /** Runs one write at a time; a second tap while one is in flight does nothing. */
  async function run<T>(
    loading: string,
    work: (report: {
      done: (message: string) => void;
      failed: (message: string) => void;
    }) => Promise<T>,
  ): Promise<T | undefined> {
    if (!owner || busy.current) return undefined;
    busy.current = true;
    setPending(true);
    // The session that asked: an outcome that settles after sign-out reports to no one.
    const epoch = session.epoch();
    const current = () => session.epoch() === epoch;
    const id = actionToast(loading).loading();
    let reported = false;
    const report = (kind: "success" | "error") => (message: string) => {
      reported = true;
      if (current()) actionToast(message)[kind]({ id });
    };
    try {
      return await work({ done: report("success"), failed: report("error") });
    } finally {
      if (!reported || !current()) dismissToast(id);
      busy.current = false;
      setPending(false);
      if (current()) {
        void client.invalidateQueries({ queryKey: ["mail", owner, "drafts"] });
      }
    }
  }

  const unmark = (draft: MailDraft) => {
    if (owner && unconfirmedSends.delete(sendKey(owner, draft.id))) void storeMarks(owner);
  };
  /** Lifts a draft's mark once a result settles what happened; an unknown result keeps it. */
  const track =
    (draft: MailDraft) =>
    (result: SendResult | undefined): SendResult | undefined => {
      if (result && result.state !== "unknown") unmark(draft);
      return result;
    };
  /** A sent message changes the lists and, for a reply, the conversation it belongs to. */
  const delivered = (draft: MailDraft) => {
    void client.invalidateQueries({ queryKey: ["mail", owner, "summaries"] });
    void client.invalidateQueries({ queryKey: ["mail", owner, "glance"] });
    void client.invalidateQueries({ queryKey: mailRuleSummaryKey(owner) });
    if (draft.threadId)
      void client.invalidateQueries({ queryKey: ["mail", owner, "messages", draft.threadId] });
  };
  const find = async (id: string) => (await api.listMailDrafts()).find((draft) => draft.id === id);

  type Report = { done: (message: string) => void; failed: (message: string) => void };

  /**
   * Creates a draft under an identity chosen here. After an unconfirmed create the same identity
   * and text are sent again first, which returns the draft that create made (or makes it now);
   * text typed since then is saved onto that draft, so one composer never leaves two drafts.
   */
  async function create(
    input: CreateMailDraftInput,
    unconfirmed: UnconfirmedSave | undefined,
    { done, failed }: Report,
  ): Promise<SaveResult> {
    const replay = unconfirmed?.requestId ? unconfirmed : undefined;
    const first = replay?.input ?? input;
    let made: MailDraft;
    let requestId = replay?.requestId;
    try {
      // Loaded on first create, so screens that only read Mail never load it.
      requestId ??= (await import("expo-crypto")).randomUUID();
      made = await api.createMailDraft({ ...first, clientRequestId: requestId });
    } catch (error) {
      if (mailWriteRejected(error)) {
        failed(
          status(error) === 409
            ? "Couldn’t confirm which draft this is. Copy your text, then open Drafts."
            : "Couldn’t save the draft. Check the recipients and try again.",
        );
        return { ok: false };
      }
      // Without an identity nothing was sent, so the next save starts a new create.
      if (!requestId) {
        failed("Couldn’t save the draft. Try again.");
        return { ok: false };
      }
      failed("Couldn’t confirm the draft was saved. Try again; nohmi checks first.");
      return { ok: false, unconfirmed: { input: first, requestId } };
    }
    if (first === input) {
      done("Draft saved");
      return { ok: true, draft: made };
    }
    // A replay answers with the draft as it is now. If it no longer holds the text this device
    // asked for, another device changed it after the create: that revision was never seen here,
    // so it is a conflict, and the typed text is kept until the person saves again.
    if (!sameDraft(made, first) || draftStage(made) !== "editable") {
      if (sameDraft(made, input) && draftStage(made) === "editable") {
        done("Draft saved");
        return { ok: true, draft: made };
      }
      failed(
        draftStage(made) === "editable"
          ? "This draft changed on another device. Your text is kept; save again to replace that version."
          : "This draft was sent or is being sent from another device.",
      );
      return { ok: false, conflict: made };
    }
    if (sameDraft(made, input)) {
      done("Draft saved");
      return { ok: true, draft: made };
    }
    // The settled create holds the earlier text; what was typed since is saved onto it.
    const saved = await update(made, input, { done, failed });
    return saved.ok || saved.conflict ? saved : { ...saved, created: made };
  }

  /** Saves `input` over the revision `target` holds; a newer revision is a conflict. */
  async function update(
    target: MailDraft,
    input: CreateMailDraftInput,
    { done, failed }: Report,
  ): Promise<SaveResult> {
    try {
      const saved = await api.updateMailDraft(target.id, {
        ...input,
        expectedUpdatedAt: target.updatedAt,
      });
      done("Draft saved");
      return { ok: true, draft: saved };
    } catch (error) {
      // The save may have landed, or the draft may have moved on: its record decides.
      const found = await find(target.id).catch(() => null);
      if (found && draftStage(found) === "editable" && sameDraft(found, input)) {
        done("Draft saved");
        return { ok: true, draft: found };
      }
      const rejected = mailWriteRejected(error);
      if (found && rejected && status(error) === 409) {
        // Another device saved a newer revision. What was typed here stays on screen, and the
        // next save is made against that revision, so nothing is replaced without a decision.
        failed(
          draftStage(found) === "editable"
            ? "This draft changed on another device. Your text is kept; save again to replace that version."
            : "This draft was sent or is being sent from another device.",
        );
        return { ok: false, conflict: found };
      }
      failed(
        found === undefined
          ? "This draft is no longer available."
          : rejected
            ? "Couldn’t save the draft. Check the recipients and try again."
            : "Couldn’t confirm the draft was saved. Try again.",
      );
      // Neither confirmed nor read back: the next save looks for it before writing again.
      return found === null && !rejected ? { ok: false, unconfirmed: { input } } : { ok: false };
    }
  }

  return {
    pending,

    /**
     * Saves the form. Every create carries an identity, so a create the API never confirmed is
     * replayed with that identity and the API answers with the draft it made, never a second
     * one. An update that may have landed is read back by its draft's id before writing again.
     */
    save(
      input: CreateMailDraftInput,
      draft: MailDraft | null,
      unconfirmed?: UnconfirmedSave,
    ): Promise<SaveResult | undefined> {
      return run("Saving draft…", async ({ done, failed }): Promise<SaveResult> => {
        if (!draft) return create(input, unconfirmed, { done, failed });
        let target = draft;
        if (unconfirmed) {
          let found: MailDraft | undefined;
          try {
            found = await find(draft.id);
          } catch {
            failed("Couldn’t check your draft, so nothing was saved. Try again.");
            return { ok: false, unconfirmed };
          }
          // The earlier write may have landed: its record decides what this save starts from.
          if (found && draftStage(found) === "editable" && sameDraft(found, unconfirmed.input)) {
            if (sameDraft(found, input)) {
              done("Draft saved");
              return { ok: true, draft: found };
            }
            target = found;
          }
        }
        return update(target, input, { done, failed });
      });
    },
    /**
     * Deletes an unsent draft. Returns true only when the API confirms it is gone, which also
     * ends any lock on it: a draft that does not exist cannot be sent again.
     */
    discard(draft: MailDraft, onConflict?: (newer: MailDraft) => void) {
      return run("Discarding draft…", async ({ done, failed }) => {
        try {
          await api.deleteMailDraft(draft.id, draft.updatedAt);
          unmark(draft);
          done("Draft discarded");
          return true;
        } catch (error) {
          if (status(error) === 409 && onConflict) {
            const found = await find(draft.id).catch(() => null);
            if (found && found.updatedAt !== draft.updatedAt && draftStage(found) === "editable") {
              onConflict(found);
              failed(
                "This draft changed on another device. Review both versions before continuing.",
              );
              return false;
            }
          }
          failed(
            status(error) === 409
              ? "This draft changed or can no longer be discarded. Review the latest version in Drafts."
              : mailWriteRejected(error)
                ? "This draft can no longer be discarded."
                : "Couldn’t confirm the draft was discarded. Check Drafts before trying again.",
          );
          return false;
        }
      });
    },

    /**
     * Sends the draft the person just reviewed, at the revision they reviewed. The API claims
     * the draft before it reaches the provider, so a repeat cannot send it twice; this still
     * never repeats on its own.
     */
    send(draft: MailDraft): Promise<SendResult | undefined> {
      return run("Sending message…", async ({ done, failed }): Promise<SendResult> => {
        // Marked and stored before the request leaves, so even an app that is closed mid-send
        // comes back with this draft locked.
        // Without the stored mark a restart could lift the lock, so nothing is sent.
        if (owner) {
          const key = sendKey(owner, draft.id);
          const unprepared = () => {
            failed("Couldn’t prepare this device to send safely, so nothing was sent. Try again.");
            return { state: "unsent" as const, draft };
          };
          if (!(await restoreMarks(owner))) return unprepared();
          // An earlier send of this draft is still unconfirmed: only a check can lift that.
          if (unconfirmedSends.has(key)) {
            failed("Check whether this message was sent before sending it again.");
            return { state: "unknown", draft };
          }
          unconfirmedSends.add(key);
          if (!(await storeMarks(owner))) {
            unconfirmedSends.delete(key);
            return unprepared();
          }
        }
        let fault: unknown;
        try {
          await api.sendMailDraft({ draftId: draft.id, confirmedUpdatedAt: draft.updatedAt });
          done("Message sent");
          delivered(draft);
          return { state: "sent" };
        } catch (error) {
          fault = error;
        }
        let found: MailDraft | undefined;
        try {
          found = await find(draft.id);
        } catch {
          failed(UNCONFIRMED_SEND);
          return { state: "unknown" };
        }
        const stage = found ? draftStage(found) : "missing";
        if (found && stage === "sent") {
          done("Message sent");
          delivered(draft);
          return { state: "sent" };
        }
        // Only a refusal the API vouches for proves nothing left; an unsent record alone does
        // not, because a request that timed out here may still be on its way to the provider.
        const refused = mailWriteRejected(fault) || sendNotAccepted(fault);
        if (found && stage === "editable" && refused) {
          failed(
            status(fault) === 409
              ? "This draft changed after you reviewed it. Review it again before sending."
              : "Couldn’t send the message. It was not sent, and your draft is saved.",
          );
          return { state: "unsent", draft: found };
        }
        failed(UNCONFIRMED_SEND);
        return { state: "unknown", ...(found ? { draft: found } : {}) };
      }).then(track(draft));
    },

    /** Reads the draft's recorded state again after an unconfirmed send. Sends nothing. */
    check(draft: MailDraft): Promise<SendResult | undefined> {
      return run("Checking this message…", async ({ done, failed }): Promise<SendResult> => {
        let found: MailDraft | undefined;
        try {
          found = await find(draft.id);
        } catch {
          failed("Couldn’t check this message. Try again.");
          return { state: "unknown" };
        }
        if (!found) {
          // Nothing is left to send again, so the lock ends with the draft.
          failed("This draft is no longer available. Check Sent mail to see whether it was sent.");
          return { state: "gone" };
        }
        const stage = draftStage(found);
        if (stage === "sent") {
          done("Message sent");
          delivered(draft);
          return { state: "sent" };
        }
        if (stage === "editable") {
          // A request that timed out here may still arrive. Saving the draft again moves its
          // revision on, so the API refuses that late send instead of sending after this.
          try {
            const retired = await api.updateMailDraft(found.id, {
              accountId: found.accountId,
              to: found.to,
              cc: found.cc,
              subject: found.subject,
              body: found.body,
              threadId: found.threadId,
              expectedUpdatedAt: found.updatedAt,
            });
            done("This message is recorded as not sent. Review it before sending.");
            return { state: "unsent", draft: retired };
          } catch {
            failed("Couldn’t confirm this message is safe to send again. Check again.");
            return { state: "unknown", draft: found };
          }
        }
        failed(
          stage === "sending"
            ? "This message is still being sent. Check again in a moment."
            : "Delivery is still unconfirmed. Check Sent mail, then record what happened.",
        );
        return { state: "unknown", draft: found };
      }).then(track(draft));
    },

    /** Records what the person found in Sent mail for a send the API could not confirm. */
    reconcile(draft: MailDraft, outcome: "sent" | "not_sent"): Promise<SendResult | undefined> {
      return run("Recording…", async ({ done, failed }): Promise<SendResult> => {
        try {
          const saved = await api.reconcileMailDraft(draft.id, { outcome });
          done(outcome === "sent" ? "Recorded as sent" : "Recorded as not sent");
          if (outcome === "sent") delivered(draft);
          return outcome === "sent" ? { state: "sent" } : { state: "unsent", draft: saved };
        } catch (error) {
          failed(
            mailWriteRejected(error)
              ? "Couldn’t record that for this draft. Check it again."
              : "Couldn’t confirm that was recorded. Check this message again.",
          );
          return { state: "unknown", draft };
        }
      }).then(track(draft));
    },
  };
}
