import type {
  ManagedMailCandidate,
  ManagedMailDecision,
  ManagedMailState,
} from "@personal-os/domain";
import { managedReplyText } from "@personal-os/domain";
import { useIsMutating, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "@/api";
import { useConfirmAction } from "@/components/confirm-action";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SwipeDecisionCard } from "@/features/reviews/swipe-decision-card";
import { useFeedbackMutation } from "@/lib/use-feedback-mutation";
import { tagDecision } from "./decision-chat";
import { managedMailKey } from "./managed-navigation";

const ownId = "write_my_own";
type ReplyEditor = {
  version: number;
  baseline: ManagedMailCandidate[];
  composing: boolean;
  selected: string;
  candidates: ManagedMailCandidate[];
};
function initialEditor(decision: ManagedMailDecision): ReplyEditor {
  return {
    version: decision.version,
    baseline: decision.candidates,
    composing: decision.candidates.length > 0,
    selected: decision.candidates[0]?.id ?? ownId,
    candidates: decision.candidates,
  };
}
function changedCandidates(editor: ReplyEditor) {
  return editor.candidates.filter(
    (candidate) =>
      JSON.stringify(candidate) !==
      JSON.stringify(editor.baseline.find((old) => old.id === candidate.id)),
  );
}
function recoverEdits(decision: ManagedMailDecision, editor: ReplyEditor) {
  const updated = changedCandidates(editor);
  const candidates = decision.candidates.map(
    (candidate) => updated.find((edit) => edit.id === candidate.id) ?? candidate,
  );
  candidates.push(
    ...updated.filter((edit) => !candidates.some((candidate) => candidate.id === edit.id)),
  );
  return { ...editor, version: decision.version, baseline: decision.candidates, candidates };
}
export function ManagedMailDeck({
  state,
  target,
}: {
  state: ManagedMailState;
  target: string | null;
}) {
  const linked = target?.match(/^mail-decision:([^@]+)@(\d+)$/);
  const threadId = linked?.[1] ?? target;
  const [selected, setSelected] = useState<string | null>(null);
  const [checkingTarget, setCheckingTarget] = useState(Boolean(threadId));
  const [editors, setEditors] = useState<Record<string, ReplyEditor>>({});
  const cache = useQueryClient();
  const inFlight = useIsMutating({ mutationKey: ["managed-mail-decision"] });
  const decisions = state.decisions.filter(
    (decision) =>
      decision.state === "open" ||
      (decision.state === "snoozed" &&
        decision.snoozedUntil &&
        Date.parse(decision.snoozedUntil) <= Date.now()),
  );
  const requested = decisions.find((item) => item.threadId === threadId);
  const changedTarget = checkingTarget && !!linked && requested?.version !== Number(linked[2]);
  const current = checkingTarget
    ? changedTarget
      ? undefined
      : requested
    : (decisions.find((item) => item.threadId === selected) ?? decisions[0]);
  const index = current ? decisions.indexOf(current) : 0;
  const adopt = useFeedbackMutation({
    feedback: {
      action: "adopt the Mail preference",
      pending: "Saving preference…",
      success: "Preference saved.",
    },
    mutationFn: api.adoptManagedMailSuggestion,
    onSuccess: () => cache.invalidateQueries({ queryKey: managedMailKey }),
  });
  const previous = current && editors[current.threadId];
  const editor =
    current &&
    (previous && (previous.version === current.version || changedCandidates(previous).length)
      ? previous
      : initialEditor(current));
  return (
    <>
      {current && editor ? (
        <>
          <div className="flex items-center justify-between gap-2">
            <span aria-live="polite">
              {index + 1} of {decisions.length}
            </span>
            {decisions.length > 1 && (
              <Button
                variant="outline"
                size="sm"
                disabled={inFlight > 0}
                onClick={() => {
                  setCheckingTarget(false);
                  setSelected(decisions[(index + 1) % decisions.length]?.threadId ?? null);
                }}
              >
                Next decision
              </Button>
            )}
          </div>
          <Decision
            key={current.threadId}
            decision={current}
            editor={editor}
            onEdit={(next) => {
              if (checkingTarget) {
                setCheckingTarget(false);
                setSelected(current.threadId);
              }
              setEditors((all) => ({ ...all, [current.threadId]: next }));
            }}
          />
        </>
      ) : checkingTarget ? (
        <div className="grid gap-2">
          <p>
            {requested
              ? "This decision changed since it was shared."
              : "This decision is no longer in your queue."}
          </p>
          <Button
            variant="outline"
            className="justify-self-start"
            onClick={() => {
              setCheckingTarget(false);
              setSelected(requested?.threadId ?? null);
            }}
          >
            {requested ? "Review the current decision" : "View Mail decisions"}
          </Button>
        </div>
      ) : (
        <p>No Mail decisions need your review.</p>
      )}
      {state.suggestions.map((suggestion) => (
        <section key={suggestion.id} className="grid gap-2 rounded-lg border p-3">
          <h2 className="font-medium">Suggested preference</h2>
          <p>{suggestion.summary}</p>
          <Button
            className="justify-self-start"
            disabled={adopt.isPending}
            onClick={() => adopt.mutate(suggestion.id)}
          >
            Adopt preference
          </Button>
        </section>
      ))}
    </>
  );
}

function Decision({
  decision,
  editor,
  onEdit,
}: {
  decision: ManagedMailDecision;
  editor: ReplyEditor;
  onEdit: (next: ReplyEditor) => void;
}) {
  const cache = useQueryClient();
  const { confirm, confirmation } = useConfirmAction();
  const refresh = () => cache.invalidateQueries({ queryKey: managedMailKey });
  const act = useFeedbackMutation({
    mutationKey: ["managed-mail-decision", decision.threadId],
    feedback: {
      action: "update the Mail decision",
      pending: "Updating decision…",
      success: "Decision updated.",
    },
    mutationFn: async (action: "snooze" | "dismiss" | "resolve") => {
      const record = action === "snooze" ? await persistEdits() : decision;
      return api.updateManagedMailDecision(record.threadId, {
        action,
        expectedVersion: record.version,
      });
    },
    onSettled: refresh,
  });
  async function persistEdits() {
    if (!changedCandidates(editor).length) return decision;
    const saved = await api.updateManagedMailDecision(decision.threadId, {
      action: "edit",
      expectedVersion: editor.version,
      candidates: editor.candidates,
    });
    onEdit({
      ...editor,
      version: saved.version,
      baseline: saved.candidates,
      candidates: saved.candidates,
    });
    cache.setQueryData<ManagedMailState>(
      managedMailKey,
      (state) =>
        state && {
          ...state,
          decisions: state.decisions.map((item) =>
            item.threadId === saved.threadId ? saved : item,
          ),
        },
    );
    return saved;
  }
  const save = useFeedbackMutation({
    mutationKey: ["managed-mail-decision", decision.threadId],
    feedback: { action: "save the reply draft", pending: "Saving draft…", success: "Draft saved." },
    mutationFn: persistEdits,
    onSettled: refresh,
  });

  const revise = useFeedbackMutation({
    mutationKey: ["managed-mail-decision", decision.threadId],
    feedback: { action: "open this decision in agent chat", pending: "Preparing decision…" },
    mutationFn: persistEdits,
    onSuccess: async (saved) => {
      tagDecision(saved);
      await refresh();
    },
  });
  const send = useFeedbackMutation({
    mutationKey: ["managed-mail-decision", decision.threadId],
    feedback: {
      action: "send the reply",
      pending: "Sending reply…",
      success: "Reply sent.",
      safeToRetry: false,
    },
    mutationFn: async ({ body, candidateId }: { body: string; candidateId?: string }) => {
      const saved = await persistEdits();
      return api.sendManagedMailDecision(saved.threadId, {
        expectedVersion: saved.version,
        body,
        ...(candidateId ? { candidateId } : {}),
      });
    },
    onSettled: refresh,
  });
  const candidate = editor.candidates.find((c) => c.id === editor.selected);
  const own = editor.selected === ownId;
  const composing = editor.composing;
  const body = candidate ? managedReplyText(candidate) : "";
  const ready = Boolean(
    body.trim() &&
      decision.recipients.length &&
      (own || candidate?.segments.every((s) => s.kind === "text" || s.value.trim())),
  );
  const busy = act.isPending || send.isPending || revise.isPending || save.isPending;
  const stale = editor.version !== decision.version;

  function updateSegments(segments: ManagedMailCandidate["segments"]) {
    onEdit({
      ...editor,
      candidates: editor.candidates.map((c) => (c.id === editor.selected ? { ...c, segments } : c)),
    });
  }
  return (
    <>
      <SwipeDecisionCard
        domain="mail"
        decisionId={decision.threadId}
        title={decision.title}
        summary={decision.summary}
        disabled={busy || stale}
        primary={
          composing
            ? {
                label: "Send reply",
                disabled: !ready,
                run: () =>
                  send.mutate({ body, ...(candidate ? { candidateId: candidate.id } : {}) }),
              }
            : { label: "Mark reviewed", run: () => act.mutate("resolve") }
        }
        secondary={{ label: "Tomorrow", run: () => act.mutate("snooze") }}
      >
        {stale && (
          <section className="grid gap-2 rounded-lg border p-3">
            <h4 className="font-medium">Review the updated reply choices</h4>
            {decision.candidates.map((c) => (
              <p key={c.id}>
                <strong>{c.label}</strong> {managedReplyText(c)}
              </p>
            ))}
            <Button variant="outline" onClick={() => onEdit(recoverEdits(decision, editor))}>
              Keep my edited replies
            </Button>
            <Button variant="ghost" onClick={() => onEdit(initialEditor(decision))}>
              Use updated replies
            </Button>
          </section>
        )}
        <fieldset className="grid min-w-0 gap-3" disabled={busy || stale}>
          <div>
            <strong>Why this needs you</strong>
            <p className="whitespace-pre-wrap">{decision.evidence}</p>
          </div>
          {decision.deadlineAt && <p>Due {new Date(decision.deadlineAt).toLocaleString()}</p>}
          {decision.expectedReplyAt && (
            <p>Reply expected {new Date(decision.expectedReplyAt).toLocaleString()}</p>
          )}
          <p className="break-words text-sm">
            <strong>From </strong>
            {decision.sourceSender}
          </p>
          <Link
            className="underline"
            to={`/mail?layout=desktop&thread=${encodeURIComponent(decision.threadId)}#message-${encodeURIComponent(decision.sourceMessageId)}`}
          >
            View source message
          </Link>
          <p className="break-words text-sm">
            <strong>Reply to </strong>
            {decision.recipients.join(", ") || "No recipient available"}
          </p>
          <div className="flex flex-wrap gap-2">
            {editor.candidates
              .filter((c) => c.id !== ownId)
              .map((c) => (
                <Button
                  key={c.id}
                  type="button"
                  size="sm"
                  variant={editor.selected === c.id ? "secondary" : "outline"}
                  aria-pressed={editor.selected === c.id}
                  onClick={() => {
                    onEdit({ ...editor, composing: true, selected: c.id });
                  }}
                >
                  {c.label}
                </Button>
              ))}
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-pressed={own && composing}
              onClick={() => {
                onEdit({ ...editor, composing: true, selected: ownId });
              }}
            >
              Write my own
            </Button>
          </div>
          {composing &&
            (own ? (
              <Textarea
                aria-label="Your reply"
                maxLength={16000}
                value={body}
                onChange={(e) => {
                  const ownReply: ManagedMailCandidate = {
                    id: ownId,
                    label: "Write my own",
                    segments: [{ kind: "freeform", value: e.target.value, label: "Your reply" }],
                  };
                  onEdit({
                    ...editor,
                    candidates: [...editor.candidates.filter((c) => c.id !== ownId), ownReply],
                  });
                }}
              />
            ) : (
              candidate && (
                <>
                  <div className="whitespace-pre-wrap rounded-lg border p-3">
                    {candidate.segments.map((segment, index) =>
                      segment.kind === "text" ? (
                        // biome-ignore lint/suspicious/noArrayIndexKey: segments have fixed positions within this candidate.
                        <span key={`${candidate.id}-${index}`}>{segment.value}</span>
                      ) : (
                        // biome-ignore lint/suspicious/noArrayIndexKey: a stable position preserves focus while typing.
                        <span key={`${candidate.id}-${index}`}>
                          <Input
                            aria-label={segment.label || segment.kind}
                            className="inline-flex w-auto max-w-full"
                            type={segment.kind === "freeform" ? "text" : segment.kind}
                            maxLength={16000}
                            value={segment.value}
                            onChange={(e) =>
                              updateSegments(
                                candidate.segments.map((s, i) =>
                                  i === index ? { ...s, value: e.target.value } : s,
                                ),
                              )
                            }
                          />
                          {(segment.kind === "date" || segment.kind === "time") && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() =>
                                updateSegments(
                                  candidate.segments.map((s, i) =>
                                    i === index ? { ...s, kind: "freeform" } : s,
                                  ),
                                )
                              }
                            >
                              Write instead
                            </Button>
                          )}
                        </span>
                      ),
                    )}
                  </div>
                  {candidate.segments.some(
                    (segment) => segment.kind === "date" || segment.kind === "time",
                  ) &&
                    ready && (
                      <div className="rounded-lg bg-muted p-3">
                        <h4 className="text-xs font-medium">Reply preview</h4>
                        <p className="whitespace-pre-wrap">{body}</p>
                      </div>
                    )}
                  {candidate.segments.length === 1 &&
                  candidate.segments[0]?.kind === "freeform" ? null : (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="justify-self-start"
                      onClick={() =>
                        updateSegments([{ kind: "freeform", label: "Reply text", value: body }])
                      }
                    >
                      Edit entire reply
                    </Button>
                  )}
                </>
              )
            ))}
          <div className="flex flex-wrap gap-2">
            {changedCandidates(editor).length > 0 && (
              <Button variant="outline" size="sm" onClick={() => save.mutate()}>
                Save draft
              </Button>
            )}
            <Button variant="ghost" size="sm" onClick={() => revise.mutate()}>
              Revise in agent chat
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" variant="ghost">
                  More actions
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                {composing && (
                  <DropdownMenuItem onSelect={() => act.mutate("resolve")}>
                    Already handled
                  </DropdownMenuItem>
                )}

                <DropdownMenuItem
                  variant="destructive"
                  onSelect={() =>
                    confirm({
                      title: "Dismiss this decision?",
                      description: "This decision will leave your queue permanently.",
                      actionLabel: "Dismiss permanently",
                      onConfirm: () => act.mutate("dismiss"),
                    })
                  }
                >
                  Dismiss permanently
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </fieldset>
      </SwipeDecisionCard>
      {confirmation}
    </>
  );
}
