import type { AnswerMailLearningInput, MailLearning } from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { actionToast, dismissToast } from "../../components/action-toast";
import { Action, Section, SectionNote } from "../../components/forms/form-rows";
import { useMail } from "./data";

type Answer = AnswerMailLearningInput["answer"];

const copy: Record<Answer, { pending: string; done: string; failed: string }> = {
  accept: { pending: "Saving rule", done: "Rule on", failed: "Couldn’t turn on this rule" },
  decline: { pending: "Saving answer", done: "Suggestion declined", failed: "Couldn’t save" },
  remove: { pending: "Removing", done: "Preference removed", failed: "Couldn’t remove it" },
  restore: { pending: "Undoing", done: "Answer undone", failed: "Couldn’t undo" },
};

const isDomainRule = (key: string) => key.startsWith("not_needed_domain:");

export function useMailLearning() {
  const { api, owner } = useMail();
  return useQuery({
    queryKey: ["mail", owner, "learning"],
    queryFn: () => api.getMailLearning(),
    enabled: !!owner,
  });
}

/**
 * Answers one learned preference with a single Sonner toast. Every answer has a ten-second Undo
 * that puts the previous choice back: a removed habit or answered suggestion returns as it was,
 * and a removed domain rule is turned back on rather than left unanswered.
 */
export function useAnswerMailLearning() {
  const { api, owner } = useMail();
  const cache = useQueryClient();
  // One answer at a time for each preference; a second would be refused after the first worked.
  const inFlight = useRef(new Set<string>());
  const [pending, setPending] = useState<ReadonlySet<string>>(() => new Set());
  async function change(key: string, answer: Answer, undoable: boolean, undoing = false) {
    if (inFlight.current.has(key)) return;
    inFlight.current.add(key);
    setPending(new Set(inFlight.current));
    try {
      await save(key, answer, undoable, undoing);
    } finally {
      inFlight.current.delete(key);
      setPending(new Set(inFlight.current));
    }
  }
  async function save(key: string, answer: Answer, undoable: boolean, undoing: boolean) {
    const text = undoing ? copy.restore : copy[answer];
    const id = actionToast(text.pending).loading();
    let next: MailLearning;
    try {
      next = await api.answerMailLearning({ key, answer });
    } catch {
      dismissToast(id);
      actionToast(text.failed).error("Nothing changed. Try again.");
      return;
    }
    cache.setQueryData(["mail", owner, "learning"], next);
    let undone = false;
    actionToast(text.done).success({
      id,
      ...(undoable
        ? {
            duration: 10_000,
            action: {
              label: "Undo",
              onClick: () => {
                if (undone) return;
                undone = true;
                // Removing an accepted rule declines it; its inverse accepts it again.
                const inverse = answer === "remove" && isDomainRule(key) ? "accept" : "restore";
                void change(key, inverse, false, true);
              },
            },
          }
        : {}),
    });
    // The status line's "need a reply" count depends on these answers.
    await cache.invalidateQueries({ queryKey: ["mail", owner] });
  }
  return Object.assign(
    (key: string, answer: Exclude<Answer, "restore">) => change(key, answer, true),
    { busy: (key: string) => pending.has(key) },
  );
}

/**
 * What Mail learned from behavior: single-sender habits it applies on its own, each removable, and
 * domain-wide suggestions that apply only after a yes.
 */
export function MailLearningSections() {
  const learning = useMailLearning();
  const answer = useAnswerMailLearning();
  const data = learning.data;
  if (!data) return null;
  return (
    <>
      {data.suggestions.map((suggestion) => (
        <Section key={suggestion.key} title="Suggested rule">
          <SectionNote>
            {suggestion.summary} Learned from {suggestion.senders.join(", ")}.
          </SectionNote>
          <Action
            label="Yes, use this rule"
            onPress={() => void answer(suggestion.key, "accept")}
          />
          <Action label="No" onPress={() => void answer(suggestion.key, "decline")} />
        </Section>
      ))}
      {(data.habits.length > 0 || data.rules.length > 0) && (
        <Section title="Learned from your mail">
          {data.rules.map((rule) => (
            <Action
              key={rule.key}
              label={`Remove: ${rule.summary}`}
              onPress={() => void answer(rule.key, "remove")}
            />
          ))}
          {data.habits.map((habit) => (
            <Action
              key={habit.key}
              label={`Remove: ${habit.summary}`}
              onPress={() => void answer(habit.key, "remove")}
            />
          ))}
        </Section>
      )}
    </>
  );
}
