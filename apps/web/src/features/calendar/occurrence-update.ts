import {
  type CalendarOccurrenceClient,
  type CalendarOccurrenceFields,
  type CalendarOccurrenceTarget,
  type CalendarOccurrenceUpdateOutcome,
  calendarOccurrenceSavingTitle,
  calendarOccurrenceUpdate,
  calendarOccurrenceUpdateNotice,
  updateCalendarOccurrence,
} from "@personal-os/client-features/calendar";
import type { CalendarEvent } from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { api } from "../../api";
import { classifyMutationError, type MutationFeedbackState } from "../../lib/feedback.js";
import { invalidateMaterial } from "../../lib/material-queries.js";

const persistent = { duration: Number.POSITIVE_INFINITY };
const feedbackOptions = { action: "save this event", form: true } as const;

/**
 * Saves an edited Calendar occurrence through the shared contract: only the changed fields,
 * conditioned on the revision the dialog opened with, with one Sonner toast from loading to the
 * confirmed outcome. Whenever the draft is locked, the toast's Reload action rereads the event
 * (using the conflict's reread when it has one) and hands the current record to `reload`; a
 * failed reread keeps the draft locked and offers Reload again. A definitive refusal exposes
 * the classified `feedback`, so the form marks the fields it names.
 */
export function useCalendarOccurrenceUpdate({
  reload,
  transport = api,
}: {
  /** Replaces the draft with the record the calendar now has. */
  reload: (current: CalendarEvent) => void;
  transport?: CalendarOccurrenceClient;
}) {
  const queryClient = useQueryClient();
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<MutationFeedbackState | null>(null);

  async function save(
    target: CalendarOccurrenceTarget,
    before: Pick<CalendarEvent, "location" | "notes">,
    fields: CalendarOccurrenceFields,
  ): Promise<CalendarOccurrenceUpdateOutcome | null> {
    if (busy.current) return null;
    busy.current = true;
    setPending(true);
    setFeedback(null);
    const id = toast.loading(calendarOccurrenceSavingTitle);
    try {
      const outcome = await updateCalendarOccurrence(
        transport,
        target,
        calendarOccurrenceUpdate(target, before, fields),
      );
      // Anything but a definitive refusal may have changed the calendar, so it is reread.
      if (outcome.kind !== "rejected") await invalidateMaterial(queryClient).catch(() => {});
      present(outcome, id, target.eventId);
      return outcome;
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  /** Rereads the event for a locked draft; the same toast reports a failed read. */
  async function reread(eventId: string, id: string | number) {
    toast.loading("Reloading event…", { id });
    try {
      const current = await transport.getEvent(eventId);
      toast.dismiss(id);
      reload(current);
    } catch {
      toast.error("Couldn’t reload this event.", {
        id,
        ...persistent,
        description: "Your changes are still in the form. Try again in a moment.",
        action: { label: "Reload event", onClick: () => void reread(eventId, id) },
      });
    }
  }

  function present(outcome: CalendarOccurrenceUpdateOutcome, id: string | number, eventId: string) {
    const notice = calendarOccurrenceUpdateNotice(outcome, {
      sentence: true,
      rejection: (error) => ({ title: classifyMutationError(error, feedbackOptions).message }),
    });
    if (outcome.kind === "rejected")
      // The toast below is the one notice; the form only marks the fields it names.
      setFeedback({
        ...classifyMutationError(outcome.error, feedbackOptions),
        toastId: String(id),
      });
    const current = outcome.kind === "conflict" ? outcome.current : null;
    toast[notice.tone](notice.title, {
      id,
      ...(notice.persistent ? persistent : {}),
      ...(notice.description ? { description: notice.description } : {}),
      ...(notice.action
        ? {
            action: {
              label: notice.action.label,
              onClick: () => (current ? reload(current) : void reread(eventId, id)),
            },
          }
        : {}),
    });
  }

  return { save, pending, feedback };
}
