import type { FinanceDecisionReply } from "@personal-os/api-client/decisions";
import { normalizeReplyCommand, type WeeklyReview } from "@personal-os/domain";
import type { MailConversationTag } from "@personal-os/domain/texting";
import { createListeners } from "../../lib/listeners";

export type WeeklyKind = "tasks" | "reminders";
export type WeeklyAnchor = { periodStart: string; kind: WeeklyKind; unfinished: number };
export function weeklyProposals(review?: WeeklyReview): WeeklyAnchor[] {
  if (!review?.saved) return [];
  return (["tasks", "reminders"] as const).flatMap((kind) => {
    const group = review[kind];
    const unfinished = group ? group.due - group.completedByEnd : 0;
    return unfinished > 0 ? [{ periodStart: review.periodStart, kind, unfinished }] : [];
  });
}
export function weeklyReply(text: string, captured: WeeklyAnchor[], current: WeeklyAnchor[]) {
  const command = normalizeReplyCommand(text);
  if (captured.length && /^(?:yes|yeah|sure|okay|ok|go ahead|accept|apply it|do it)$/.test(command))
    return "ambiguous";
  if (!/^(?:yes,? )?carry forward\b/.test(command)) return null;
  const kind = /^(?:yes,? )?carry forward (?:unfinished )?(tasks|reminders)$/.exec(command)?.[1];
  if (!kind) return "ambiguous";
  const anchor = captured.find((item) => item.kind === kind);
  if (
    !anchor ||
    !current.some(
      (item) =>
        item.kind === kind &&
        item.periodStart === anchor.periodStart &&
        item.unfinished === anchor.unfinished,
    )
  )
    return "stale";
  return anchor;
}

type DecisionIdentity = Pick<NonNullable<FinanceDecisionReply>, "id" | "verb"> & {
  key: string;
  label: string;
};
export function decisionPrefix(target: Pick<DecisionIdentity, "key" | "label"> | null) {
  return target
    ? `Decision: ${target.label.replace(/\s+/g, " ").slice(0, 180)} [${target.key}]\n\n`
    : "";
}
type Draft = {
  conversation: MailConversationTag | null;
  text: string;
  detached: boolean;
  decision: DecisionIdentity | null;
  weekly: WeeklyAnchor[];
  attempt: { id: string; text: string; applied: boolean } | null;
};
function empty(): Draft {
  return {
    conversation: null,
    text: "",
    detached: false,
    decision: null,
    weekly: [],
    attempt: null,
  };
}
// One in-memory draft for this signed-in client. Never retain decision callbacks or credentials.
export function createManagerDraft() {
  const unavailable = empty();
  let owner: string | undefined;
  let epoch: number | undefined;
  let generation = 0;
  let value = empty();
  let busy = false;
  const { notify, subscribe } = createListeners();
  const update = (next: Draft) => {
    value = next;
    notify();
  };
  const clear = () => {
    generation++;
    owner = undefined;
    busy = false;
    update(empty());
  };
  return {
    clear,
    forOwner(id: string | undefined, sessionEpoch?: number) {
      if (owner !== id || epoch !== sessionEpoch) {
        epoch = sessionEpoch;
        generation++;
        owner = id;
        busy = false;
        value = empty();
      }
      const started = generation;
      const valid = () => Boolean(id) && id === owner && started === generation;
      return {
        read: () => (valid() ? value : unavailable),
        subscribe,
        attach(conversation: MailConversationTag | null) {
          if (!valid() || busy || value.attempt) return false;
          update({ ...value, conversation, decision: null, weekly: [], detached: true });
          return true;
        },
        link(decision: DecisionIdentity | null) {
          if (!valid() || busy || value.attempt) return;
          update({ ...value, conversation: null, decision, detached: !decision, weekly: [] });
        },
        change(text: string, decision: DecisionIdentity | null, weekly: WeeklyAnchor[]) {
          if (!valid() || busy) return;
          if (!text.trim()) {
            update({
              ...empty(),
              conversation: value.conversation,
              detached: value.detached,
              text,
            });
            return;
          }
          update({
            conversation: value.conversation,
            text,
            detached: value.detached,
            decision: value.text.trim() ? value.decision : decision,
            weekly: value.text.trim() ? value.weekly : weekly,
            attempt: null,
          });
        },
        begin(makeId: () => string) {
          if (!valid() || busy || (!value.text.trim() && !value.conversation)) return null;
          busy = true;
          const attempt = value.attempt ?? {
            id: makeId(),
            text: value.text.trim(),
            applied: false,
          };
          update({ ...value, attempt });
          return attempt;
        },
        finish(attempt: NonNullable<Draft["attempt"]>, sent: boolean, retainAttempt = true) {
          if (!valid() || value.attempt !== attempt) return;
          busy = false;
          update(
            sent
              ? { ...empty(), detached: value.detached }
              : { ...value, attempt: retainAttempt ? attempt : null },
          );
        },
        busy: () => valid() && busy,
      };
    },
  };
}
export const managerDraft = createManagerDraft();
export const mailChatDraft = createManagerDraft();
/** Each chat keeps its own unsent message. */
export const channelDrafts = {
  coordinator: managerDraft,
  mail: mailChatDraft,
  tasks: createManagerDraft(),
  calendar: createManagerDraft(),
};
export const resetManagerDraft = () => {
  for (const draft of Object.values(channelDrafts)) draft.clear();
};
