import type { FinanceDecisionReply } from "@personal-os/api-client/decisions";
import type { WeeklyReview } from "@personal-os/domain";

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
  const command = text
    .trim()
    .toLowerCase()
    .replace(/[.!]+$/, "");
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

type DecisionIdentity = Pick<NonNullable<FinanceDecisionReply>, "id" | "verb">;
type Draft = {
  text: string;
  decision: DecisionIdentity | null;
  weekly: WeeklyAnchor[];
  attempt: { id: string; text: string; applied: boolean } | null;
};
function empty(): Draft {
  return { text: "", decision: null, weekly: [], attempt: null };
}
// One in-memory draft for this signed-in client. Never retain decision callbacks or credentials.
export function createManagerDraft() {
  const unavailable = empty();
  let owner: string | undefined;
  let generation = 0;
  let value = empty();
  let busy = false;
  const listeners = new Set<() => void>();
  const update = (next: Draft) => {
    value = next;
    for (const listener of listeners) listener();
  };
  const clear = () => {
    generation++;
    owner = undefined;
    busy = false;
    update(empty());
  };
  return {
    clear,
    forOwner(id: string | undefined) {
      if (owner !== id) {
        generation++;
        owner = id;
        busy = false;
        value = empty();
      }
      const started = generation;
      const valid = () => Boolean(id) && id === owner && started === generation;
      return {
        read: () => (valid() ? value : unavailable),
        subscribe(listener: () => void) {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
        change(text: string, decision: DecisionIdentity | null, weekly: WeeklyAnchor[]) {
          if (!valid() || busy) return;
          if (!text.trim()) {
            update({ ...empty(), text });
            return;
          }
          update({
            text,
            decision: value.text.trim() ? value.decision : decision,
            weekly: value.text.trim() ? value.weekly : weekly,
            attempt: null,
          });
        },
        begin(makeId: () => string) {
          if (!valid() || busy || !value.text.trim()) return null;
          busy = true;
          const attempt = value.attempt ?? {
            id: makeId(),
            text: value.text.trim(),
            applied: false,
          };
          update({ ...value, attempt });
          return attempt;
        },
        finish(attempt: NonNullable<Draft["attempt"]>, sent: boolean) {
          if (!valid() || value.attempt !== attempt) return;
          busy = false;
          update(sent ? empty() : { ...value });
        },
        busy: () => valid() && busy,
      };
    },
  };
}
export const managerDraft = createManagerDraft();
export const resetManagerDraft = managerDraft.clear;
